<?php
declare(strict_types=1);

require __DIR__ . '/bootstrap.php';
require_once __DIR__ . '/constants.php';

function areFriends(PDO $pdo, int $a, int $b): bool
{
    $st = $pdo->prepare("SELECT 1 FROM amis WHERE joueur_id = ? AND ami_id = ? AND statut = 'accepted'");
    $st->execute([$a, $b]);
    return (bool) $st->fetchColumn();
}

$pdo = null;

try {
    $action = isset($_GET['a']) && is_string($_GET['a']) ? $_GET['a'] : 'leaderboard';
    $method = $_SERVER['REQUEST_METHOD'];
    $reads = ['leaderboard', 'friends', 'messages', 'friend_collection'];
    $writes = ['friend_request', 'friend_accept', 'friend_decline', 'friend_remove', 'message_send'];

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
        reply(200, ['items' => $items, 'me' => sessionUserId()]);
    }

    $uid = requireUser($pdo);

    if ($action === 'friends') {
        $mine = $pdo->prepare(
            'SELECT u.id, u.pseudo, u.credits, COUNT(c.jeu_id) AS uniques,
                    (SELECT COUNT(*) FROM messages m WHERE m.de_id = u.id AND m.a_id = ? AND m.lu = 0) AS unread
             FROM amis f
             JOIN joueurs u ON u.id = f.ami_id
             LEFT JOIN collections c ON c.joueur_id = u.id
             WHERE f.joueur_id = ? AND f.statut = \'accepted\'
             GROUP BY u.id, u.pseudo, u.credits
             ORDER BY u.pseudo'
        );
        $mine->execute([$uid, $uid]);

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
            'me' => $uid,
            'friends' => array_map(fn($r) => [
                'id' => (int) $r['id'],
                'pseudo' => $r['pseudo'],
                'credits' => (int) $r['credits'],
                'uniques' => (int) $r['uniques'],
                'unread' => (int) $r['unread'],
            ], $mine->fetchAll()),
            'incoming' => $incoming->fetchAll(),
            'outgoing' => $outgoing->fetchAll(),
        ]);
    }

    if ($action === 'messages') {
        $fid = (int) ($_GET['id'] ?? 0);
        $after = max(0, (int) ($_GET['after'] ?? 0));
        if ($fid < 1 || !areFriends($pdo, $uid, $fid)) {
            reply(403, ['error' => 'not_friends']);
        }
        $st = $pdo->prepare(
            'SELECT m.id, m.de_id, m.texte, m.jeu_id, m.cree_le, j.titre, j.rarete, j.image_url
             FROM messages m LEFT JOIN jeux j ON j.id = m.jeu_id
             WHERE ((m.de_id = ? AND m.a_id = ?) OR (m.de_id = ? AND m.a_id = ?)) AND m.id > ?
             ORDER BY m.id DESC LIMIT 100'
        );
        $st->execute([$uid, $fid, $fid, $uid, $after]);
        $rows = array_reverse($st->fetchAll());
        $pdo->prepare('UPDATE messages SET lu = 1 WHERE de_id = ? AND a_id = ? AND lu = 0')->execute([$fid, $uid]);
        reply(200, ['items' => array_map(fn($r) => [
            'id' => (int) $r['id'],
            'de_id' => (int) $r['de_id'],
            'texte' => $r['texte'],
            'jeu_id' => $r['jeu_id'] !== null ? (int) $r['jeu_id'] : null,
            'titre' => $r['titre'],
            'rarete' => $r['rarete'],
            'image_url' => $r['image_url'],
            'cree_le' => $r['cree_le'],
        ], $rows)]);
    }

    if ($action === 'friend_collection') {
        $fid = (int) ($_GET['id'] ?? 0);
        if ($fid < 1 || !areFriends($pdo, $uid, $fid)) {
            reply(403, ['error' => 'not_friends']);
        }
        $q = mb_substr(trim((string) ($_GET['q'] ?? '')), 0, 100);
        $page = min(10000, max(1, (int) ($_GET['page'] ?? 1)));
        $per = 24;
        $where = 'c.joueur_id = ?';
        $params = [$fid];
        if ($q !== '') {
            $where .= ' AND j.titre LIKE ?';
            $params[] = '%' . addcslashes($q, '%_\\') . '%';
        }
        $st = $pdo->prepare("SELECT COUNT(*) FROM collections c JOIN jeux j ON j.id = c.jeu_id WHERE $where");
        $st->execute($params);
        $total = (int) $st->fetchColumn();
        $offset = ($page - 1) * $per;
        $st = $pdo->prepare(
            "SELECT j.id, j.titre, j.rarete, j.image_url, c.quantite
             FROM collections c JOIN jeux j ON j.id = c.jeu_id
             WHERE $where ORDER BY j.rarete_ord DESC, j.titre, j.id LIMIT $per OFFSET $offset"
        );
        $st->execute($params);
        $items = array_map(fn($r) => [
            'id' => (int) $r['id'],
            'titre' => $r['titre'],
            'rarete' => $r['rarete'],
            'image_url' => $r['image_url'],
            'quantite' => (int) $r['quantite'],
        ], $st->fetchAll());
        reply(200, ['items' => $items, 'page' => $page, 'pages' => max(1, (int) ceil($total / $per)), 'total' => $total]);
    }

    $d = body();

    if ($action === 'message_send') {
        $to = (int) ($d['to'] ?? 0);
        $texte = is_string($d['texte'] ?? null) ? trim($d['texte']) : '';
        $jeuId = (int) ($d['jeu_id'] ?? 0);
        if ($to < 1 || !areFriends($pdo, $uid, $to)) {
            reply(403, ['error' => 'not_friends']);
        }
        if (mb_strlen($texte) > 500) {
            reply(422, ['error' => 'message_too_long']);
        }
        if ($texte === '' && $jeuId < 1) {
            reply(422, ['error' => 'empty_message']);
        }
        if ($jeuId > 0) {
            $st = $pdo->prepare('SELECT 1 FROM collections WHERE joueur_id = ? AND jeu_id = ?');
            $st->execute([$uid, $jeuId]);
            if (!$st->fetchColumn()) {
                reply(422, ['error' => 'card_not_owned']);
            }
        }
        $st = $pdo->prepare('SELECT COUNT(*) FROM messages WHERE de_id = ? AND cree_le > (NOW() - INTERVAL 10 SECOND)');
        $st->execute([$uid]);
        if ((int) $st->fetchColumn() >= 8) {
            reply(429, ['error' => 'too_many_messages']);
        }
        $pdo->prepare('INSERT INTO messages (de_id, a_id, texte, jeu_id) VALUES (?, ?, ?, ?)')
            ->execute([$uid, $to, $texte, $jeuId > 0 ? $jeuId : null]);
        reply(200, ['ok' => true, 'id' => (int) $pdo->lastInsertId()]);
    }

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
