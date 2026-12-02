<?php
declare(strict_types=1);

if (realpath($_SERVER['SCRIPT_FILENAME'] ?? '') === __FILE__) {
    http_response_code(404);
    exit;
}

function medianOf(array $values): ?int
{
    if (!$values) {
        return null;
    }
    sort($values);
    $n = count($values);
    $m = intdiv($n, 2);
    if ($n % 2 === 1) {
        return (int) round($values[$m]);
    }
    return (int) round(($values[$m - 1] + $values[$m]) / 2);
}

/** Cote et volumes de ventes d'un jeu (ventes + enchères, prix unitaire). */
function marketStats(PDO $pdo, int $jeuId): array
{
    $out = [
        'median_24h' => null,
        'median_7d' => null,
        'median_30d' => null,
        'median_all' => null,
        'last_price' => null,
        'vol_24h' => 0,
        'vol_24h_credits' => 0,
        'vol_30d' => 0,
        'vol_total' => 0,
        'vol_total_credits' => 0,
        'listed' => 0,
        'listed_qty' => 0,
        'listed_min' => null,
        'auctions' => 0,
        'series' => [],
    ];
    try {
        $st = $pdo->prepare(
            "SELECT COALESCE(SUM(quantite), 0) AS q_all, COALESCE(SUM(prix), 0) AS c_all,
                    COALESCE(SUM(CASE WHEN cree_le > (NOW() - INTERVAL 24 HOUR) THEN quantite END), 0) AS q24,
                    COALESCE(SUM(CASE WHEN cree_le > (NOW() - INTERVAL 24 HOUR) THEN prix END), 0) AS c24,
                    COALESCE(SUM(CASE WHEN cree_le > (NOW() - INTERVAL 30 DAY) THEN quantite END), 0) AS q30
             FROM market_history WHERE jeu_id = ? AND type IN ('sale', 'auction')"
        );
        $st->execute([$jeuId]);
        $a = $st->fetch();
        $out['vol_total'] = (int) $a['q_all'];
        $out['vol_total_credits'] = (int) $a['c_all'];
        $out['vol_24h'] = (int) $a['q24'];
        $out['vol_24h_credits'] = (int) $a['c24'];
        $out['vol_30d'] = (int) $a['q30'];

        $st = $pdo->prepare(
            "SELECT quantite, prix, TIMESTAMPDIFF(HOUR, cree_le, NOW()) AS age_h, DATE(cree_le) AS d
             FROM market_history WHERE jeu_id = ? AND type IN ('sale', 'auction')
             ORDER BY id DESC LIMIT 3000"
        );
        $st->execute([$jeuId]);
        $all = [];
        $h24 = [];
        $d7 = [];
        $d30 = [];
        $byDay = [];
        foreach ($st->fetchAll() as $i => $r) {
            $qty = (int) $r['quantite'];
            if ($qty < 1) {
                continue;
            }
            $unit = (int) $r['prix'] / $qty;
            $age = (int) $r['age_h'];
            if ($out['last_price'] === null) {
                $out['last_price'] = (int) round($unit);
            }
            $all[] = $unit;
            if ($age < 24) {
                $h24[] = $unit;
            }
            if ($age < 168) {
                $d7[] = $unit;
            }
            if ($age < 720) {
                $d30[] = $unit;
                $day = (string) $r['d'];
                $byDay[$day]['p'][] = $unit;
                $byDay[$day]['q'] = ($byDay[$day]['q'] ?? 0) + $qty;
            }
        }
        $out['median_all'] = medianOf($all);
        $out['median_24h'] = medianOf($h24);
        $out['median_7d'] = medianOf($d7);
        $out['median_30d'] = medianOf($d30);
        ksort($byDay);
        foreach ($byDay as $day => $row) {
            $out['series'][] = ['d' => $day, 'median' => medianOf($row['p']), 'qty' => (int) $row['q']];
        }

        $st = $pdo->prepare("SELECT COUNT(*) AS n, COALESCE(SUM(quantite), 0) AS q, MIN(prix_unitaire) AS m FROM market_listings WHERE jeu_id = ? AND statut = 'active'");
        $st->execute([$jeuId]);
        $l = $st->fetch();
        $out['listed'] = (int) $l['n'];
        $out['listed_qty'] = (int) $l['q'];
        $out['listed_min'] = $l['m'] !== null ? (int) $l['m'] : null;

        $st = $pdo->prepare("SELECT COUNT(*) FROM market_auctions WHERE jeu_id = ? AND statut = 'active'");
        $st->execute([$jeuId]);
        $out['auctions'] = (int) $st->fetchColumn();
    } catch (Throwable $e) {
        error_log('GameVault stats: ' . $e->getMessage());
    }
    return $out;
}
