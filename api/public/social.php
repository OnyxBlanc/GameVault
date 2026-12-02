<?php
declare(strict_types=1);

require __DIR__ . '/bootstrap.php';
require_once __DIR__ . '/constants.php';

$pdo = null;

try {
    $action = isset($_GET['a']) && is_string($_GET['a']) ? $_GET['a'] : 'leaderboard';
    $method = $_SERVER['REQUEST_METHOD'];
    $reads = ['leaderboard', 'friends'];
    $writes = ['friend_request', 'friend_accept', 'friend_decline', 'friend_remove'];

    if (in_array($action, $reads, true)) {
        if ($method !== 'GET') {
            header('Allow: GET');
            reply(405, ['error' => 'method_not_allowed']);
        }
    } elseif (in_array($action, $writes, true)) {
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

    if ($action === 'leaderboard') {
        $st = $pdo->query(
            'SELECT j.id, j.pseudo, j.credits,
                    COUNT(c.jeu_id) AS uniques,
                    COALESCE(SUM(c.quantite), 0) AS total_cards
             FROM joueurs j
             LEFT JOIN collections c ON c.joueur_id = j.id
             WHERE j.banned = 0
             GROUP BY j.id, j.pseudo, j.credits
             ORDER BY uniques DESC, total_cards DESC, j.pseudo ASC
             LIMIT 50'
        );
        $rows = $st->fetchAll();
        $items = [];
        $i = 1;
        foreach ($rows as $r) {
            $items[] = [
                'rank' => $i++,
                'id' => (int) $r['id'],
                'pseudo' => $r['pseudo'],
                'credits' => (int) $r['credits'],
                'uniques' => (int) $r['uniques'],
                'total_cards' => (int) $r['total_cards'],
            ];
        }
        reply(200, ['items' => $items]);
    }

    $uid = requireUser($pdo);

    if ($action === 'friends') {
        $mine = $pdo->prepare(
            'SELECT u.id, u.pseudo, u.credits, COUNT(c.jeu_id) AS uniques
             FROM amis f
             JOIN joueurs u ON u.id = f.ami_id
             LEFT JOIN collections c ON c.joueur_id = u.id
             WHERE f.joueur_id = ? AND f.statut = \'accepted\'
             GROUP BY u.id, u.pseudo, u.credits
             ORDER BY u.pseudo'
        );
        $mine->execute([$uid]);

        $incoming = $pdo->prepare(
            'SELECT u.id, u.pseudo, f.cree_le
             FROM amis f JOIN joueurs u ON u.id = f.joueur_id
             WHERE f.ami_id = ? AND f.statut = \'pending\'
             ORDER BY f.cree_le DESC'
        );
        $incoming->execute([$uid]);

        $outgoing = $pdo->prepare(
            'SELECT u.id, u.pseudo, f.cree_le
             FROM amis f JOIN joueurs u ON u.id = f.ami_id
             WHERE f.joueur_id = ? AND f.statut = \'pending\'
             ORDER BY f.cree_le DESC'
        );
        $outgoing->execute([$uid]);

        reply(200, [
            'friends' => array_map(fn($r) => [
                'id' => (int) $r['id'],
                'pseudo' => $r['pseudo'],
                'credits' => (int) $r['credits'],
                'uniques' => (int) $r['uniques'],
            ], $mine->fetchAll()),
            'incoming' => $incoming->fetchAll(),
            'outgoing' => $outgoing->fetchAll(),
        ]);
    }

    $d = body();

    if ($action === 'friend_request') {
        $pseudo = is_string($d['pseudo'] ?? null) ? trim($d['pseudo']) : '';
        if ($pseudo === '' || mb_strlen($pseudo) > 32) {
            reply(422, ['error' => 'invalid_pseudo']);
        }
        $st = $pdo->prepare('SELECT id FROM joueurs WHERE pseudo = ? AND banned = 0');
        $st->execute([$pseudo]);
        $target = $st->fetchColumn();
        if ($target === false) {
            reply(404, ['error' => 'player_not_found']);
        }
        $target = (int) $target;
        if ($target === $uid) {
            reply(422, ['error' => 'cannot_add_self']);
        }
        $st = $pdo->prepare('SELECT statut FROM amis WHERE joueur_id = ? AND ami_id = ?');
        $st->execute([$uid, $target]);
        $existing = $st->fetchColumn();
        if ($existing === 'accepted') {
            reply(409, ['error' => 'already_friends']);
        }
        if ($existing === 'pending') {
            reply(409, ['error' => 'request_already_sent']);
        }
        $st = $pdo->prepare('SELECT statut FROM amis WHERE joueur_id = ? AND ami_id = ?');
        $st->execute([$target, $uid]);
        if ($st->fetchColumn() === 'pending') {
            $pdo->beginTransaction();
            $pdo->prepare('UPDATE amis SET statut = \'accepted\' WHERE joueur_id = ? AND ami_id = ?')->execute([$target, $uid]);
            $pdo->prepare('INSERT IGNORE INTO amis (joueur_id, ami_id, statut) VALUES (?, ?, \'accepted\')')->execute([$uid, $target]);
            $pdo->commit();
            reply(200, ['ok' => true, 'accepted' => true]);
        }
        $pdo->prepare('INSERT IGNORE INTO amis (joueur_id, ami_id, statut) VALUES (?, ?, \'pending\')')->execute([$uid, $target]);
        reply(200, ['ok' => true, 'accepted' => false]);
    }

    if ($action === 'friend_accept') {
        $id = (int) ($d['id'] ?? 0);
        if ($id < 1) {
            reply(422, ['error' => 'invalid_id']);
        }
        $pdo->beginTransaction();
        $st = $pdo->prepare("SELECT 1 FROM amis WHERE joueur_id = ? AND ami_id = ? AND statut = 'pending' FOR UPDATE");
        $st->execute([$id, $uid]);
        if (!$st->fetchColumn()) {
            $pdo->rollBack();
            reply(404, ['error' => 'not_found']);
        }
        $pdo->prepare("UPDATE amis SET statut = 'accepted' WHERE joueur_id = ? AND ami_id = ?")->execute([$id, $uid]);
        $pdo->prepare("INSERT IGNORE INTO amis (joueur_id, ami_id, statut) VALUES (?, ?, 'accepted')")->execute([$uid, $id]);
        $pdo->commit();
        reply(200, ['ok' => true]);
    }

    if ($action === 'friend_decline') {
        $id = (int) ($d['id'] ?? 0);
        if ($id < 1) {
            reply(422, ['error' => 'invalid_id']);
        }
        $pdo->prepare("DELETE FROM amis WHERE joueur_id = ? AND ami_id = ? AND statut = 'pending'")->execute([$id, $uid]);
        reply(200, ['ok' => true]);
    }

    if ($action === 'friend_remove') {
        $id = (int) ($d['id'] ?? 0);
        if ($id < 1) {
            reply(422, ['error' => 'invalid_id']);
        }
        $pdo->prepare('DELETE FROM amis WHERE (joueur_id = ? AND ami_id = ?) OR (joueur_id = ? AND ami_id = ?)')
            ->execute([$uid, $id, $id, $uid]);
        reply(200, ['ok' => true]);
    }
} catch (Throwable $e) {
    if ($pdo instanceof PDO && $pdo->inTransaction()) {
        $pdo->rollBack();
    }
    error_log('GameVault social: ' . $e->getMessage());
    reply(500, ['error' => 'server_error']);
}
