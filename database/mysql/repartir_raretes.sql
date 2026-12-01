-- Répartition des raretés sur les ~210 000 jeux du catalogue
-- Garantit assez de jeux par rareté pour que tous les succès restent atteignables
-- (ex: ~15 Éthérés pour le succès 8 Éthérés, ~160 Mythiques pour 35 Mythiques, etc.)

UPDATE jeux
SET rarete = CASE
  WHEN @r := RAND() < 0.00008 THEN 'ethere'
  WHEN @r < 0.00083 THEN 'mythique'
  WHEN @r < 0.00533 THEN 'legendaire'
  WHEN @r < 0.02033 THEN 'epique'
  WHEN @r < 0.12033 THEN 'rare'
  WHEN @r < 0.37033 THEN 'peu_commun'
  ELSE 'commun'
END;

-- Vérification de la répartition obtenue :
SELECT rarete, COUNT(*) AS nb_jeux
FROM jeux
GROUP BY rarete
ORDER BY FIELD(rarete, 'ethere', 'mythique', 'legendaire', 'epique', 'rare', 'peu_commun', 'commun');

-- IMPORTANT : après ce script, relancer repartir_rangs.sql (les rangs de tirage dépendent des raretés).
