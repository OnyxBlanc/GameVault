<?php
declare(strict_types=1);

if (realpath($_SERVER['SCRIPT_FILENAME'] ?? '') === __FILE__) {
    http_response_code(404);
    exit;
}

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');

function reply(int $code, array $data): void
{
    http_response_code($code);
    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function db(): PDO
{
    static $pdo = null;
    if ($pdo instanceof PDO) {
        return $pdo;
    }
    $file = __DIR__ . '/config.local.php';
    if (!is_file($file)) {
        throw new RuntimeException('Missing database config');
    }
    $c = require $file;
    $pdo = new PDO(
        'mysql:host=' . $c['host'] . ';dbname=' . $c['database'] . ';charset=utf8mb4',
        $c['user'],
        $c['password'],
        [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
            PDO::ATTR_EMULATE_PREPARES => false,
        ]
    );
    return $pdo;
}

function sessionUserId(): ?int
{
    if (session_status() !== PHP_SESSION_ACTIVE) {
        $secure = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off')
            || (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https');
        session_set_cookie_params([
            'lifetime' => 0,
            'path' => '/',
            'secure' => $secure,
            'httponly' => true,
            'samesite' => 'Lax',
        ]);
        session_name('gv_session');
        session_start();
    }
    $uid = isset($_SESSION['uid']) ? (int) $_SESSION['uid'] : null;
    session_write_close();
    return $uid;
}

function body(): array
{
    $raw = file_get_contents('php://input', false, null, 0, 4097);
    if ($raw === false || strlen($raw) > 4096) {
        reply(413, ['error' => 'invalid_json']);
    }
    $data = json_decode($raw, true);
    if (!is_array($data)) {
        reply(400, ['error' => 'invalid_json']);
    }
    return $data;
}

function requireUser(PDO $pdo): int
{
    $uid = sessionUserId();
    if ($uid === null) {
        reply(401, ['error' => 'unauthenticated']);
    }
    $st = $pdo->prepare('SELECT is_admin, banned, ban_reason, timeout_until, (timeout_until IS NOT NULL AND timeout_until > NOW()) AS in_timeout FROM joueurs WHERE id = ?');
    $st->execute([$uid]);
    $row = $st->fetch();
    if (!$row) {
        reply(401, ['error' => 'unauthenticated']);
    }
    if ((int) $row['banned'] === 1) {
        reply(403, ['error' => 'banned', 'reason' => $row['ban_reason']]);
    }
    if ((int) $row['in_timeout'] === 1) {
        reply(403, ['error' => 'timeout', 'until' => $row['timeout_until'], 'reason' => $row['ban_reason']]);
    }
    if ((int) $row['is_admin'] !== 1) {
        $st = $pdo->prepare('SELECT valeur FROM site_settings WHERE cle = ?');
        $st->execute(['maintenance_mode']);
        if ($st->fetchColumn() === '1') {
            reply(503, ['error' => 'maintenance']);
        }
    }
    return $uid;
}
