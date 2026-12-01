# Optimisations (déc. 2026)

- build-dist.sh : copie tous les PHP (bootstrap, constants, market, tirage), .htaccess, cache-busting automatique `?v=<commit>`
- Tirages (boosters + pack de départ) : accès direct par `rang` indexé au lieu de OFFSET sur 130 000 lignes
- Catalogue : tri par rareté via colonne indexée `rarete_ord`, pages limitées à 10 000
- Session libérée après lecture (index.php), limitation des tentatives de connexion (429)
- Admin : changement de rareté / suppression maintiennent les rangs
- .htaccess : fichiers internes protégés, compression et cache longue durée des assets
- HTML : favicon, noscript. CSS : responsive mobile sur toutes les pages, prefers-reduced-motion global
- SQL : migration_perf2.sql, repartir_rangs.sql ; import_rawg.py recalcule les rangs
