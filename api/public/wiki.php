<?php
declare(strict_types=1);

require __DIR__ . '/bootstrap.php';
require_once __DIR__ . '/tirage.php';
require_once __DIR__ . '/stats.php';

const WK_PER = 24;
const WK_TIERS = ['commun', 'peu_commun', 'rare', 'epique', 'legendaire', 'mythique', 'ethere'];
const WK_ODDS = [
    'ethere' => 10,
    'mythique' => 750,
    'legendaire' => 4500,
    'epique' => 15000,
    'rare' => 100000,
    'peu_commun' => 250000,
    'commun' => 629740,
];
const WK_GENRE_MIN = 'rare';
const WK_DAILY_MIN = 'epique';

/** Probabilité (en %) de tirer une carte précise en un tirage, pour une rareté minimale donnée. */
function wkPerCard(array $counts, string $min, string $rarete): ?float
{
    $tiers = array_keys(WK_ODDS);
    $minIdx = array_search($min, $tiers, true);
    $ri = array_search($rarete, $tiers, true);
    if ($minIdx === false || $ri === false || $ri > $minIdx) {
        return null;
    }
    $total = 0;
    for ($i = 0; $i <= $minIdx; $i++) {
        if (((int) ($counts[$tiers[$i]] ?? 0)) > 0) {
            $total += WK_ODDS[$tiers[$i]];
        }
    }
    $n = (int) ($counts[$rarete] ?? 0);
    if ($n < 1 || $total < 1) {
        return null;
    }
    return WK_ODDS[$rarete] / $total / $n * 100;
}

function wkPerBooster(float $perCardPct): float
{
    return (1 - (1 - $perCardPct / 100) ** 5) * 100;
}

function wkGenreCounts(PDO $pdo, int $genreId): array
{
    $st = $pdo->prepare('SELECT j.rarete, COUNT(DISTINCT j.id) AS n FROM jeux j JOIN jeu_genres jg ON jg.jeu_id = j.id WHERE jg.genre_id = ? AND j.rang IS NOT NULL GROUP BY j.rarete');
    $st->execute([$genreId]);
    $out = [];
    foreach ($st->fetchAll() as $r) {
        $out[$r['rarete']] = (int) $r['n'];
    }
    return $out;
}

$pdo = null;

try {
    if ($_SERVER['REQUEST_METHOD'] !== 'GET') {
        header('Allow: GET');
        reply(405, ['error' => 'method_not_allowed']);
    }
    $action = isset($_GET['a']) && is_string($_GET['a']) ? $_GET['a'] : 'list';
    if (!in_array($action, ['list', 'game'], true)) {
        reply(404, ['error' => 'not_found']);
    }
    $pdo = db();
    $genresSql = "(SELECT GROUP_CONCAT(g.nom ORDER BY g.nom SEPARATOR '|') FROM jeu_genres jg JOIN genres g ON g.id = jg.genre_id WHERE jg.jeu_id = j.id)";

    if ($action === 'list') {
        $q = mb_substr(trim((string) ($_GET['q'] ?? '')), 0, 100);
        $genre = (int) ($_GET['genre'] ?? 0);
        $page = min(10000, max(1, (int) ($_GET['page'] ?? 1)));
        $sort = is_string($_GET['sort'] ?? null) ? $_GET['sort'] : 'nom_asc';
        $rar = array_values(array_intersect(explode(',', (string) ($_GET['rarete'] ?? '')), WK_TIERS));

        $where = [];
        $params = [];
        if ($q !== '') {
            $where[] = 'j.titre LIKE ?';
            $params[] = '%' . addcslashes($q, '%_\\') . '%';
        }
        if ($genre > 0) {
            $where[] = 'EXISTS (SELECT 1 FROM jeu_genres x WHERE x.jeu_id = j.id AND x.genre_id = ?)';
            $params[] = $genre;
        }
        if ($rar) {
            $where[] = 'j.rarete IN (' . implode(',', array_fill(0, count($rar), '?')) . ')';
            $params = array_merge($params, $rar);
        }
        $sqlWhere = $where ? 'WHERE ' . implode(' AND ', $where) : '';
        switch ($sort) {
            case 'nom_desc':
                $order = 'j.titre DESC, j.id';
                break;
            case 'rarete_desc':
                $order = 'j.rarete_ord DESC, j.titre, j.id';
                break;
            case 'rarete_asc':
                $order = 'j.rarete_ord, j.titre, j.id';
                break;
            default:
                $order = 'j.titre, j.id';
        }
        $st = $pdo->prepare("SELECT COUNT(*) FROM jeux j $sqlWhere");
        $st->execute($params);
        $total = (int) $st->fetchColumn();
        $offset = ($page - 1) * WK_PER;
        $st = $pdo->prepare(
            "SELECT j.id, j.titre, j.date_sortie, j.image_url, j.rarete, $genresSql AS genres
             FROM jeux j $sqlWhere ORDER BY $order LIMIT " . WK_PER . " OFFSET $offset"
        );
        $st->execute($params);
        $items = array_map(fn($r) => [
            'id' => (int) $r['id'],
            'titre' => $r['titre'],
            'date_sortie' => $r['date_sortie'],
            'image_url' => $r['image_url'],
            'rarete' => $r['rarete'],
            'genres' => ($r['genres'] ?? '') === '' ? [] : explode('|', $r['genres']),
        ], $st->fetchAll());
        reply(200, [
            'items' => $items,
            'page' => $page,
            'pages' => max(1, (int) ceil($total / WK_PER)),
            'total' => $total,
        ]);
    }

    $id = filter_var($_GET['id'] ?? null, FILTER_VALIDATE_INT);
    if ($id === false || $id === null || $id < 1) {
        reply(422, ['error' => 'invalid_id']);
    }
    $st = $pdo->prepare('SELECT id, titre, date_sortie, description, image_url, rarete, rang, prix_min FROM jeux WHERE id = ?');
    $st->execute([$id]);
    $game = $st->fetch();
    if (!$game) {
        reply(404, ['error' => 'not_found']);
    }

    $st = $pdo->prepare('SELECT g.id, g.nom FROM jeu_genres jg JOIN genres g ON g.id = jg.genre_id WHERE jg.jeu_id = ? ORDER BY g.nom');
    $st->execute([$id]);
    $genres = array_map(fn($r) => ['id' => (int) $r['id'], 'nom' => $r['nom']], $st->fetchAll());

    $st = $pdo->prepare('SELECT COALESCE(SUM(quantite), 0) AS total, COUNT(*) AS owners FROM collections WHERE jeu_id = ?');
    $st->execute([$id]);
    $own = $st->fetch();

    $mine = null;
    $depuis = null;
    if (isset($_COOKIE['gv_session'])) {
        $uid = sessionUserId();
        if ($uid !== null) {
            $st = $pdo->prepare('SELECT quantite, ajoute_le FROM collections WHERE joueur_id = ? AND jeu_id = ?');
            $st->execute([$uid, $id]);
            $row = $st->fetch();
            $mine = $row ? (int) $row['quantite'] : 0;
            $depuis = $row ? $row['ajoute_le'] : null;
        }
    }

    $counts = rarityCounts($pdo);
    $rarete = $game['rarete'];
    $rangMax = $counts[$rarete] ?? null;

    $sources = [];
    $classic = wkPerCard($counts, 'commun', $rarete);
    if ($classic !== null) {
        $sources[] = [
            'type' => 'classic',
            'genre' => null,
            'per_card' => round($classic, 6),
            'per_booster' => round(wkPerBooster($classic), 4),
            'today' => false,
            'next' => null,
        ];
    }

    $themeList = [];
    if ($genres) {
        $themeList = array_map(fn($r) => (int) $r['id'], $pdo->query('SELECT g.id FROM genres g JOIN jeu_genres jg ON jg.genre_id = g.id GROUP BY g.id, g.nom ORDER BY g.nom')->fetchAll());
    }
    foreach ($genres as $g) {
        $gc = wkGenreCounts($pdo, $g['id']);
        $perGenre = wkPerCard($gc, WK_GENRE_MIN, $rarete);
        if ($perGenre !== null) {
            $sources[] = [
                'type' => 'genre',
                'genre' => $g['nom'],
                'per_card' => round($perGenre, 6),
                'per_booster' => round(wkPerBooster($perGenre), 4),
                'today' => false,
                'next' => null,
            ];
        }
        $perDaily = wkPerCard($gc, WK_DAILY_MIN, $rarete);
        $idx = array_search($g['id'], $themeList, true);
        if ($perDaily !== null && $idx !== false && $themeList) {
            $nb = count($themeList);
            $next = null;
            for ($d = 0; $d < 400; $d++) {
                $ts = strtotime('+' . $d . ' days');
                if (((int) date('z', $ts)) % $nb === $idx) {
                    $next = date('Y-m-d', $ts);
                    break;
                }
            }
            $sources[] = [
                'type' => 'daily',
                'genre' => $g['nom'],
                'per_card' => round($perDaily, 6),
                'per_booster' => round(wkPerBooster($perDaily), 4),
                'today' => $next === date('Y-m-d'),
                'next' => $next,
            ];
        }
    }

    $similar = [];
    if ($genres) {
        $st = $pdo->prepare(
            'SELECT j.id, j.titre, j.image_url, j.rarete, j.date_sortie
             FROM jeu_genres jg JOIN jeux j ON j.id = jg.jeu_id
             WHERE jg.genre_id = ? AND jg.jeu_id <> ? ORDER BY jg.jeu_id DESC LIMIT 8'
        );
        $st->execute([$genres[0]['id'], $id]);
        $similar = array_map(fn($r) => [
            'id' => (int) $r['id'],
            'titre' => $r['titre'],
            'image_url' => $r['image_url'],
            'rarete' => $r['rarete'],
            'date_sortie' => $r['date_sortie'],
            'genres' => [],
        ], $st->fetchAll());
    }

    reply(200, [
        'game' => [
            'id' => (int) $game['id'],
            'titre' => $game['titre'],
            'date_sortie' => $game['date_sortie'],
            'description' => $game['description'],
            'image_url' => $game['image_url'],
            'rarete' => $rarete,
            'rang' => $game['rang'] !== null ? (int) $game['rang'] : null,
            'rang_max' => $rangMax,
            'prix_min' => $game['prix_min'] !== null ? (int) $game['prix_min'] : null,
            'genres' => array_column($genres, 'nom'),
        ],
        'proprietaires' => (int) $own['owners'],
        'total' => (int) $own['total'],
        'mine' => $mine,
        'depuis' => $depuis,
        'odds_booster' => $classic !== null ? round(wkPerBooster($classic), 4) : null,
        'sources' => $sources,
        'market' => marketStats($pdo, $id),
        'similar' => $similar,
    ]);
} catch (Throwable $e) {
    error_log('GameVault wiki: ' . $e->getMessage());
    reply(500, ['error' => 'server_error']);
}
