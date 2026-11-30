<?php
declare(strict_types=1);

if (realpath($_SERVER['SCRIPT_FILENAME'] ?? '') === __FILE__) {
    http_response_code(404);
    exit;
}

const RARITIES = ['commun', 'peu_commun', 'rare', 'epique', 'legendaire', 'mythique', 'ethere'];

const ACHIEVEMENTS = [
    ['code' => 'first_card', 'titre' => 'Premier pas', 'description' => 'Posséder au moins 1 jeu dans ta collection.', 'categorie' => 'Collection', 'metric' => 'uniques', 'cible' => 1, 'recompense' => 10],
    ['code' => 'col_10', 'titre' => 'Débutant', 'description' => 'Posséder 10 jeux différents.', 'categorie' => 'Collection', 'metric' => 'uniques', 'cible' => 10, 'recompense' => 15],
    ['code' => 'col_50', 'titre' => 'Amateur', 'description' => 'Posséder 50 jeux différents.', 'categorie' => 'Collection', 'metric' => 'uniques', 'cible' => 50, 'recompense' => 25],
    ['code' => 'col_100', 'titre' => 'Collectionneur', 'description' => 'Posséder 100 jeux différents.', 'categorie' => 'Collection', 'metric' => 'uniques', 'cible' => 100, 'recompense' => 40],
    ['code' => 'col_500', 'titre' => 'Archiviste', 'description' => 'Posséder 500 jeux différents.', 'categorie' => 'Collection', 'metric' => 'uniques', 'cible' => 500, 'recompense' => 60],
    ['code' => 'col_1000', 'titre' => 'Conservateur', 'description' => 'Posséder 1 000 jeux différents.', 'categorie' => 'Collection', 'metric' => 'uniques', 'cible' => 1000, 'recompense' => 100],
    ['code' => 'col_2500', 'titre' => 'Bibliothécaire', 'description' => 'Posséder 2 500 jeux différents.', 'categorie' => 'Collection', 'metric' => 'uniques', 'cible' => 2500, 'recompense' => 175],
    ['code' => 'col_5000', 'titre' => 'Grand archiviste', 'description' => 'Posséder 5 000 jeux différents.', 'categorie' => 'Collection', 'metric' => 'uniques', 'cible' => 5000, 'recompense' => 275],
    ['code' => 'col_10000', 'titre' => 'Maître du coffre', 'description' => 'Posséder 10 000 jeux différents.', 'categorie' => 'Collection', 'metric' => 'uniques', 'cible' => 10000, 'recompense' => 500],
    ['code' => 'col_25000', 'titre' => 'Encyclopédie vivante', 'description' => 'Posséder 25 000 jeux différents.', 'categorie' => 'Collection', 'metric' => 'uniques', 'cible' => 25000, 'recompense' => 1000],
    ['code' => 'col_50000', 'titre' => 'Gardien des 50 000', 'description' => 'Posséder 50 000 jeux différents.', 'categorie' => 'Collection', 'metric' => 'uniques', 'cible' => 50000, 'recompense' => 1700],
    ['code' => 'col_100000', 'titre' => 'Seigneur du catalogue', 'description' => 'Posséder 100 000 jeux différents.', 'categorie' => 'Collection', 'metric' => 'uniques', 'cible' => 100000, 'recompense' => 3500],
    ['code' => 'col_200000', 'titre' => 'Panthéon absolu', 'description' => 'Posséder 200 000 jeux différents.', 'categorie' => 'Collection', 'metric' => 'uniques', 'cible' => 200000, 'recompense' => 7000],

    ['code' => 'cards_100', 'titre' => 'Chasseur de packs', 'description' => 'Accumuler 100 cartes au total.', 'categorie' => 'Volume', 'metric' => 'total', 'cible' => 100, 'recompense' => 15],
    ['code' => 'cards_500', 'titre' => 'Pile sans fin', 'description' => 'Accumuler 500 cartes au total.', 'categorie' => 'Volume', 'metric' => 'total', 'cible' => 500, 'recompense' => 35],
    ['code' => 'cards_2500', 'titre' => 'Montagne de cartes', 'description' => 'Accumuler 2 500 cartes au total.', 'categorie' => 'Volume', 'metric' => 'total', 'cible' => 2500, 'recompense' => 100],
    ['code' => 'cards_10000', 'titre' => 'Coffre débordant', 'description' => 'Accumuler 10 000 cartes au total.', 'categorie' => 'Volume', 'metric' => 'total', 'cible' => 10000, 'recompense' => 275],
    ['code' => 'cards_50000', 'titre' => 'Avalanche', 'description' => 'Accumuler 50 000 cartes au total.', 'categorie' => 'Volume', 'metric' => 'total', 'cible' => 50000, 'recompense' => 800],
    ['code' => 'cards_250000', 'titre' => 'Infini', 'description' => 'Accumuler 250 000 cartes au total.', 'categorie' => 'Volume', 'metric' => 'total', 'cible' => 250000, 'recompense' => 2700],

    ['code' => 'dupe_3', 'titre' => 'Jamais deux sans trois', 'description' => 'Posséder un même jeu en 3 exemplaires.', 'categorie' => 'Volume', 'metric' => 'max_dupe', 'cible' => 3, 'recompense' => 10],
    ['code' => 'dupe_5', 'titre' => 'Fan absolu', 'description' => 'Posséder un même jeu en 5 exemplaires.', 'categorie' => 'Volume', 'metric' => 'max_dupe', 'cible' => 5, 'recompense' => 20],
    ['code' => 'dupe_10', 'titre' => 'Obsession', 'description' => 'Posséder un même jeu en 10 exemplaires.', 'categorie' => 'Volume', 'metric' => 'max_dupe', 'cible' => 10, 'recompense' => 50],
    ['code' => 'dupe_25', 'titre' => 'Dévotion totale', 'description' => 'Posséder un même jeu en 25 exemplaires.', 'categorie' => 'Volume', 'metric' => 'max_dupe', 'cible' => 25, 'recompense' => 175],
    ['code' => 'dupe_50', 'titre' => 'Légion', 'description' => 'Posséder un même jeu en 50 exemplaires.', 'categorie' => 'Volume', 'metric' => 'max_dupe', 'cible' => 50, 'recompense' => 400],

    ['code' => 'rar_rare', 'titre' => 'Touche bleue', 'description' => 'Obtenir au moins 1 carte Rare.', 'categorie' => 'Raretés', 'metric' => 'r_rare', 'cible' => 1, 'recompense' => 10],
    ['code' => 'rar_rare_25', 'titre' => 'Chasseur de saphirs', 'description' => 'Posséder 25 jeux Rares différents.', 'categorie' => 'Raretés', 'metric' => 'r_rare', 'cible' => 25, 'recompense' => 40],
    ['code' => 'rar_rare_250', 'titre' => 'Trésor azur', 'description' => 'Posséder 250 jeux Rares différents.', 'categorie' => 'Raretés', 'metric' => 'r_rare', 'cible' => 250, 'recompense' => 200],
    ['code' => 'rar_rare_1000', 'titre' => 'Voûte de cobalt', 'description' => 'Posséder 1 000 jeux Rares différents.', 'categorie' => 'Raretés', 'metric' => 'r_rare', 'cible' => 1000, 'recompense' => 650],
    ['code' => 'rar_rare_5000', 'titre' => 'Océan de saphirs', 'description' => 'Posséder 5 000 jeux Rares différents.', 'categorie' => 'Raretés', 'metric' => 'r_rare', 'cible' => 5000, 'recompense' => 2300],

    ['code' => 'rar_epique', 'titre' => 'Éclat violet', 'description' => 'Obtenir au moins 1 carte Épique.', 'categorie' => 'Raretés', 'metric' => 'r_epique', 'cible' => 1, 'recompense' => 20],
    ['code' => 'rar_epique_10', 'titre' => 'Aventurier épique', 'description' => 'Posséder 10 jeux Épiques différents.', 'categorie' => 'Raretés', 'metric' => 'r_epique', 'cible' => 10, 'recompense' => 80],
    ['code' => 'rar_epique_100', 'titre' => 'Héros d’améthyste', 'description' => 'Posséder 100 jeux Épiques différents.', 'categorie' => 'Raretés', 'metric' => 'r_epique', 'cible' => 100, 'recompense' => 400],
    ['code' => 'rar_epique_500', 'titre' => 'Seigneur d’améthyste', 'description' => 'Posséder 500 jeux Épiques différents.', 'categorie' => 'Raretés', 'metric' => 'r_epique', 'cible' => 500, 'recompense' => 1300],
    ['code' => 'rar_epique_1500', 'titre' => 'Empereur épique', 'description' => 'Posséder 1 500 jeux Épiques différents.', 'categorie' => 'Raretés', 'metric' => 'r_epique', 'cible' => 1500, 'recompense' => 3300],

    ['code' => 'rar_legendaire', 'titre' => 'Légende vivante', 'description' => 'Obtenir au moins 1 carte Légendaire.', 'categorie' => 'Raretés', 'metric' => 'r_legendaire', 'cible' => 1, 'recompense' => 40],
    ['code' => 'rar_legendaire_5', 'titre' => 'Panthéon doré', 'description' => 'Posséder 5 jeux Légendaires différents.', 'categorie' => 'Raretés', 'metric' => 'r_legendaire', 'cible' => 5, 'recompense' => 175],
    ['code' => 'rar_legendaire_25', 'titre' => 'Couronne solaire', 'description' => 'Posséder 25 jeux Légendaires différents.', 'categorie' => 'Raretés', 'metric' => 'r_legendaire', 'cible' => 25, 'recompense' => 650],
    ['code' => 'rar_legendaire_75', 'titre' => 'Dynastie d’or', 'description' => 'Posséder 75 jeux Légendaires différents.', 'categorie' => 'Raretés', 'metric' => 'r_legendaire', 'cible' => 75, 'recompense' => 1700],
    ['code' => 'rar_legendaire_200', 'titre' => 'Souverain légendaire', 'description' => 'Posséder 200 jeux Légendaires différents.', 'categorie' => 'Raretés', 'metric' => 'r_legendaire', 'cible' => 200, 'recompense' => 4000],

    ['code' => 'rar_mythique', 'titre' => 'Mythe', 'description' => 'Obtenir au moins 1 carte Mythique.', 'categorie' => 'Raretés', 'metric' => 'r_mythique', 'cible' => 1, 'recompense' => 150],
    ['code' => 'rar_mythique_5', 'titre' => 'Forgeron de mythes', 'description' => 'Posséder 5 jeux Mythiques différents.', 'categorie' => 'Raretés', 'metric' => 'r_mythique', 'cible' => 5, 'recompense' => 650],
    ['code' => 'rar_mythique_15', 'titre' => 'Chroniqueur mythique', 'description' => 'Posséder 15 jeux Mythiques différents.', 'categorie' => 'Raretés', 'metric' => 'r_mythique', 'cible' => 15, 'recompense' => 2000],
    ['code' => 'rar_mythique_35', 'titre' => 'Incarnation du mythe', 'description' => 'Posséder 35 jeux Mythiques différents.', 'categorie' => 'Raretés', 'metric' => 'r_mythique', 'cible' => 35, 'recompense' => 5000],

    ['code' => 'rar_ethere', 'titre' => 'Touché par l’Éther', 'description' => 'Obtenir au moins 1 carte Éthérée.', 'categorie' => 'Raretés', 'metric' => 'r_ethere', 'cible' => 1, 'recompense' => 650],
    ['code' => 'rar_ethere_3', 'titre' => 'Au-delà du voile', 'description' => 'Posséder 3 jeux Éthérés différents.', 'categorie' => 'Raretés', 'metric' => 'r_ethere', 'cible' => 3, 'recompense' => 3300],
    ['code' => 'rar_ethere_8', 'titre' => 'Maître de l’Éther', 'description' => 'Posséder 8 jeux Éthérés différents.', 'categorie' => 'Raretés', 'metric' => 'r_ethere', 'cible' => 8, 'recompense' => 10000],

    ['code' => 'genres_10', 'titre' => 'Touche-à-tout', 'description' => 'Posséder des jeux dans 10 genres différents.', 'categorie' => 'Diversité', 'metric' => 'genres', 'cible' => 10, 'recompense' => 20],
    ['code' => 'genres_15', 'titre' => 'Éclectique', 'description' => 'Posséder des jeux dans 15 genres différents.', 'categorie' => 'Diversité', 'metric' => 'genres', 'cible' => 15, 'recompense' => 75],
];
