<?php
declare(strict_types=1);

if (realpath($_SERVER['SCRIPT_FILENAME'] ?? '') === __FILE__) {
    http_response_code(404);
    exit;
}

/**
 * Nombre de jeux tirables par rareté (colonne `rang`, contiguë de 1 à n).
 * Utilise l'index (rarete, rang) : pas de parcours des 210 000 lignes.
 */
function rarityCounts(PDO $pdo): array
{
    $out = [];
    foreach ($pdo->query('SELECT rarete, MAX(rang) AS n FROM jeux WHERE rang IS NOT NULL GROUP BY rarete')->fetchAll() as $row) {
        $out[$row['rarete']] = (int) $row['n'];
    }
    return $out;
}

/** Retourne l'id du jeu de rang $rank dans la rareté $rarity (recherche directe par index). */
function gameAtRank(PDO $pdo, string $rarity, int $rank): ?int
{
    static $st = null;
    if ($st === null) {
        $st = $pdo->prepare('SELECT id FROM jeux WHERE rarete = ? AND rang = ? LIMIT 1');
    }
    $st->execute([$rarity, $rank]);
    $id = $st->fetchColumn();
    return $id === false ? null : (int) $id;
}

/** Tirage uniforme sur tout le catalogue (pack de départ). */
function randomGameAny(PDO $pdo, array $counts): ?int
{
    $total = array_sum($counts);
    if ($total < 1) {
        return null;
    }
    for ($try = 0; $try < 5; $try++) {
        $roll = random_int(1, $total);
        foreach ($counts as $rarity => $n) {
            if ($roll <= $n) {
                $id = gameAtRank($pdo, (string) $rarity, $roll);
                if ($id !== null) {
                    return $id;
                }
                break;
            }
            $roll -= $n;
        }
    }
    return null;
}
