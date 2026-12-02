<?php
declare(strict_types=1);

require __DIR__ . '/bootstrap.php';
require_once __DIR__ . '/tirage.php';
require_once __DIR__ . '/stats.php';

try {
    if ($_SERVER['REQUEST_METHOD'] !== 'GET') {
        header('Allow: GET');
        reply(405, ['error' => 'method_not_allowed']);
    }
    $id = filter_var($_GET['id'] ?? null, FILTER_VALIDATE_INT);
    if ($id === false || $id === null || $id < 1) {
        reply(422, ['error' => 'invalid_id']);
    }

    $pdo = db();
    $st = $pdo->prepare('SELECT rarete, rang FROM jeux WHERE id = ?');
    $st->execute([$id]);
    $game = $st->fetch();
    if (!$game) {
        reply(404, ['error' => 'not_found']);
    }
    $rarete = $game['rarete'];

    $st = $pdo->prepare('SELECT COALESCE(SUM(quantite), 0) AS total, COUNT(*) AS owners FROM collections WHERE jeu_id = ?');
    $st->execute([$id]);
    $row = $st->fetch();

    $mine = null;
    $depuis = null;
    if (isset($_COOKIE['gv_session'])) {
        $uid = sessionUserId();
        if ($uid !== null) {
            $st = $pdo->prepare('SELECT quantite, ajoute_le FROM collections WHERE joueur_id = ? AND jeu_id = ?');
            $st->execute([$uid, $id]);
            $mineRow = $st->fetch();
            $mine = $mineRow ? (int) $mineRow['quantite'] : 0;
            $depuis = $mineRow ? $mineRow['ajoute_le'] : null;
        }
    }

    $counts = rarityCounts($pdo);
    $market = marketStats($pdo, $id);
    unset($market['series']);

    reply(200, [
        'id' => $id,
        'rarete' => $rarete,
        'rang' => $game['rang'] !== null ? (int) $game['rang'] : null,
        'rang_max' => $counts[$rarete] ?? null,
        'total' => (int) $row['total'],
        'proprietaires' => (int) $row['owners'],
        'mine' => $mine,
        'depuis' => $depuis,
        'market' => $market,
    ]);
} catch (Throwable $e) {
    error_log('GameVault carte: ' . $e->getMessage());
    reply(500, ['error' => 'server_error']);
}
