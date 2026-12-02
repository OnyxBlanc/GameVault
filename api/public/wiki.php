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
    $rangMax = $counts[$game['rarete']] ?? null;
    $odds = null;
    $n = (int) ($counts[$game['rarete']] ?? 0);
    if ($n > 0 && isset(WK_ODDS[$game['rarete']])) {
        $perCard = WK_ODDS[$game['rarete']] / 1000000 / $n;
        $odds = round((1 - (1 - $perCard) ** 5) * 100, 4);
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
            'rarete' => $game['rarete'],
            'rang' => $game['rang'] !== null ? (int) $game['rang'] : null,
            'rang_max' => $rangMax,
            'prix_min' => $game['prix_min'] !== null ? (int) $game['prix_min'] : null,
            'genres' => array_column($genres, 'nom'),
        ],
        'proprietaires' => (int) $own['owners'],
        'total' => (int) $own['total'],
        'mine' => $mine,
        'depuis' => $depuis,
        'odds_booster' => $odds,
        'market' => marketStats($pdo, $id),
        'similar' => $similar,
    ]);
} catch (Throwable $e) {
    error_log('GameVault wiki: ' . $e->getMessage());
    reply(500, ['error' => 'server_error']);
}
