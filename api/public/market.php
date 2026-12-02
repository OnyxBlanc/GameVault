<?php
declare(strict_types=1);

require __DIR__ . '/bootstrap.php';
require_once __DIR__ . '/constants.php';

function marketConfig(PDO $pdo): array
{
    $out = ['enabled' => true, 'fee_pct' => 5, 'deposit_pct' => 2, 'min_prices' => []];
    foreach ($pdo->query("SELECT cle, valeur FROM site_settings WHERE cle IN ('market_enabled', 'market_fee_pct', 'market_deposit_pct') OR cle LIKE 'min_price_%'")->fetchAll() as $r) {
        if ($r['cle'] === 'market_enabled') {
            $out['enabled'] = $r['valeur'] !== '0';
        } elseif ($r['cle'] === 'market_fee_pct') {
            $out['fee_pct'] = max(0, min(50, (int) $r['valeur']));
        } elseif ($r['cle'] === 'market_deposit_pct') {
            $out['deposit_pct'] = max(0, min(50, (int) $r['valeur']));
        } elseif (str_starts_with($r['cle'], 'min_price_')) {
            $out['min_prices'][substr($r['cle'], 10)] = max(1, (int) $r['valeur']);
        }
    }
    return $out;
}

function minPriceForGame(PDO $pdo, int $jeuId, array $minPrices): int
{
    $st = $pdo->prepare('SELECT rarete, prix_min FROM jeux WHERE id = ?');
    $st->execute([$jeuId]);
    $row = $st->fetch();
    if (!$row) {
        reply(404, ['error' => 'game_not_found']);
    }
    if ($row['prix_min'] !== null && (int) $row['prix_min'] > 0) {
        return (int) $row['prix_min'];
    }
    return $minPrices[$row['rarete']] ?? 1;
}

function depositFor(int $total, int $pct): int
{
    return $pct > 0 && $total > 0 ? max(1, (int) ceil($total * $pct / 100)) : 0;
}

function chargeDeposit(PDO $pdo, int $uid, int $deposit): int
{
    $st = $pdo->prepare('SELECT credits FROM joueurs WHERE id = ? FOR UPDATE');
    $st->execute([$uid]);
    $credits = (int) $st->fetchColumn();
    if ($credits < $deposit) {
        $pdo->rollBack();
        reply(402, ['error' => 'insufficient_credits']);
    }
    if ($deposit > 0) {
        $pdo->prepare('UPDATE joueurs SET credits = credits - ? WHERE id = ?')->execute([$deposit, $uid]);
    }
    return $credits - $deposit;
}

function takeCard(PDO $pdo, int $uid, int $jeuId, int $qty): void
{
    $st = $pdo->prepare('SELECT quantite FROM collections WHERE joueur_id = ? AND jeu_id = ? FOR UPDATE');
    $st->execute([$uid, $jeuId]);
    $have = $st->fetchColumn();
    if ($have === false || (int) $have < $qty) {
        reply(422, ['error' => 'insufficient_cards']);
    }
    if ((int) $have === $qty) {
        $pdo->prepare('DELETE FROM collections WHERE joueur_id = ? AND jeu_id = ?')->execute([$uid, $jeuId]);
    } else {
        $pdo->prepare('UPDATE collections SET quantite = quantite - ? WHERE joueur_id = ? AND jeu_id = ?')->execute([$qty, $uid, $jeuId]);
    }
}

function giveCard(PDO $pdo, int $uid, int $jeuId, int $qty): void
{
    $pdo->prepare('INSERT INTO collections (joueur_id, jeu_id, quantite) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE quantite = quantite + VALUES(quantite)')
        ->execute([$uid, $jeuId, $qty]);
}

function expireListings(PDO $pdo): void
{
    $ids = $pdo->query("SELECT id FROM market_listings WHERE statut = 'active' AND expire_le IS NOT NULL AND expire_le <= NOW() LIMIT 20")->fetchAll(PDO::FETCH_COLUMN);
    foreach ($ids as $lid) {
        $pdo->beginTransaction();
        $st = $pdo->prepare("SELECT vendeur_id, jeu_id, quantite FROM market_listings WHERE id = ? AND statut = 'active' AND expire_le IS NOT NULL AND expire_le <= NOW() FOR UPDATE");
        $st->execute([(int) $lid]);
        $row = $st->fetch();
        if (!$row) {
            $pdo->rollBack();
            continue;
        }
        $pdo->prepare("UPDATE market_listings SET statut = 'cancelled' WHERE id = ?")->execute([(int) $lid]);
        giveCard($pdo, (int) $row['vendeur_id'], (int) $row['jeu_id'], (int) $row['quantite']);
        $pdo->commit();
    }
}

function settleExpiredAuctions(PDO $pdo, int $feePct): void
{
    $ids = $pdo->query("SELECT id FROM market_auctions WHERE statut = 'active' AND fin_le <= NOW() LIMIT 20")->fetchAll(PDO::FETCH_COLUMN);
    foreach ($ids as $aid) {
        $pdo->beginTransaction();
        $st = $pdo->prepare("SELECT * FROM market_auctions WHERE id = ? AND statut = 'active' AND fin_le <= NOW() FOR UPDATE");
        $st->execute([(int) $aid]);
        $a = $st->fetch();
        if (!$a) {
            $pdo->rollBack();
            continue;
        }
        $vendeurId = (int) $a['vendeur_id'];
        $jeuId = (int) $a['jeu_id'];
        $winnerId = $a['meilleur_encherisseur_id'] !== null ? (int) $a['meilleur_encherisseur_id'] : null;
        if ($winnerId === null) {
            giveCard($pdo, $vendeurId, $jeuId, 1);
        } else {
            $prix = (int) $a['prix_actuel'];
            $taxe = (int) floor($prix * $feePct / 100);
            $net = $prix - $taxe;
            giveCard($pdo, $winnerId, $jeuId, 1);
            $pdo->prepare('UPDATE joueurs SET credits = credits + ? WHERE id = ?')->execute([$net, $vendeurId]);
            $pdo->prepare("INSERT INTO market_history (type, vendeur_id, acheteur_id, jeu_id, quantite, prix, taxe) VALUES ('auction', ?, ?, ?, 1, ?, ?)")
                ->execute([$vendeurId, $winnerId, $jeuId, $prix, $taxe]);
        }
        $pdo->prepare("UPDATE market_auctions SET statut = 'settled' WHERE id = ?")->execute([(int) $aid]);
        $pdo->commit();
    }
}

$pdo = null;

try {
    $action = isset($_GET['a']) && is_string($_GET['a']) ? $_GET['a'] : 'listings';
    $method = $_SERVER['REQUEST_METHOD'];
    $reads = ['listings', 'auctions', 'trades', 'activity'];
    $writes = ['sell', 'buy', 'cancel_listing', 'auction_create', 'auction_bid', 'trade_create', 'trade_accept', 'trade_cancel'];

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
    $cfg = marketConfig($pdo);
    if (!$cfg['enabled']) {
        reply(503, ['error' => 'market_disabled']);
    }

    if ($action === 'listings') {
        expireListings($pdo);
        $q = mb_substr(trim((string) ($_GET['q'] ?? '')), 0, 100);
        $rarete = is_string($_GET['rarete'] ?? null) ? $_GET['rarete'] : '';
        $sort = is_string($_GET['sort'] ?? null) ? $_GET['sort'] : 'recent';
        $where = ["l.statut = 'active'", '(l.expire_le IS NULL OR l.expire_le > NOW())'];
        $params = [];
        if ($q !== '') {
            $where[] = 'j.titre LIKE ?';
            $params[] = addcslashes($q, '%_\\') . '%';
        }
        if ($rarete !== '' && in_array($rarete, RARITIES, true)) {
            $where[] = 'j.rarete = ?';
            $params[] = $rarete;
        }
        $order = match ($sort) {
            'price_asc' => 'l.prix_unitaire ASC, l.id DESC',
            'price_desc' => 'l.prix_unitaire DESC, l.id DESC',
            'stock_desc' => 'l.quantite DESC, l.prix_unitaire ASC, l.id DESC',
            'rarete_desc' => 'j.rarete_ord DESC, l.prix_unitaire ASC, l.id DESC',
            'rarete_asc' => 'j.rarete_ord ASC, l.prix_unitaire ASC, l.id DESC',
            default => 'l.id DESC',
        };
        $st = $pdo->prepare(
            'SELECT l.id, l.vendeur_id, u.pseudo AS vendeur, l.jeu_id, j.titre, j.rarete, j.image_url, l.quantite, l.prix_unitaire, l.cree_le
             FROM market_listings l
             JOIN jeux j ON j.id = l.jeu_id
             JOIN joueurs u ON u.id = l.vendeur_id
             WHERE ' . implode(' AND ', $where) . ' ORDER BY ' . $order . ' LIMIT 60'
        );
        $st->execute($params);
        reply(200, ['fee_pct' => $cfg['fee_pct'], 'deposit_pct' => $cfg['deposit_pct'], 'min_prices' => $cfg['min_prices'], 'items' => $st->fetchAll()]);
    }

    if ($action === 'auctions') {
        settleExpiredAuctions($pdo, $cfg['fee_pct']);
        $st = $pdo->query(
            "SELECT a.id, a.vendeur_id, u.pseudo AS vendeur, a.jeu_id, j.titre, j.rarete, j.image_url,
                    a.prix_depart, a.prix_actuel, a.achat_immediat, a.meilleur_encherisseur_id, b.pseudo AS meilleur_encherisseur, a.fin_le
             FROM market_auctions a
             JOIN jeux j ON j.id = a.jeu_id
             JOIN joueurs u ON u.id = a.vendeur_id
             LEFT JOIN joueurs b ON b.id = a.meilleur_encherisseur_id
             WHERE a.statut = 'active'
             ORDER BY a.fin_le ASC LIMIT 50"
        );
        reply(200, ['fee_pct' => $cfg['fee_pct'], 'items' => $st->fetchAll()]);
    }

    $uid = requireUser($pdo);

    if ($action === 'trades') {
        $st = $pdo->prepare(
            "SELECT t.id, t.proposeur_id, p.pseudo AS proposeur, t.destinataire_id, d.pseudo AS destinataire,
                    t.credits_offerts, t.credits_demandes, t.statut, t.cree_le
             FROM market_trades t
             JOIN joueurs p ON p.id = t.proposeur_id
             JOIN joueurs d ON d.id = t.destinataire_id
             WHERE (t.proposeur_id = ? OR t.destinataire_id = ?) AND t.statut = 'pending'
             ORDER BY t.id DESC LIMIT 40"
        );
        $st->execute([$uid, $uid]);
        $trades = $st->fetchAll();
        if ($trades) {
            $ids = array_map(fn($t) => (int) $t['id'], $trades);
            $marks = implode(',', array_fill(0, count($ids), '?'));
            $stI = $pdo->prepare(
                'SELECT ti.trade_id, ti.cote, ti.jeu_id, ti.quantite, j.titre, j.rarete, j.image_url
                 FROM market_trade_items ti JOIN jeux j ON j.id = ti.jeu_id WHERE ti.trade_id IN (' . $marks . ')'
            );
            $stI->execute($ids);
            $byTrade = [];
            foreach ($stI->fetchAll() as $it) {
                $byTrade[(int) $it['trade_id']][$it['cote']][] = $it;
            }
            foreach ($trades as &$t) {
                $tid = (int) $t['id'];
                $t['offer'] = $byTrade[$tid]['offer'] ?? [];
                $t['request'] = $byTrade[$tid]['request'] ?? [];
            }
        }
        reply(200, ['items' => $trades]);
    }

    if ($action === 'activity') {
        settleExpiredAuctions($pdo, $cfg['fee_pct']);
        expireListings($pdo);
        $stL = $pdo->prepare(
            "SELECT l.id, l.jeu_id, j.titre, j.rarete, l.quantite, l.prix_unitaire, l.cree_le
             FROM market_listings l JOIN jeux j ON j.id = l.jeu_id
             WHERE l.vendeur_id = ? AND l.statut = 'active' ORDER BY l.id DESC"
        );
        $stL->execute([$uid]);
        $stH = $pdo->prepare(
            'SELECT h.id, h.type, h.vendeur_id, h.acheteur_id, h.jeu_id, j.titre, h.quantite, h.prix, h.taxe, h.cree_le
             FROM market_history h LEFT JOIN jeux j ON j.id = h.jeu_id
             WHERE h.vendeur_id = ? OR h.acheteur_id = ? ORDER BY h.id DESC LIMIT 40'
        );
        $stH->execute([$uid, $uid]);
        reply(200, ['active_listings' => $stL->fetchAll(), 'history' => $stH->fetchAll()]);
    }

    $d = body();

    if ($action === 'sell') {
        $jeuId = (int) ($d['jeu_id'] ?? 0);
        $qty = (int) ($d['quantite'] ?? 1);
        $prix = (int) ($d['prix_unitaire'] ?? 0);
        $hours = (int) ($d['heures'] ?? 24);
        if (!in_array($hours, [12, 24, 48], true)) {
            $hours = 24;
        }
        if ($jeuId < 1 || $qty < 1 || $qty > 99 || $prix < 1 || $prix > 10000000) {
            reply(422, ['error' => 'invalid_params']);
        }
        $minPrice = minPriceForGame($pdo, $jeuId, $cfg['min_prices']);
        if ($prix < $minPrice) {
            reply(422, ['error' => 'price_below_min', 'min' => $minPrice]);
        }
        $deposit = depositFor($prix * $qty, $cfg['deposit_pct']);
        $pdo->beginTransaction();
        takeCard($pdo, $uid, $jeuId, $qty);
        $credits = chargeDeposit($pdo, $uid, $deposit);
        $pdo->prepare('INSERT INTO market_listings (vendeur_id, jeu_id, quantite, prix_unitaire, expire_le) VALUES (?, ?, ?, ?, DATE_ADD(NOW(), INTERVAL ? HOUR))')
            ->execute([$uid, $jeuId, $qty, $prix, $hours]);
        $id = (int) $pdo->lastInsertId();
        $pdo->commit();
        reply(200, ['ok' => true, 'id' => $id, 'deposit' => $deposit, 'credits' => $credits]);
    }

    if ($action === 'cancel_listing') {
        $id = (int) ($d['id'] ?? 0);
        if ($id < 1) {
            reply(422, ['error' => 'invalid_id']);
        }
        $pdo->beginTransaction();
        $st = $pdo->prepare("SELECT jeu_id, quantite FROM market_listings WHERE id = ? AND vendeur_id = ? AND statut = 'active' FOR UPDATE");
        $st->execute([$id, $uid]);
        $row = $st->fetch();
        if (!$row) {
            $pdo->rollBack();
            reply(404, ['error' => 'not_found']);
        }
        $pdo->prepare("UPDATE market_listings SET statut = 'cancelled' WHERE id = ?")->execute([$id]);
        giveCard($pdo, $uid, (int) $row['jeu_id'], (int) $row['quantite']);
        $pdo->commit();
        reply(200, ['ok' => true]);
    }

    if ($action === 'buy') {
        $id = (int) ($d['id'] ?? 0);
        $qty = (int) ($d['quantite'] ?? 1);
        if ($id < 1 || $qty < 1) {
            reply(422, ['error' => 'invalid_params']);
        }
        $pdo->beginTransaction();
        $st = $pdo->prepare("SELECT * FROM market_listings WHERE id = ? AND statut = 'active' AND (expire_le IS NULL OR expire_le > NOW()) FOR UPDATE");
        $st->execute([$id]);
        $l = $st->fetch();
        if (!$l) {
            $pdo->rollBack();
            reply(404, ['error' => 'not_found']);
        }
        $vendeurId = (int) $l['vendeur_id'];
        if ($vendeurId === $uid) {
            $pdo->rollBack();
            reply(422, ['error' => 'cannot_buy_own']);
        }
        if ($qty > (int) $l['quantite']) {
            $pdo->rollBack();
            reply(422, ['error' => 'insufficient_stock']);
        }
        $total = $qty * (int) $l['prix_unitaire'];
        $taxe = (int) floor($total * $cfg['fee_pct'] / 100);
        $net = $total - $taxe;

        $first = min($uid, $vendeurId);
        $second = max($uid, $vendeurId);
        $pdo->prepare('SELECT id FROM joueurs WHERE id IN (?, ?) ORDER BY id FOR UPDATE')->execute([$first, $second]);

        $stC = $pdo->prepare('SELECT credits FROM joueurs WHERE id = ?');
        $stC->execute([$uid]);
        if ((int) $stC->fetchColumn() < $total) {
            $pdo->rollBack();
            reply(402, ['error' => 'insufficient_credits']);
        }

        $pdo->prepare('UPDATE joueurs SET credits = credits - ? WHERE id = ?')->execute([$total, $uid]);
        $pdo->prepare('UPDATE joueurs SET credits = credits + ? WHERE id = ?')->execute([$net, $vendeurId]);
        giveCard($pdo, $uid, (int) $l['jeu_id'], $qty);

        if ($qty === (int) $l['quantite']) {
            $pdo->prepare("UPDATE market_listings SET quantite = 0, statut = 'sold' WHERE id = ?")->execute([$id]);
        } else {
            $pdo->prepare('UPDATE market_listings SET quantite = quantite - ? WHERE id = ?')->execute([$qty, $id]);
        }
        $pdo->prepare("INSERT INTO market_history (type, vendeur_id, acheteur_id, jeu_id, quantite, prix, taxe) VALUES ('sale', ?, ?, ?, ?, ?, ?)")
            ->execute([$vendeurId, $uid, (int) $l['jeu_id'], $qty, $total, $taxe]);
        $pdo->commit();
        reply(200, ['ok' => true, 'paid' => $total, 'taxe' => $taxe]);
    }

    if ($action === 'auction_create') {
        $jeuId = (int) ($d['jeu_id'] ?? 0);
        $prix = (int) ($d['prix_depart'] ?? 0);
        $buyout = (int) ($d['achat_immediat'] ?? 0);
        $hours = max(1, min(168, (int) ($d['heures'] ?? 24)));
        if ($jeuId < 1 || $prix < 1 || $prix > 10000000 || ($buyout > 0 && ($buyout <= $prix || $buyout > 10000000))) {
            reply(422, ['error' => 'invalid_params']);
        }
        $minPrice = minPriceForGame($pdo, $jeuId, $cfg['min_prices']);
        if ($prix < $minPrice) {
            reply(422, ['error' => 'price_below_min', 'min' => $minPrice]);
        }
        $deposit = depositFor($prix, $cfg['deposit_pct']);
        $pdo->beginTransaction();
        takeCard($pdo, $uid, $jeuId, 1);
        $credits = chargeDeposit($pdo, $uid, $deposit);
        $pdo->prepare('INSERT INTO market_auctions (vendeur_id, jeu_id, prix_depart, prix_actuel, achat_immediat, fin_le) VALUES (?, ?, ?, ?, ?, DATE_ADD(NOW(), INTERVAL ? HOUR))')
            ->execute([$uid, $jeuId, $prix, $prix, $buyout > 0 ? $buyout : null, $hours]);
        $id = (int) $pdo->lastInsertId();
        $pdo->commit();
        reply(200, ['ok' => true, 'id' => $id, 'deposit' => $deposit, 'credits' => $credits]);
    }

    if ($action === 'auction_bid') {
        $id = (int) ($d['id'] ?? 0);
        $montant = (int) ($d['montant'] ?? 0);
        if ($id < 1 || $montant < 1) {
            reply(422, ['error' => 'invalid_params']);
        }
        $pdo->beginTransaction();
        $st = $pdo->prepare("SELECT * FROM market_auctions WHERE id = ? AND statut = 'active' AND fin_le > NOW() FOR UPDATE");
        $st->execute([$id]);
        $a = $st->fetch();
        if (!$a) {
            $pdo->rollBack();
            reply(404, ['error' => 'auction_closed']);
        }
        if ((int) $a['vendeur_id'] === $uid) {
            $pdo->rollBack();
            reply(422, ['error' => 'cannot_bid_own']);
        }
        $buyout = $a['achat_immediat'] !== null ? (int) $a['achat_immediat'] : null;
        $instant = false;
        if ($buyout !== null && $montant >= $buyout) {
            $montant = $buyout;
            $instant = true;
        }
        $prevBidder = $a['meilleur_encherisseur_id'] !== null ? (int) $a['meilleur_encherisseur_id'] : null;
        $minBid = $prevBidder === null ? (int) $a['prix_depart'] : (int) $a['prix_actuel'] + 1;
        if ($montant < $minBid) {
            $pdo->rollBack();
            reply(422, ['error' => 'bid_too_low', 'min' => $minBid]);
        }
        $stC = $pdo->prepare('SELECT credits FROM joueurs WHERE id = ? FOR UPDATE');
        $stC->execute([$uid]);
        if ((int) $stC->fetchColumn() < $montant) {
            $pdo->rollBack();
            reply(402, ['error' => 'insufficient_credits']);
        }
        if ($prevBidder !== null) {
            $pdo->prepare('UPDATE joueurs SET credits = credits + ? WHERE id = ?')->execute([(int) $a['prix_actuel'], $prevBidder]);
        }
        $pdo->prepare('UPDATE joueurs SET credits = credits - ? WHERE id = ?')->execute([$montant, $uid]);
        if ($instant) {
            $taxe = (int) floor($montant * $cfg['fee_pct'] / 100);
            $vendeurId = (int) $a['vendeur_id'];
            giveCard($pdo, $uid, (int) $a['jeu_id'], 1);
            $pdo->prepare('UPDATE joueurs SET credits = credits + ? WHERE id = ?')->execute([$montant - $taxe, $vendeurId]);
            $pdo->prepare("INSERT INTO market_history (type, vendeur_id, acheteur_id, jeu_id, quantite, prix, taxe) VALUES ('auction', ?, ?, ?, 1, ?, ?)")
                ->execute([$vendeurId, $uid, (int) $a['jeu_id'], $montant, $taxe]);
            $pdo->prepare("UPDATE market_auctions SET prix_actuel = ?, meilleur_encherisseur_id = ?, statut = 'settled' WHERE id = ?")
                ->execute([$montant, $uid, $id]);
            $pdo->commit();
            reply(200, ['ok' => true, 'prix_actuel' => $montant, 'instant' => true]);
        }
        $pdo->prepare('UPDATE market_auctions SET prix_actuel = ?, meilleur_encherisseur_id = ? WHERE id = ?')
            ->execute([$montant, $uid, $id]);
        $pdo->commit();
        reply(200, ['ok' => true, 'prix_actuel' => $montant]);
    }

    if ($action === 'trade_create') {
        $pseudo = is_string($d['destinataire'] ?? null) ? trim($d['destinataire']) : '';
        $offer = is_array($d['offer'] ?? null) ? $d['offer'] : [];
        $request = is_array($d['request'] ?? null) ? $d['request'] : [];
        $cOff = max(0, (int) ($d['credits_offerts'] ?? 0));
        $cReq = max(0, (int) ($d['credits_demandes'] ?? 0));
        if ($pseudo === '' || (!$offer && $cOff === 0) || (!$request && $cReq === 0)) {
            reply(422, ['error' => 'invalid_params']);
        }
        $stD = $pdo->prepare('SELECT id FROM joueurs WHERE pseudo = ? AND banned = 0');
        $stD->execute([$pseudo]);
        $destId = $stD->fetchColumn();
        if ($destId === false || (int) $destId === $uid) {
            reply(404, ['error' => 'invalid_target']);
        }
        $pdo->beginTransaction();
        if ($cOff > 0) {
            $stC = $pdo->prepare('SELECT credits FROM joueurs WHERE id = ? FOR UPDATE');
            $stC->execute([$uid]);
            if ((int) $stC->fetchColumn() < $cOff) {
                $pdo->rollBack();
                reply(402, ['error' => 'insufficient_credits']);
            }
            $pdo->prepare('UPDATE joueurs SET credits = credits - ? WHERE id = ?')->execute([$cOff, $uid]);
        }
        $pdo->prepare('INSERT INTO market_trades (proposeur_id, destinataire_id, credits_offerts, credits_demandes) VALUES (?, ?, ?, ?)')
            ->execute([$uid, (int) $destId, $cOff, $cReq]);
        $tid = (int) $pdo->lastInsertId();
        $ins = $pdo->prepare('INSERT INTO market_trade_items (trade_id, cote, jeu_id, quantite) VALUES (?, ?, ?, ?)');
        foreach ($offer as $it) {
            $jid = (int) ($it['jeu_id'] ?? 0);
            $q = max(1, (int) ($it['quantite'] ?? 1));
            takeCard($pdo, $uid, $jid, $q);
            $ins->execute([$tid, 'offer', $jid, $q]);
        }
        foreach ($request as $it) {
            $jid = (int) ($it['jeu_id'] ?? 0);
            $q = max(1, (int) ($it['quantite'] ?? 1));
            if ($jid > 0) {
                $ins->execute([$tid, 'request', $jid, $q]);
            }
        }
        $pdo->commit();
        reply(200, ['ok' => true, 'id' => $tid]);
    }

    if ($action === 'trade_cancel') {
        $id = (int) ($d['id'] ?? 0);
        $pdo->beginTransaction();
        $st = $pdo->prepare("SELECT * FROM market_trades WHERE id = ? AND (proposeur_id = ? OR destinataire_id = ?) AND statut = 'pending' FOR UPDATE");
        $st->execute([$id, $uid, $uid]);
        $t = $st->fetch();
        if (!$t) {
            $pdo->rollBack();
            reply(404, ['error' => 'not_found']);
        }
        $newStatus = (int) $t['proposeur_id'] === $uid ? 'cancelled' : 'declined';
        $pdo->prepare('UPDATE market_trades SET statut = ? WHERE id = ?')->execute([$newStatus, $id]);
        if ((int) $t['credits_offerts'] > 0) {
            $pdo->prepare('UPDATE joueurs SET credits = credits + ? WHERE id = ?')->execute([(int) $t['credits_offerts'], (int) $t['proposeur_id']]);
        }
        $stI = $pdo->prepare("SELECT jeu_id, quantite FROM market_trade_items WHERE trade_id = ? AND cote = 'offer'");
        $stI->execute([$id]);
        foreach ($stI->fetchAll() as $it) {
            giveCard($pdo, (int) $t['proposeur_id'], (int) $it['jeu_id'], (int) $it['quantite']);
        }
        $pdo->commit();
        reply(200, ['ok' => true]);
    }

    if ($action === 'trade_accept') {
        $id = (int) ($d['id'] ?? 0);
        $pdo->beginTransaction();
        $st = $pdo->prepare("SELECT * FROM market_trades WHERE id = ? AND destinataire_id = ? AND statut = 'pending' FOR UPDATE");
        $st->execute([$id, $uid]);
        $t = $st->fetch();
        if (!$t) {
            $pdo->rollBack();
            reply(404, ['error' => 'not_found']);
        }
        $propId = (int) $t['proposeur_id'];
        $cReq = (int) $t['credits_demandes'];
        $cOff = (int) $t['credits_offerts'];
        if ($cReq > 0) {
            $stC = $pdo->prepare('SELECT credits FROM joueurs WHERE id = ? FOR UPDATE');
            $stC->execute([$uid]);
            if ((int) $stC->fetchColumn() < $cReq) {
                $pdo->rollBack();
                reply(402, ['error' => 'insufficient_credits']);
            }
            $pdo->prepare('UPDATE joueurs SET credits = credits - ? WHERE id = ?')->execute([$cReq, $uid]);
            $pdo->prepare('UPDATE joueurs SET credits = credits + ? WHERE id = ?')->execute([$cReq, $propId]);
        }
        if ($cOff > 0) {
            $pdo->prepare('UPDATE joueurs SET credits = credits + ? WHERE id = ?')->execute([$cOff, $uid]);
        }
        $stI = $pdo->prepare('SELECT cote, jeu_id, quantite FROM market_trade_items WHERE trade_id = ?');
        $stI->execute([$id]);
        foreach ($stI->fetchAll() as $it) {
            $jid = (int) $it['jeu_id'];
            $q = (int) $it['quantite'];
            if ($it['cote'] === 'request') {
                takeCard($pdo, $uid, $jid, $q);
                giveCard($pdo, $propId, $jid, $q);
            } else {
                giveCard($pdo, $uid, $jid, $q);
            }
        }
        $pdo->prepare("UPDATE market_trades SET statut = 'accepted' WHERE id = ?")->execute([$id]);
        $pdo->prepare("INSERT INTO market_history (type, vendeur_id, acheteur_id, jeu_id, quantite, prix, taxe) VALUES ('trade', ?, ?, NULL, 1, ?, 0)")
            ->execute([$propId, $uid, $cReq]);
        $pdo->commit();
        reply(200, ['ok' => true]);
    }
} catch (Throwable $e) {
    if ($pdo instanceof PDO && $pdo->inTransaction()) {
        $pdo->rollBack();
    }
    error_log('GameVault market: ' . $e->getMessage());
    reply(500, ['error' => 'server_error']);
}
