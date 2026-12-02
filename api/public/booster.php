<?php
declare(strict_types=1);

require __DIR__ . '/bootstrap.php';
require_once __DIR__ . '/tirage.php';

const PRICE = 100;
const PRICE_GENRE = 150;
const SEASON_PRICE = 120;
const SHOP = ['legendaire' => 650, 'mythique' => 2500, 'ethere' => 0];
const COUNT = 5;
const DAILY_COUNT = 5;
const DAILY_MIN = 'epique';
const GENRE_MIN = 'rare';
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
const PACKS = ['classic', 'daily', 'genre', 'genre_std', 'season', 'shop'];

function syncFree(PDO $pdo, int $id): ?array
{
    $st = $pdo->prepare('SELECT pseudo, credits, is_admin, boosters_gratuits, UNIX_TIMESTAMP(boosters_maj) AS last, UNIX_TIMESTAMP() AS now FROM joueurs WHERE id = ? FOR UPDATE');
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
    return [
        'pseudo' => $r['pseudo'],
        'credits' => (int) $r['credits'],
        'admin' => (int) $r['is_admin'] === 1,
        'free' => $stock,
        'last' => $last,
        'now' => $now,
        'dirty' => $dirty,
    ];
}

function saveState(PDO $pdo, int $id, array $s): void
{
    $pdo->prepare('UPDATE joueurs SET credits = ?, boosters_gratuits = ?, boosters_maj = FROM_UNIXTIME(?) WHERE id = ?')
        ->execute([$s['credits'], $s['free'], $s['last'], $id]);
}

function denyAndExit(PDO $pdo, int $id, array $s, int $code, string $error): void
{
    if ($s['dirty']) {
        saveState($pdo, $id, $s);
    }
    $pdo->commit();
    reply($code, ['error' => $error]);
}

function genresList(PDO $pdo): array
{
    $rows = $pdo->query('SELECT g.id, g.nom, COUNT(DISTINCT jg.jeu_id) AS n FROM genres g JOIN jeu_genres jg ON jg.genre_id = g.id GROUP BY g.id, g.nom HAVING n > 0 ORDER BY g.nom')->fetchAll();
    return array_map(fn($r) => ['id' => (int) $r['id'], 'nom' => $r['nom'], 'count' => (int) $r['n']], $rows);
}

function dailyTheme(array $genres): ?array
{
    if (!$genres) {
        return null;
    }
    return $genres[((int) date('z')) % count($genres)];
}

function seasonInfo(): array
{
    $m = (int) date('n');
    if ($m === 12 || $m <= 2) {
        return ['key' => 'hiver', 'label' => 'Hiver', 'months' => [12, 1, 2]];
    }
    if ($m <= 5) {
        return ['key' => 'printemps', 'label' => 'Printemps', 'months' => [3, 4, 5]];
    }
    if ($m <= 8) {
        return ['key' => 'ete', 'label' => 'Été', 'months' => [6, 7, 8]];
    }
    return ['key' => 'automne', 'label' => 'Automne', 'months' => [9, 10, 11]];
}

function publicState(array $s, bool $dailyUsed = false, ?array $theme = null, array $genres = []): array
{
    $next = $s['free'] >= MAX_FREE ? 0 : max(1, INTERVAL - ($s['now'] - $s['last']));
    $shop = [
        ['tier' => 'legendaire', 'price' => SHOP['legendaire'], 'admin' => false],
        ['tier' => 'mythique', 'price' => SHOP['mythique'], 'admin' => false],
    ];
    if ($s['admin']) {
        $shop[] = ['tier' => 'ethere', 'price' => 0, 'admin' => true];
    }
    return [
        'pseudo' => $s['pseudo'],
        'credits' => $s['credits'],
        'is_admin' => $s['admin'],
        'free' => $s['free'],
        'max_free' => MAX_FREE,
        'max_open' => MAX_OPEN,
        'next_in' => $next,
        'price' => PRICE,
        'count' => COUNT,
        'genre_price' => PRICE_GENRE,
        'genres' => $genres,
        'season' => ['key' => seasonInfo()['key'], 'label' => seasonInfo()['label'], 'price' => SEASON_PRICE],
        'shop' => $shop,
        'daily' => [
            'available' => !$dailyUsed && $theme !== null,
            'min' => DAILY_MIN,
            'count' => DAILY_COUNT,
            'theme' => $theme,
        ],
    ];
}

function pickFrom(PDO $pdo, string $rarity, array $counts): ?int
{
    $n = $counts[$rarity] ?? 0;
    if ($n < 1) {
        return null;
    }
    return gameAtRank($pdo, $rarity, random_int(1, $n));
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

/** Tirage global limité aux raretés égales ou supérieures à $minTier (carte garantie). */
function drawGlobalMin(PDO $pdo, array $counts, string $minTier): int
{
    $tiers = array_column(ODDS, 0);
    $minIdx = array_search($minTier, $tiers, true);
    if ($minIdx === false) {
        return drawGame($pdo, $counts);
    }
    $allowed = array_values(array_filter(array_slice(ODDS, 0, $minIdx + 1), fn($o) => ($counts[$o[0]] ?? 0) > 0));
    if (!$allowed) {
        return drawGame($pdo, $counts);
    }
    $total = array_sum(array_column($allowed, 1));
    $roll = random_int(1, $total);
    $acc = 0;
    foreach ($allowed as $odd) {
        $acc += $odd[1];
        if ($roll <= $acc) {
            $id = pickFrom($pdo, $odd[0], $counts);
            if ($id !== null) {
                return $id;
            }
            break;
        }
    }
    return drawGame($pdo, $counts);
}

function genreCounts(PDO $pdo, int $genreId): array
{
    static $cache = [];
    if (isset($cache[$genreId])) {
        return $cache[$genreId];
    }
    $st = $pdo->prepare('SELECT j.rarete, COUNT(DISTINCT j.id) AS n FROM jeux j JOIN jeu_genres jg ON jg.jeu_id = j.id WHERE jg.genre_id = ? AND j.rang IS NOT NULL GROUP BY j.rarete');
    $st->execute([$genreId]);
    $out = [];
    foreach ($st->fetchAll() as $r) {
        $out[$r['rarete']] = (int) $r['n'];
    }
    $cache[$genreId] = $out;
    return $out;
}

function pickGenreGame(PDO $pdo, int $genreId, string $rarity, int $count): ?int
{
    if ($count < 1) {
        return null;
    }
    $offset = random_int(0, $count - 1);
    $st = $pdo->prepare('SELECT j.id FROM jeux j JOIN jeu_genres jg ON jg.jeu_id = j.id WHERE jg.genre_id = ? AND j.rarete = ? AND j.rang IS NOT NULL ORDER BY j.rang LIMIT 1 OFFSET ' . $offset);
    $st->execute([$genreId, $rarity]);
    $id = $st->fetchColumn();
    return $id === false ? null : (int) $id;
}

function drawGenre(PDO $pdo, int $genreId, string $minTier): int
{
    $counts = genreCounts($pdo, $genreId);
    $tiers = array_column(ODDS, 0);
    $minIdx = array_search($minTier, $tiers, true);
    if ($minIdx === false) {
        $minIdx = count($tiers) - 1;
    }
    $allowed = array_slice(ODDS, 0, $minIdx + 1);
    $total = array_sum(array_column($allowed, 1));
    for ($try = 0; $try < 8; $try++) {
        $roll = random_int(1, max(1, $total));
        $acc = 0;
        $chosen = null;
        foreach ($allowed as $odd) {
            $acc += $odd[1];
            if ($roll <= $acc) {
                $chosen = $odd[0];
                break;
            }
        }
        if ($chosen === null) {
            continue;
        }
        $id = pickGenreGame($pdo, $genreId, $chosen, $counts[$chosen] ?? 0);
        if ($id !== null) {
            return $id;
        }
    }
    foreach ($tiers as $tier) {
        $id = pickGenreGame($pdo, $genreId, $tier, $counts[$tier] ?? 0);
        if ($id !== null) {
            return $id;
        }
    }
    throw new RuntimeException('No game in genre');
}

function seasonPool(PDO $pdo, string $rarity, array $months, array &$cache): array
{
    if (!isset($cache[$rarity])) {
        $marks = implode(',', array_fill(0, count($months), '?'));
        $st = $pdo->prepare("SELECT id FROM jeux WHERE rarete = ? AND rang IS NOT NULL AND date_sortie IS NOT NULL AND MONTH(date_sortie) IN ($marks)");
        $st->execute(array_merge([$rarity], $months));
        $cache[$rarity] = array_map('intval', $st->fetchAll(PDO::FETCH_COLUMN));
    }
    return $cache[$rarity];
}

function drawSeason(PDO $pdo, array $months, array &$cache): int
{
    for ($try = 0; $try < 12; $try++) {
        $roll = random_int(1, 1000000);
        $acc = 0;
        $chosen = 'commun';
        foreach (ODDS as $odd) {
            $acc += $odd[1];
            if ($roll <= $acc) {
                $chosen = $odd[0];
                break;
            }
        }
        $pool = seasonPool($pdo, $chosen, $months, $cache);
        if ($pool) {
            return $pool[random_int(0, count($pool) - 1)];
        }
    }
    foreach (array_reverse(array_column(ODDS, 0)) as $tier) {
        $pool = seasonPool($pdo, $tier, $months, $cache);
        if ($pool) {
            return $pool[random_int(0, count($pool) - 1)];
        }
    }
    throw new RuntimeException('No seasonal game');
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
    $pack = 'classic';
    $genreId = 0;
    $tier = '';
    if ($action === 'open') {
        $raw = file_get_contents('php://input', false, null, 0, 1025);
        $data = json_decode($raw === false ? '' : $raw, true);
        $n = is_array($data) && is_int($data['count'] ?? null) ? $data['count'] : 0;
        $pack = is_array($data) && is_string($data['pack'] ?? null) ? $data['pack'] : 'classic';
        $genreId = is_array($data) && is_int($data['genre_id'] ?? null) ? $data['genre_id'] : 0;
        $tier = is_array($data) && is_string($data['tier'] ?? null) ? $data['tier'] : '';
        if (!in_array($pack, PACKS, true)) {
            reply(422, ['error' => 'invalid_pack']);
        }
        if ($pack === 'daily') {
            $n = 1;
        }
        if ($n < 1 || $n > MAX_OPEN) {
            reply(422, ['error' => 'invalid_count']);
        }
        if (in_array($pack, ['genre', 'genre_std'], true) && $genreId < 1) {
            reply(422, ['error' => 'invalid_genre']);
        }
        if ($pack === 'shop' && !array_key_exists($tier, SHOP)) {
            reply(422, ['error' => 'invalid_tier']);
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

    $genres = genresList($pdo);
    $theme = dailyTheme($genres);
    $dq = $pdo->prepare('SELECT (pack_jour = CURDATE()) FROM joueurs WHERE id = ?');
    $dq->execute([$id]);
    $dailyUsed = (bool) $dq->fetchColumn();

    if ($action === 'status') {
        if ($s['dirty']) {
            saveState($pdo, $id, $s);
        }
        $pdo->commit();
        reply(200, publicState($s, $dailyUsed, $theme, $genres));
    }

    if ($pack === 'daily' && $dailyUsed) {
        denyAndExit($pdo, $id, $s, 409, 'daily_used');
    }
    if ($pack === 'daily' && $theme === null) {
        denyAndExit($pdo, $id, $s, 503, 'catalogue_empty');
    }
    if ($pack === 'shop' && $tier === 'ethere' && !$s['admin']) {
        denyAndExit($pdo, $id, $s, 403, 'admin_only');
    }

    $gid = 0;
    if (in_array($pack, ['genre', 'genre_std'], true)) {
        $valid = false;
        foreach ($genres as $g) {
            if ($g['id'] === $genreId) {
                $valid = true;
                break;
            }
        }
        if (!$valid) {
            denyAndExit($pdo, $id, $s, 422, 'invalid_genre');
        }
        $gid = $genreId;
    } elseif ($pack === 'daily') {
        $gid = (int) $theme['id'];
    }

    $counts = null;
    if (in_array($pack, ['classic', 'shop'], true)) {
        $counts = rarityCounts($pdo);
        if (array_sum($counts) < 1) {
            denyAndExit($pdo, $id, $s, 503, 'catalogue_empty');
        }
    }

    $freeUsed = 0;
    $paid = 0;
    $cost = 0;
    if (in_array($pack, ['classic', 'genre_std'], true)) {
        $freeUsed = min($n, $s['free']);
        $paid = $n - $freeUsed;
        $cost = $paid * PRICE;
    } elseif ($pack === 'genre') {
        $paid = $n;
        $cost = $n * PRICE_GENRE;
    } elseif ($pack === 'season') {
        $paid = $n;
        $cost = $n * SEASON_PRICE;
    } elseif ($pack === 'shop') {
        $paid = $n;
        $cost = $n * SHOP[$tier];
    }

    if ($s['credits'] < $cost) {
        denyAndExit($pdo, $id, $s, 402, 'insufficient_credits');
    }

    $s['free'] -= $freeUsed;
    $s['credits'] -= $cost;

    $tally = [];
    $seasonCache = [];
    $months = seasonInfo()['months'];
    for ($b = 0; $b < $n; $b++) {
        for ($c = 0; $c < COUNT; $c++) {
            switch ($pack) {
                case 'classic':
                    $gameId = drawGame($pdo, $counts);
                    break;
                case 'genre_std':
                    $gameId = drawGenre($pdo, $gid, 'commun');
                    break;
                case 'genre':
                    $gameId = drawGenre($pdo, $gid, GENRE_MIN);
                    break;
                case 'daily':
                    $gameId = drawGenre($pdo, $gid, DAILY_MIN);
                    break;
                case 'season':
                    $gameId = drawSeason($pdo, $months, $seasonCache);
                    break;
                default:
                    $gameId = $c === 0 ? drawGlobalMin($pdo, $counts, $tier) : drawGame($pdo, $counts);
            }
            $tally[$gameId] = ($tally[$gameId] ?? 0) + 1;
        }
    }
    $totalCards = COUNT * $n;

    $ids = array_keys($tally);
    $marks = implode(',', array_fill(0, count($ids), '?'));
    $stOwn = $pdo->prepare('SELECT jeu_id FROM collections WHERE joueur_id = ? AND jeu_id IN (' . $marks . ')');
    $stOwn->execute(array_merge([$id], $ids));
    $owned = array_flip(array_map('intval', $stOwn->fetchAll(PDO::FETCH_COLUMN)));

    $rows = [];
    $params = [];
    foreach ($tally as $gameId => $qty) {
        $rows[] = '(?, ?, ?)';
        array_push($params, $id, $gameId, $qty);
    }
    $pdo->prepare('INSERT INTO collections (joueur_id, jeu_id, quantite) VALUES ' . implode(', ', $rows) . ' ON DUPLICATE KEY UPDATE quantite = quantite + VALUES(quantite)')
        ->execute($params);

    if ($pack === 'daily') {
        $pdo->prepare('UPDATE joueurs SET pack_jour = CURDATE() WHERE id = ?')->execute([$id]);
        $dailyUsed = true;
    }

    saveState($pdo, $id, $s);
    $pdo->commit();

    $st = $pdo->prepare('SELECT j.id, j.titre, j.date_sortie, j.image_url, j.rarete, (SELECT GROUP_CONCAT(g.nom ORDER BY g.nom) FROM jeu_genres jg JOIN genres g ON g.id = jg.genre_id WHERE jg.jeu_id = j.id) AS genres FROM jeux j WHERE j.id IN (' . $marks . ') ORDER BY j.titre');
    $st->execute($ids);
    $items = [];
    $newCount = 0;
    foreach ($st->fetchAll() as $row) {
        $row['id'] = (int) $row['id'];
        $row['genres'] = ($row['genres'] ?? '') === '' ? [] : explode(',', $row['genres']);
        $row['obtenu'] = $tally[$row['id']] ?? 1;
        $row['nouveau'] = !isset($owned[$row['id']]);
        if ($row['nouveau']) {
            $newCount++;
        }
        $items[] = $row;
    }
    reply(200, [
        'items' => $items,
        'opened' => [
            'pack' => $pack,
            'tier' => $tier,
            'boosters' => $n,
            'free' => $freeUsed,
            'paid' => $paid,
            'cost' => $cost,
            'new' => $newCount,
            'dupes' => $totalCards - $newCount,
        ],
        'state' => publicState($s, $dailyUsed, $theme, $genres),
    ]);
} catch (Throwable $e) {
    if ($pdo instanceof PDO && $pdo->inTransaction()) {
        $pdo->rollBack();
    }
    error_log('GameVault booster: ' . $e->getMessage());
    reply(500, ['error' => 'server_error']);
}
