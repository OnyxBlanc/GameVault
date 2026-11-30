<?php
declare(strict_types=1);

require __DIR__ . '/bootstrap.php';

const PRICE = 100;
const COUNT = 5;
const MAX_FREE = 50;
const MAX_OPEN = 50;
const INTERVAL = 300;
const ODDS = [
    ['ethere', 10],
    ['mythique', 750],
    ['legendaire', 4500],
    ['epique', 15000],
    ['rare', 100000],
    ['peu_commun', 250000],
    ['commun', 629740],
];

function syncFree(PDO $pdo, int $id): ?array
{
    $st = $pdo->prepare('SELECT pseudo, credits, boosters_gratuits, UNIX_TIMESTAMP(boosters_maj) AS last, UNIX_TIMESTAMP() AS now FROM joueurs WHERE id = ? FOR UPDATE');
    $st->execute([$id]);
    $r = $st->fetch();
    if (!$r) {
        return null;
    }
    $origStock = (int) $r['boosters_gratuits'];
    $origLast = (int) $r['last'];
    $stock = $origStock;
    $last = $origLast;
    $now = (int) $r['now'];
    if ($stock >= MAX_FREE) {
        $stock = MAX_FREE;
        $last = $now;
    } else {
        $gain = intdiv(max(0, $now - $last), INTERVAL);
        if ($gain > 0) {
            $stock = min(MAX_FREE, $stock + $gain);
            $last = $stock >= MAX_FREE ? $now : $last + $gain * INTERVAL;
        }
    }
    $dirty = $stock !== $origStock || ($stock < MAX_FREE && $last !== $origLast);
    return ['pseudo' => $r['pseudo'], 'credits' => (int) $r['credits'], 'free' => $stock, 'last' => $last, 'now' => $now, 'dirty' => $dirty];
}

function saveState(PDO $pdo, int $id, array $s): void
{
    $pdo->prepare('UPDATE joueurs SET credits = ?, boosters_gratuits = ?, boosters_maj = FROM_UNIXTIME(?) WHERE id = ?')
        ->execute([$s['credits'], $s['free'], $s['last'], $id]);
}

function publicState(array $s): array
{
    $next = $s['free'] >= MAX_FREE ? 0 : max(1, INTERVAL - ($s['now'] - $s['last']));
    return [
        'pseudo' => $s['pseudo'],
        'credits' => $s['credits'],
        'free' => $s['free'],
        'max_free' => MAX_FREE,
        'max_open' => MAX_OPEN,
        'next_in' => $next,
        'price' => PRICE,
        'count' => COUNT,
    ];
}

function rarityCounts(PDO $pdo): array
{
    $out = [];
    foreach ($pdo->query('SELECT rarete, COUNT(*) AS n FROM jeux GROUP BY rarete')->fetchAll() as $row) {
        $out[$row['rarete']] = (int) $row['n'];
    }
    return $out;
}

function pickFrom(PDO $pdo, string $rarity, array $counts): ?int
{
    $n = $counts[$rarity] ?? 0;
    if ($n < 1) {
        return null;
    }
    $offset = random_int(0, $n - 1);
    $st = $pdo->prepare('SELECT id FROM jeux WHERE rarete = ? ORDER BY id LIMIT 1 OFFSET ' . $offset);
    $st->execute([$rarity]);
    $id = $st->fetchColumn();
    return $id === false ? null : (int) $id;
}

function drawGame(PDO $pdo, array $counts): int
{
    $roll = random_int(1, 1000000);
    $start = count(ODDS) - 1;
    $acc = 0;
    foreach (ODDS as $i => $odd) {
        $acc += $odd[1];
        if ($roll <= $acc) {
            $start = $i;
            break;
        }
    }
    for ($i = $start; $i < count(ODDS); $i++) {
        $id = pickFrom($pdo, ODDS[$i][0], $counts);
        if ($id !== null) {
            return $id;
        }
    }
    for ($i = $start - 1; $i >= 0; $i--) {
        $id = pickFrom($pdo, ODDS[$i][0], $counts);
        if ($id !== null) {
            return $id;
        }
    }
    throw new RuntimeException('No game available');
}

$pdo = null;

try {
    $action = isset($_GET['a']) && is_string($_GET['a']) ? $_GET['a'] : 'status';
    $method = $_SERVER['REQUEST_METHOD'];
    if ($action === 'status') {
        if ($method !== 'GET') {
            header('Allow: GET');
            reply(405, ['error' => 'method_not_allowed']);
        }
    } elseif ($action === 'open') {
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

    $n = 0;
    if ($action === 'open') {
        $raw = file_get_contents('php://input', false, null, 0, 1025);
        $data = json_decode($raw === false ? '' : $raw, true);
        $n = is_array($data) && is_int($data['count'] ?? null) ? $data['count'] : 0;
        if ($n < 1 || $n > MAX_OPEN) {
            reply(422, ['error' => 'invalid_count']);
        }
    }

    $pdo = db();
    $id = requireUser($pdo);

    $pdo->beginTransaction();
    $s = syncFree($pdo, $id);
    if ($s === null) {
        $pdo->rollBack();
        reply(401, ['error' => 'unauthenticated']);
    }

    if ($action === 'status') {
        if ($s['dirty']) {
            saveState($pdo, $id, $s);
        }
        $pdo->commit();
        reply(200, publicState($s));
    }

    $freeUsed = min($n, $s['free']);
    $paid = $n - $freeUsed;
    $cost = $paid * PRICE;
    if ($s['credits'] < $cost) {
        if ($s['dirty']) {
            saveState($pdo, $id, $s);
        }
        $pdo->commit();
        reply(402, ['error' => 'insufficient_credits']);
    }

    $counts = rarityCounts($pdo);
    if (array_sum($counts) < 1) {
        if ($s['dirty']) {
            saveState($pdo, $id, $s);
        }
        $pdo->commit();
        reply(503, ['error' => 'catalogue_empty']);
    }

    $s['free'] -= $freeUsed;
    $s['credits'] -= $cost;

    $tally = [];
    for ($i = 0; $i < COUNT * $n; $i++) {
        $gameId = drawGame($pdo, $counts);
        $tally[$gameId] = ($tally[$gameId] ?? 0) + 1;
    }

    $rows = [];
    $params = [];
    foreach ($tally as $gameId => $qty) {
        $rows[] = '(?, ?, ?)';
        array_push($params, $id, $gameId, $qty);
    }
    $pdo->prepare('INSERT INTO collections (joueur_id, jeu_id, quantite) VALUES ' . implode(', ', $rows) . ' ON DUPLICATE KEY UPDATE quantite = quantite + VALUES(quantite)')
        ->execute($params);

    saveState($pdo, $id, $s);
    $pdo->commit();

    $marks = implode(',', array_fill(0, count($tally), '?'));
    $st = $pdo->prepare('SELECT j.id, j.titre, j.date_sortie, j.image_url, j.rarete, (SELECT GROUP_CONCAT(g.nom ORDER BY g.nom) FROM jeu_genres jg JOIN genres g ON g.id = jg.genre_id WHERE jg.jeu_id = j.id) AS genres FROM jeux j WHERE j.id IN (' . $marks . ') ORDER BY j.titre');
    $st->execute(array_keys($tally));
    $items = [];
    foreach ($st->fetchAll() as $row) {
        $row['id'] = (int) $row['id'];
        $row['genres'] = ($row['genres'] ?? '') === '' ? [] : explode(',', $row['genres']);
        $row['obtenu'] = $tally[$row['id']] ?? 1;
        $items[] = $row;
    }
    reply(200, [
        'items' => $items,
        'opened' => ['boosters' => $n, 'free' => $freeUsed, 'paid' => $paid, 'cost' => $cost],
        'state' => publicState($s),
    ]);
} catch (Throwable $e) {
    if ($pdo instanceof PDO && $pdo->inTransaction()) {
        $pdo->rollBack();
    }
    error_log('GameVault booster: ' . $e->getMessage());
    reply(500, ['error' => 'server_error']);
}
