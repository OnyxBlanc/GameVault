-- Recalcule les rangs de tirage (1..n dans chaque rareté).
-- À relancer après : un import du catalogue, ou repartir_raretes.sql.
-- (Le panel admin maintient déjà les rangs quand tu changes la rareté ou supprimes un jeu.)

UPDATE jeux j
JOIN (
  SELECT id, ROW_NUMBER() OVER (PARTITION BY rarete ORDER BY id) AS rn
  FROM jeux
) x ON x.id = j.id
SET j.rang = x.rn;

-- Contrôle : nombre de jeux et rang max par rareté (doivent être égaux)
SELECT rarete, COUNT(*) AS nb_jeux, MAX(rang) AS rang_max
FROM jeux
GROUP BY rarete
ORDER BY FIELD(rarete, 'ethere', 'mythique', 'legendaire', 'epique', 'rare', 'peu_commun', 'commun');
