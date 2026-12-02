<?php
declare(strict_types=1);

function giveCard(PDO $pdo, int $uid, int $jeuId, int $qty): void
{
    $pdo->prepare('INSERT INTO collections (joueur_id, jeu_id, quantite) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE quantite = quantite + VALUES(quantite)')
        ->execute([$uid, $jeuId, $qty]);
}

function marketFee(PDO $pdo): int
{
    $st = $pdo->prepare('SELECT valeur FROM site_settings WHERE cle = ?');
    $st->execute(['market_fee_pct']);
    $v = $st->fetchColumn();
    return $v === false ? 5 : max(0, min(50, (int) $v));
}

function gameTitle(PDO $pdo, int $id): string
{
    $st = $pdo->prepare('SELECT titre FROM jeux WHERE id = ?');
    $st->execute([$id]);
    $t = $st->fetchColumn();
    return $t === false ? 'une carte' : (string) $t;
}

function pseudoOf(PDO $pdo, int $id): string
{
    $st = $pdo->prepare('SELECT pseudo FROM joueurs WHERE id = ?');
    $st->execute([$id]);
    $p = $st->fetchColumn();
    return $p === false ? 'Un joueur' : (string) $p;
}

function notify(PDO $pdo, int $uid, string $type, string $titre, string $message): void
{
    try {
        $pdo->prepare('INSERT INTO notifications (joueur_id, type, titre, message) VALUES (?, ?, ?, ?)')
            ->execute([$uid, $type, mb_substr($titre, 0, 120), mb_substr($message, 0, 300)]);
    } catch (Throwable $e) {
        error_log('GameVault notify: ' . $e->getMessage());
    }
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
        notify($pdo, (int) $row['vendeur_id'], 'listing_expired', 'Annonce expirée', gameTitle($pdo, (int) $row['jeu_id']) . ' ×' . (int) $row['quantite'] . ' est revenu dans ta collection.');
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
        $titre = gameTitle($pdo, $jeuId);
        $winnerId = $a['meilleur_encherisseur_id'] !== null ? (int) $a['meilleur_encherisseur_id'] : null;
        if ($winnerId === null) {
            giveCard($pdo, $vendeurId, $jeuId, 1);
            notify($pdo, $vendeurId, 'auction_returned', 'Enchère terminée', 'Aucune enchère sur ' . $titre . ' : la carte est revenue dans ta collection.');
        } else {
            $prix = (int) $a['prix_actuel'];
            $taxe = (int) floor($prix * $feePct / 100);
            $net = $prix - $taxe;
            giveCard($pdo, $winnerId, $jeuId, 1);
            $pdo->prepare('UPDATE joueurs SET credits = credits + ? WHERE id = ?')->execute([$net, $vendeurId]);
            $pdo->prepare("INSERT INTO market_history (type, vendeur_id, acheteur_id, jeu_id, quantite, prix, taxe) VALUES ('auction', ?, ?, ?, 1, ?, ?)")
                ->execute([$vendeurId, $winnerId, $jeuId, $prix, $taxe]);
            notify($pdo, $winnerId, 'auction_won', 'Enchère remportée', 'Tu as remporté ' . $titre . ' pour ' . $prix . ' cr.');
            notify($pdo, $vendeurId, 'auction_sold', 'Enchère vendue', $titre . ' vendu ' . $prix . ' cr. : tu reçois ' . $net . ' cr.');
        }
        $pdo->prepare("UPDATE market_auctions SET statut = 'settled' WHERE id = ?")->execute([(int) $aid]);
        $pdo->commit();
    }
}
