<?php
declare(strict_types=1);

require __DIR__ . '/bootstrap.php';
require_once __DIR__ . '/constants.php';

/** Sort un jeu de sa rareté en comblant son rang par le dernier jeu de la rareté (rangs contigus). */
function rangDetach(PDO $pdo, int $id): void
{
    $st = $pdo->prepare('SELECT rarete, rang FROM jeux WHERE id = ? FOR UPDATE');
    $st->execute([$id]);
    $g = $st->fetch();
    if (!$g || $g['rang'] === null) {
        return;
    }
    $st = $pdo->prepare('SELECT id, rang FROM jeux WHERE rarete = ? AND rang IS NOT NULL ORDER BY rang DESC LIMIT 1 FOR UPDATE');
    $st->execute([$g['rarete']]);
    $last = $st->fetch();
    if ($last && (int) $last['id'] !== $id) {
        $pdo->prepare('UPDATE jeux SET rang = ? WHERE id = ?')->execute([$g['rang'], $last['id']]);
    }
}

/** Place un jeu en fin de la rareté donnée. */
function rangAttach(PDO $pdo, int $id, string $rarete): void
{
    $st = $pdo->prepare('SELECT COALESCE(MAX(rang), 0) FROM jeux WHERE rarete = ? AND id <> ?');
    $st->execute([$rarete, $id]);
    $next = (int) $st->fetchColumn() + 1;
    $pdo->prepare('UPDATE jeux SET rarete = ?, rang = ? WHERE id = ?')->execute([$rarete, $next, $id]);
}

function requireAdmin(PDO $pdo): int
{
    $uid = sessionUserId();
    if ($uid === null) {
        reply(401, ['error' => 'unauthenticated']);
    }
    $st = $pdo->prepare('SELECT is_admin, banned FROM joueurs WHERE id = ?');
    $st->execute([$uid]);
    $row = $st->fetch();
    if (!$row || (int) $row['is_admin'] !== 1 || (int) $row['banned'] === 1) {
        reply(403, ['error' => 'forbidden']);
    }
    return $uid;
}

function logAction(PDO $pdo, int $adminId, string $action, ?string $target, ?string $details = null): void
{
    $pdo->prepare('INSERT INTO admin_logs (admin_id, action, cible, details) VALUES (?, ?, ?, ?)')
        ->execute([$adminId, $action, $target, $details]);
}

$pdo = null;

try {
    $action = isset($_GET['a']) && is_string($_GET['a']) ? $_GET['a'] : 'overview';
    $method = $_SERVER['REQUEST_METHOD'];
    $reads = ['overview', 'players', 'games', 'player_collection', 'player_succes'];
    $writes = [
        'player_update',
        'player_moderate',
        'player_clear_collection',
        'player_card_set',
        'player_clear_succes',
        'player_succes_set',
        'game_rarity',
        'game_min_price',
        'game_delete',
        'settings_save',
    ];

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
    $adminId = requireAdmin($pdo);

    switch ($action) {
        case 'overview':
            $stats = [
                'players' => (int) $pdo->query('SELECT COUNT(*) FROM joueurs')->fetchColumn(),
                'banned' => (int) $pdo->query('SELECT COUNT(*) FROM joueurs WHERE banned = 1 OR (timeout_until IS NOT NULL AND timeout_until > NOW())')->fetchColumn(),
                'games' => (int) $pdo->query('SELECT COUNT(*) FROM jeux')->fetchColumn(),
                'cards' => (int) $pdo->query('SELECT COALESCE(SUM(quantite), 0) FROM collections')->fetchColumn(),
            ];
            $settings = [];
            foreach ($pdo->query('SELECT cle, valeur FROM site_settings')->fetchAll() as $r) {
                $settings[$r['cle']] = $r['valeur'];
            }
            $logs = $pdo->query(
                'SELECT l.id, j.pseudo AS admin_pseudo, l.action, l.cible, l.details, l.cree_le FROM admin_logs l JOIN joueurs j ON j.id = l.admin_id ORDER BY l.id DESC LIMIT 30'
            )->fetchAll();
            reply(200, ['stats' => $stats, 'settings' => $settings, 'logs' => $logs]);
            break;

        case 'players':
            $q = mb_substr(trim((string) ($_GET['q'] ?? '')), 0, 64);
            $where = $q !== '' ? 'WHERE j.pseudo LIKE ?' : '';
            $params = $q !== '' ? [addcslashes($q, '%_\\') . '%'] : [];
            $st = $pdo->prepare(
                'SELECT j.id, j.pseudo, j.credits, j.boosters_gratuits, j.starter_claimed, j.is_admin, j.banned, j.timeout_until, j.ban_reason,
                        (j.timeout_until IS NOT NULL AND j.timeout_until > NOW()) AS in_timeout,
                        (SELECT COUNT(*) FROM collections c WHERE c.joueur_id = j.id) AS uniques,
                        (SELECT COALESCE(SUM(c.quantite), 0) FROM collections c WHERE c.joueur_id = j.id) AS total_cards,
                        (SELECT COUNT(*) FROM joueur_succes s WHERE s.joueur_id = j.id) AS succes_count
                 FROM joueurs j ' . $where . ' ORDER BY j.id DESC LIMIT 50'
            );
            $st->execute($params);
            $items = array_map(function ($r) {
                return [
                    'id' => (int) $r['id'],
                    'pseudo' => $r['pseudo'],
                    'credits' => (int) $r['credits'],
                    'boosters_gratuits' => (int) $r['boosters_gratuits'],
                    'starter_claimed' => (int) $r['starter_claimed'],
                    'is_admin' => (int) $r['is_admin'],
                    'banned' => (int) $r['banned'],
                    'in_timeout' => (int) $r['in_timeout'],
                    'timeout_until' => $r['timeout_until'],
                    'ban_reason' => $r['ban_reason'],
                    'uniques' => (int) $r['uniques'],
                    'total_cards' => (int) $r['total_cards'],
                    'succes_count' => (int) $r['succes_count'],
                ];
            }, $st->fetchAll());
            reply(200, ['items' => $items]);
            break;

        case 'player_collection':
            $id = (int) ($_GET['id'] ?? 0);
            if ($id < 1) {
                reply(422, ['error' => 'invalid_player']);
            }
            $q = mb_substr(trim((string) ($_GET['q'] ?? '')), 0, 100);
            $where = $q !== '' ? 'AND j.titre LIKE ?' : '';
            $params = $q !== '' ? [$id, addcslashes($q, '%_\\') . '%'] : [$id];
            $st = $pdo->prepare(
                'SELECT j.id AS jeu_id, j.titre, j.rarete, c.quantite, c.ajoute_le FROM collections c JOIN jeux j ON j.id = c.jeu_id WHERE c.joueur_id = ? ' . $where
                . ' ORDER BY FIELD(j.rarete, ' . implode(', ', array_map([$pdo, 'quote'], array_reverse(RARITIES))) . '), j.titre LIMIT 100'
            );
            $st->execute($params);
            $items = array_map(fn($r) => [
                'jeu_id' => (int) $r['jeu_id'],
                'titre' => $r['titre'],
                'rarete' => $r['rarete'],
                'quantite' => (int) $r['quantite'],
                'ajoute_le' => $r['ajoute_le'],
            ], $st->fetchAll());
            reply(200, ['items' => $items]);
            break;

        case 'player_card_set':
            $d = body();
            $id = (int) ($d['id'] ?? 0);
            $jeuId = (int) ($d['jeu_id'] ?? 0);
            $qty = (int) ($d['quantite'] ?? 0);
            if ($id < 1 || $jeuId < 1) {
                reply(422, ['error' => 'invalid_params']);
            }
            if ($qty <= 0) {
                $pdo->prepare('DELETE FROM collections WHERE joueur_id = ? AND jeu_id = ?')->execute([$id, $jeuId]);
                logAction($pdo, $adminId, 'card_remove', 'joueur#' . $id, 'jeu#' . $jeuId);
            } else {
                $stCheck = $pdo->prepare('SELECT id FROM jeux WHERE id = ?');
                $stCheck->execute([$jeuId]);
                if (!$stCheck->fetchColumn()) {
                    reply(404, ['error' => 'game_not_found']);
                }
                $pdo->prepare('INSERT INTO collections (joueur_id, jeu_id, quantite) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE quantite = ?')
                    ->execute([$id, $jeuId, $qty, $qty]);
                logAction($pdo, $adminId, 'card_set', 'joueur#' . $id, 'jeu#' . $jeuId . ' ×' . $qty);
            }
            reply(200, ['ok' => true]);
            break;

        case 'player_succes':
            $id = (int) ($_GET['id'] ?? 0);
            if ($id < 1) {
                reply(422, ['error' => 'invalid_player']);
            }
            $st = $pdo->prepare('SELECT code, debloque_le, recompense_reclamee FROM joueur_succes WHERE joueur_id = ? ORDER BY debloque_le DESC');
            $st->execute([$id]);
            $items = array_map(fn($r) => [
                'code' => $r['code'],
                'debloque_le' => $r['debloque_le'],
                'recompense_reclamee' => (int) $r['recompense_reclamee'],
            ], $st->fetchAll());
            reply(200, ['items' => $items]);
            break;

        case 'player_succes_set':
            $d = body();
            $id = (int) ($d['id'] ?? 0);
            $code = is_string($d['code'] ?? null) ? trim($d['code']) : '';
            $mode = is_string($d['mode'] ?? null) ? $d['mode'] : '';
            if ($id < 1 || $code === '' || strlen($code) > 48) {
                reply(422, ['error' => 'invalid_params']);
            }
            if ($mode === 'add') {
                if (!in_array($code, array_column(ACHIEVEMENTS, 'code'), true)) {
                    reply(422, ['error' => 'unknown_code']);
                }
                $pdo->prepare('INSERT IGNORE INTO joueur_succes (joueur_id, code) VALUES (?, ?)')->execute([$id, $code]);
                logAction($pdo, $adminId, 'succes_add', 'joueur#' . $id, $code);
            } elseif ($mode === 'remove') {
                $pdo->prepare('DELETE FROM joueur_succes WHERE joueur_id = ? AND code = ?')->execute([$id, $code]);
                logAction($pdo, $adminId, 'succes_remove', 'joueur#' . $id, $code);
            } elseif ($mode === 'reset_claim') {
                $pdo->prepare('UPDATE joueur_succes SET recompense_reclamee = 0 WHERE joueur_id = ? AND code = ?')->execute([$id, $code]);
                logAction($pdo, $adminId, 'succes_reset_claim', 'joueur#' . $id, $code);
            } else {
                reply(422, ['error' => 'invalid_mode']);
            }
            reply(200, ['ok' => true]);
            break;

        case 'player_update':
            $d = body();
            $id = (int) ($d['id'] ?? 0);
            if ($id < 1) {
                reply(422, ['error' => 'invalid_player']);
            }
            $credits = max(0, (int) ($d['credits'] ?? 0));
            $boosters = max(0, min(500, (int) ($d['boosters_gratuits'] ?? 0)));
            $starter = !empty($d['starter_claimed']) ? 1 : 0;
            $isAdmin = !empty($d['is_admin']) ? 1 : 0;
            if ($id === $adminId && $isAdmin === 0) {
                reply(422, ['error' => 'cannot_demote_self']);
            }
            $pdo->prepare('UPDATE joueurs SET credits = ?, boosters_gratuits = ?, starter_claimed = ?, is_admin = ? WHERE id = ?')
                ->execute([$credits, $boosters, $starter, $isAdmin, $id]);
            logAction($pdo, $adminId, 'player_update', 'joueur#' . $id, 'credits=' . $credits . ', boosters=' . $boosters . ', starter=' . $starter . ', admin=' . $isAdmin);
            reply(200, ['ok' => true]);
            break;

        case 'player_moderate':
            $d = body();
            $id = (int) ($d['id'] ?? 0);
            $mode = is_string($d['mode'] ?? null) ? $d['mode'] : '';
            $reason = mb_substr(trim((string) ($d['reason'] ?? '')), 0, 255);
            if ($id < 1 || $id === $adminId) {
                reply(422, ['error' => 'invalid_player']);
            }
            if ($mode === 'ban') {
                $pdo->prepare('UPDATE joueurs SET banned = 1, timeout_until = NULL, ban_reason = ? WHERE id = ?')
                    ->execute([$reason !== '' ? $reason : null, $id]);
                logAction($pdo, $adminId, 'ban', 'joueur#' . $id, $reason);
            } elseif ($mode === 'timeout') {
                $minutes = max(1, min(43200, (int) ($d['minutes'] ?? 60)));
                $pdo->prepare('UPDATE joueurs SET banned = 0, timeout_until = DATE_ADD(NOW(), INTERVAL ? MINUTE), ban_reason = ? WHERE id = ?')
                    ->execute([$minutes, $reason !== '' ? $reason : null, $id]);
                logAction($pdo, $adminId, 'timeout', 'joueur#' . $id, $minutes . 'm' . ($reason !== '' ? ' · ' . $reason : ''));
            } elseif ($mode === 'unban') {
                $pdo->prepare('UPDATE joueurs SET banned = 0, timeout_until = NULL, ban_reason = NULL WHERE id = ?')
                    ->execute([$id]);
                logAction($pdo, $adminId, 'unban', 'joueur#' . $id, null);
            } else {
                reply(422, ['error' => 'invalid_mode']);
            }
            reply(200, ['ok' => true]);
            break;

        case 'player_clear_collection':
            $d = body();
            $id = (int) ($d['id'] ?? 0);
            $gameId = (int) ($d['jeu_id'] ?? 0);
            if ($id < 1) {
                reply(422, ['error' => 'invalid_player']);
            }
            if ($gameId > 0) {
                $pdo->prepare('DELETE FROM collections WHERE joueur_id = ? AND jeu_id = ?')->execute([$id, $gameId]);
                logAction($pdo, $adminId, 'remove_card', 'joueur#' . $id, 'jeu#' . $gameId);
            } else {
                $pdo->prepare('DELETE FROM collections WHERE joueur_id = ?')->execute([$id]);
                logAction($pdo, $adminId, 'clear_collection', 'joueur#' . $id, 'Collection vidée');
            }
            reply(200, ['ok' => true]);
            break;

        case 'player_clear_succes':
            $d = body();
            $id = (int) ($d['id'] ?? 0);
            $code = is_string($d['code'] ?? null) ? trim($d['code']) : '';
            if ($id < 1) {
                reply(422, ['error' => 'invalid_player']);
            }
            if ($code !== '') {
                $pdo->prepare('DELETE FROM joueur_succes WHERE joueur_id = ? AND code = ?')->execute([$id, $code]);
                logAction($pdo, $adminId, 'remove_succes', 'joueur#' . $id, $code);
            } else {
                $pdo->prepare('DELETE FROM joueur_succes WHERE joueur_id = ?')->execute([$id]);
                logAction($pdo, $adminId, 'clear_succes', 'joueur#' . $id, 'Succès réinitialisés');
            }
            reply(200, ['ok' => true]);
            break;

        case 'games':
            $q = mb_substr(trim((string) ($_GET['q'] ?? '')), 0, 100);
            $where = $q !== '' ? 'WHERE titre LIKE ?' : '';
            $params = $q !== '' ? [addcslashes($q, '%_\\') . '%'] : [];
            $st = $pdo->prepare('SELECT id, titre, date_sortie, rarete, prix_min FROM jeux ' . $where . ' ORDER BY id DESC LIMIT 40');
            $st->execute($params);
            $items = array_map(fn($r) => [
                'id' => (int) $r['id'],
                'titre' => $r['titre'],
                'date_sortie' => $r['date_sortie'],
                'rarete' => $r['rarete'],
                'prix_min' => $r['prix_min'] !== null ? (int) $r['prix_min'] : null,
            ], $st->fetchAll());
            reply(200, ['items' => $items]);
            break;

        case 'game_rarity':
            $d = body();
            $id = (int) ($d['id'] ?? 0);
            $rarete = is_string($d['rarete'] ?? null) ? $d['rarete'] : '';
            if ($id < 1 || !in_array($rarete, RARITIES, true)) {
                reply(422, ['error' => 'invalid_params']);
            }
            $pdo->beginTransaction();
            rangDetach($pdo, $id);
            rangAttach($pdo, $id, $rarete);
            $pdo->commit();
            logAction($pdo, $adminId, 'game_rarity', 'jeu#' . $id, $rarete);
            reply(200, ['ok' => true]);
            break;

        case 'game_min_price':
            $d = body();
            $id = (int) ($d['id'] ?? 0);
            $raw = $d['prix_min'] ?? null;
            if ($id < 1) {
                reply(422, ['error' => 'invalid_params']);
            }
            $val = ($raw === null || $raw === '' || (int) $raw <= 0) ? null : min(10000000, (int) $raw);
            $pdo->prepare('UPDATE jeux SET prix_min = ? WHERE id = ?')->execute([$val, $id]);
            logAction($pdo, $adminId, 'game_min_price', 'jeu#' . $id, $val === null ? 'auto (rareté)' : (string) $val);
            reply(200, ['ok' => true, 'prix_min' => $val]);
            break;

        case 'game_delete':
            $d = body();
            $id = (int) ($d['id'] ?? 0);
            if ($id < 1) {
                reply(422, ['error' => 'invalid_params']);
            }
            $pdo->beginTransaction();
            rangDetach($pdo, $id);
            $pdo->prepare('DELETE FROM collections WHERE jeu_id = ?')->execute([$id]);
            $pdo->prepare('DELETE FROM jeu_genres WHERE jeu_id = ?')->execute([$id]);
            $pdo->prepare('DELETE FROM jeux WHERE id = ?')->execute([$id]);
            logAction($pdo, $adminId, 'game_delete', 'jeu#' . $id, null);
            $pdo->commit();
            reply(200, ['ok' => true]);
            break;

        case 'settings_save':
            $d = body();
            $marketEnabled = !empty($d['market_enabled']) ? '1' : '0';
            $marketFee = (string) max(0, min(50, (int) ($d['market_fee_pct'] ?? 5)));
            $marketDeposit = (string) max(0, min(50, (int) ($d['market_deposit_pct'] ?? 2)));
            $maintenance = !empty($d['maintenance_mode']) ? '1' : '0';
            $up = $pdo->prepare('INSERT INTO site_settings (cle, valeur) VALUES (?, ?) ON DUPLICATE KEY UPDATE valeur = VALUES(valeur)');
            $up->execute(['market_enabled', $marketEnabled]);
            $up->execute(['market_fee_pct', $marketFee]);
            $up->execute(['market_deposit_pct', $marketDeposit]);
            $up->execute(['maintenance_mode', $maintenance]);
            $minPrices = is_array($d['min_prices'] ?? null) ? $d['min_prices'] : [];
            $savedMins = [];
            foreach (RARITIES as $r) {
                if (array_key_exists($r, $minPrices)) {
                    $v = max(1, min(10000000, (int) $minPrices[$r]));
                    $up->execute(['min_price_' . $r, (string) $v]);
                    $savedMins[] = $r . '=' . $v;
                }
            }
            logAction($pdo, $adminId, 'settings_save', 'site', 'market=' . $marketEnabled . ', fee=' . $marketFee . '%, deposit=' . $marketDeposit . '%, maintenance=' . $maintenance . ($savedMins ? ', mins: ' . implode(' ', $savedMins) : ''));
            reply(200, ['ok' => true]);
            break;
    }
} catch (Throwable $e) {
    if ($pdo instanceof PDO && $pdo->inTransaction()) {
        $pdo->rollBack();
    }
    error_log('GameVault admin: ' . $e->getMessage());
    reply(500, ['error' => 'server_error']);
}
