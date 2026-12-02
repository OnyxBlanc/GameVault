<?php
declare(strict_types=1);

require __DIR__ . '/bootstrap.php';

const COL_PER = 24;
const COL_TIERS = ['commun', 'peu_commun', 'rare', 'epique', 'legendaire', 'mythique', 'ethere'];

$pdo = null;

try {
    if ($_SERVER['REQUEST_METHOD'] !== 'GET') {
        header('Allow: GET');
        reply(405, ['error' => 'method_not_allowed']);
    }
    $action = isset($_GET['a']) && is_string($_GET['a']) ? $_GET['a'] : 'list';
    if ($action !== 'list') {
        reply(404, ['error' => 'not_found']);
    }

    $pdo = db();
    $uid = requireUser($pdo);

    $q = mb_substr(trim((string) ($_GET['q'] ?? '')), 0, 100);
    $genre = (int) ($_GET['genre'] ?? 0);
    $page = min(10000, max(1, (int) ($_GET['page'] ?? 1)));
    $scope = is_string($_GET['scope'] ?? null) ? $_GET['scope'] : 'owned';
    $sort = is_string($_GET['sort'] ?? null) ? $_GET['sort'] : 'rarete_desc';
    $rar = array_values(array_intersect(explode(',', (string) ($_GET['rarete'] ?? '')), COL_TIERS));

    $where = [];
    $wParams = [];
    if ($scope === 'owned') {
        $where[] = 'c.jeu_id IS NOT NULL';
    } elseif ($scope === 'missing') {
        $where[] = 'c.jeu_id IS NULL';
    } elseif ($scope === 'dupes') {
        $where[] = 'c.quantite > 1';
    }
    if ($q !== '') {
        $where[] = 'j.titre LIKE ?';
        $wParams[] = '%' . addcslashes($q, '%_\\') . '%';
    }
    if ($genre > 0) {
        $where[] = 'EXISTS (SELECT 1 FROM jeu_genres x WHERE x.jeu_id = j.id AND x.genre_id = ?)';
        $wParams[] = $genre;
    }
    if ($rar) {
        $where[] = 'j.rarete IN (' . implode(',', array_fill(0, count($rar), '?')) . ')';
        $wParams = array_merge($wParams, $rar);
    }
    $sqlWhere = $where ? 'WHERE ' . implode(' AND ', $where) : '';
    $join = 'LEFT JOIN collections c ON c.jeu_id = j.id AND c.joueur_id = ?';
    $params = array_merge([$uid], $wParams);

    switch ($sort) {
        case 'nom_asc':
            $order = 'j.titre, j.id';
            break;
        case 'nom_desc':
            $order = 'j.titre DESC, j.id';
            break;
        case 'rarete_asc':
            $order = 'j.rarete_ord, j.titre, j.id';
            break;
        case 'quantite_desc':
            $order = 'COALESCE(c.quantite, 0) DESC, j.titre, j.id';
            break;
        default:
            $order = 'j.rarete_ord DESC, j.titre, j.id';
    }

    $st = $pdo->prepare("SELECT COUNT(*) FROM jeux j $join $sqlWhere");
    $st->execute($params);
    $total = (int) $st->fetchColumn();

    $offset = ($page - 1) * COL_PER;
    $genresSql = "(SELECT GROUP_CONCAT(g.nom ORDER BY g.nom SEPARATOR '|') FROM jeu_genres jg JOIN genres g ON g.id = jg.genre_id WHERE jg.jeu_id = j.id)";
    $st = $pdo->prepare(
        "SELECT j.id, j.titre, j.date_sortie, j.image_url, j.rarete, c.quantite, $genresSql AS genres
         FROM jeux j $join $sqlWhere ORDER BY $order LIMIT " . COL_PER . " OFFSET $offset"
    );
    $st->execute($params);

    $items = array_map(function ($r) {
        return [
            'id' => (int) $r['id'],
            'titre' => $r['titre'],
            'date_sortie' => $r['date_sortie'],
            'image_url' => $r['image_url'],
            'rarete' => $r['rarete'],
            'quantite' => (int) ($r['quantite'] ?? 0),
            'genres' => ($r['genres'] ?? '') === '' ? [] : explode('|', $r['genres']),
        ];
    }, $st->fetchAll());

    reply(200, [
        'items' => $items,
        'page' => $page,
        'pages' => max(1, (int) ceil($total / COL_PER)),
        'total' => $total,
    ]);
} catch (Throwable $e) {
    error_log('GameVault collection: ' . $e->getMessage());
    reply(500, ['error' => 'server_error']);
}
