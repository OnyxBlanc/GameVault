<?php
declare(strict_types=1);

require __DIR__ . '/bootstrap.php';
require_once __DIR__ . '/constants.php';

function metrics(PDO $pdo, int $uid): array
{
    $st = $pdo->prepare(<<<'SQL'
SELECT COUNT(*) AS uniques,
       COALESCE(SUM(c.quantite), 0) AS total,
       COALESCE(MAX(c.quantite), 0) AS max_dupe,
       COALESCE(SUM(j.rarete = 'rare'), 0) AS r_rare,
       COALESCE(SUM(j.rarete = 'epique'), 0) AS r_epique,
       COALESCE(SUM(j.rarete = 'legendaire'), 0) AS r_legendaire,
       COALESCE(SUM(j.rarete = 'mythique'), 0) AS r_mythique,
       COALESCE(SUM(j.rarete = 'ethere'), 0) AS r_ethere
FROM collections c
JOIN jeux j ON j.id = c.jeu_id
WHERE c.joueur_id = ?
SQL
    );
    $st->execute([$uid]);
    $row = $st->fetch() ?: [];

    $st2 = $pdo->prepare(
        'SELECT COUNT(DISTINCT jg.genre_id) FROM collections c JOIN jeu_genres jg ON jg.jeu_id = c.jeu_id WHERE c.joueur_id = ?'
    );
    $st2->execute([$uid]);
    $genres = (int) $st2->fetchColumn();

    return [
        'uniques' => (int) ($row['uniques'] ?? 0),
        'total' => (int) ($row['total'] ?? 0),
        'max_dupe' => (int) ($row['max_dupe'] ?? 0),
        'r_rare' => (int) ($row['r_rare'] ?? 0),
        'r_epique' => (int) ($row['r_epique'] ?? 0),
        'r_legendaire' => (int) ($row['r_legendaire'] ?? 0),
        'r_mythique' => (int) ($row['r_mythique'] ?? 0),
        'r_ethere' => (int) ($row['r_ethere'] ?? 0),
        'genres' => $genres,
    ];
}

function unlockEarned(PDO $pdo, int $uid, array $m): void
{
    $params = [];
    $rows = [];
    foreach (ACHIEVEMENTS as $a) {
        if (($m[$a['metric']] ?? 0) >= $a['cible']) {
            $rows[] = '(?, ?)';
            array_push($params, $uid, $a['code']);
        }
    }
    if ($rows) {
        $pdo->prepare('INSERT IGNORE INTO joueur_succes (joueur_id, code) VALUES ' . implode(', ', $rows))->execute($params);
    }
}

function syncAndBuild(PDO $pdo, int $uid, ?array $m = null): array
{
    if ($m === null) {
        $m = metrics($pdo, $uid);
        unlockEarned($pdo, $uid, $m);
    }

    $st = $pdo->prepare('SELECT code, debloque_le, recompense_reclamee FROM joueur_succes WHERE joueur_id = ?');
    $st->execute([$uid]);
    $saved = [];
    foreach ($st->fetchAll() as $row) {
        $saved[$row['code']] = $row;
    }

    $items = [];
    $unlocked = 0;
    $claimable = 0;
    foreach (ACHIEVEMENTS as $a) {
        $val = min($a['cible'], $m[$a['metric']] ?? 0);
        $done = isset($saved[$a['code']]);
        $claimed = $done && (int) $saved[$a['code']]['recompense_reclamee'] === 1;
        if ($done) {
            $unlocked++;
            if (!$claimed) {
                $claimable++;
            }
        }
        $items[] = [
            'code' => $a['code'],
            'titre' => $a['titre'],
            'description' => $a['description'],
            'categorie' => $a['categorie'],
            'progression' => $done ? $a['cible'] : $val,
            'cible' => $a['cible'],
            'recompense' => $a['recompense'],
            'debloque' => $done,
            'reclame' => $claimed,
            'debloque_le' => $done ? $saved[$a['code']]['debloque_le'] : null,
        ];
    }
    return ['items' => $items, 'unlocked' => $unlocked, 'total' => count(ACHIEVEMENTS), 'claimable' => $claimable];
}

$pdo = null;

try {
    $action = isset($_GET['a']) && is_string($_GET['a']) ? $_GET['a'] : 'list';
    $method = $_SERVER['REQUEST_METHOD'];

    if ($action === 'list') {
        if ($method !== 'GET') {
            header('Allow: GET');
            reply(405, ['error' => 'method_not_allowed']);
        }
    } elseif ($action === 'claim') {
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

    if ($action === 'list') {
        reply(200, syncAndBuild($pdo, $uid));
    }

    $raw = file_get_contents('php://input', false, null, 0, 1025);
    $body = json_decode($raw === false ? '' : $raw, true);
    if (!is_array($body)) {
        reply(400, ['error' => 'invalid_json']);
    }
    $claimAll = !empty($body['all']);
    $targetCode = is_string($body['code'] ?? null) ? $body['code'] : '';

    $rewardsByCode = [];
    foreach (ACHIEVEMENTS as $a) {
        $rewardsByCode[$a['code']] = $a['recompense'];
    }
    if (!$claimAll && !isset($rewardsByCode[$targetCode])) {
        reply(422, ['error' => 'invalid_code']);
    }

    $pdo->beginTransaction();
    $m = metrics($pdo, $uid);
    unlockEarned($pdo, $uid, $m);

    if ($claimAll) {
        $st = $pdo->prepare('SELECT code FROM joueur_succes WHERE joueur_id = ? AND recompense_reclamee = 0 FOR UPDATE');
        $st->execute([$uid]);
    } else {
        $st = $pdo->prepare('SELECT code FROM joueur_succes WHERE joueur_id = ? AND code = ? AND recompense_reclamee = 0 FOR UPDATE');
        $st->execute([$uid, $targetCode]);
    }
    $codes = $st->fetchAll(PDO::FETCH_COLUMN);

    $reward = 0;
    foreach ($codes as $c) {
        $reward += $rewardsByCode[$c] ?? 0;
    }

    if ($codes) {
        $marks = implode(',', array_fill(0, count($codes), '?'));
        $upd = $pdo->prepare('UPDATE joueur_succes SET recompense_reclamee = 1 WHERE joueur_id = ? AND code IN (' . $marks . ')');
        $upd->execute(array_merge([$uid], $codes));
        if ($reward > 0) {
            $pdo->prepare('UPDATE joueurs SET credits = credits + ? WHERE id = ?')->execute([$reward, $uid]);
        }
    }

    $stCred = $pdo->prepare('SELECT credits FROM joueurs WHERE id = ?');
    $stCred->execute([$uid]);
    $credits = (int) $stCred->fetchColumn();
    $pdo->commit();

    $payload = syncAndBuild($pdo, $uid, $m);
    $payload['claimed'] = count($codes);
    $payload['reward'] = $reward;
    $payload['credits'] = $credits;
    reply(200, $payload);
} catch (Throwable $e) {
    if ($pdo instanceof PDO && $pdo->inTransaction()) {
        $pdo->rollBack();
    }
    error_log('GameVault succes: ' . $e->getMessage());
    reply(500, ['error' => 'server_error']);
}
