<?php
declare(strict_types=1);

require __DIR__ . '/bootstrap.php';
require_once __DIR__ . '/market_lib.php';

$pdo = null;

try {
    $action = isset($_GET['a']) && is_string($_GET['a']) ? $_GET['a'] : 'list';
    $method = $_SERVER['REQUEST_METHOD'];
    if ($action === 'list') {
        if ($method !== 'GET') {
            header('Allow: GET');
            reply(405, ['error' => 'method_not_allowed']);
        }
    } elseif ($action === 'read_all') {
        if ($method !== 'POST') {
            header('Allow: POST');
            reply(405, ['error' => 'method_not_allowed']);
        }
        if (($_SERVER['HTTP_X_REQUESTED_WITH'] ?? '') !== 'GameVault') {
            reply(403, ['error' => 'forbidden']);
        }
    } else {
        reply(404, ['error' => 'not_found']);
    }

    $pdo = db();
    $uid = requireUser($pdo);

    if ($action === 'read_all') {
        $pdo->prepare('UPDATE notifications SET lu = 1 WHERE joueur_id = ? AND lu = 0')->execute([$uid]);
        reply(200, ['ok' => true]);
    }

    try {
        expireListings($pdo);
        settleExpiredAuctions($pdo, marketFee($pdo));
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        error_log('GameVault notifications sweep: ' . $e->getMessage());
    }

    if (random_int(1, 50) === 1) {
        $pdo->exec('DELETE FROM notifications WHERE cree_le < (NOW() - INTERVAL 30 DAY)');
    }

    $st = $pdo->prepare('SELECT id, type, titre, message, lu, UNIX_TIMESTAMP(cree_le) AS ts FROM notifications WHERE joueur_id = ? ORDER BY id DESC LIMIT 30');
    $st->execute([$uid]);
    $items = array_map(fn($r) => [
        'id' => (int) $r['id'],
        'type' => $r['type'],
        'titre' => $r['titre'],
        'message' => $r['message'],
        'lu' => (int) $r['lu'],
        'ts' => (int) $r['ts'],
    ], $st->fetchAll());
    $stU = $pdo->prepare('SELECT COUNT(*) FROM notifications WHERE joueur_id = ? AND lu = 0');
    $stU->execute([$uid]);
    $now = (int) $pdo->query('SELECT UNIX_TIMESTAMP()')->fetchColumn();
    reply(200, ['items' => $items, 'unread' => (int) $stU->fetchColumn(), 'now' => $now]);
} catch (Throwable $e) {
    if ($pdo instanceof PDO && $pdo->inTransaction()) {
        $pdo->rollBack();
    }
    error_log('GameVault notifications: ' . $e->getMessage());
    reply(500, ['error' => 'server_error']);
}
