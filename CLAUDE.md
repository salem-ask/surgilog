# SURGILOG – notes pour reprendre le travail

Carnet de formation chirurgicale : application web installable (PWA), en français, pensée pour le téléphone Android. Elle remplace le classeur Google Sheets « SURGILOG – Carnet de formation chirurgicale ». Les données restent sur l'appareil (IndexedDB). Plus tard : comptes et synchronisation (prévus dans la conception, pas construits).

Le cahier des charges complet est dans `docs/DEMARRAGE.md` : le lire avant toute modification importante. Le format du classeur fait foi dans `outils/sheet/` (`build.py` surtout).

## Règles à respecter

- **L'utilisateur n'est pas développeur.** Lui répondre en français, le tutoyer, expliquer simplement, sans jargon.
- **Confidentialité, non négociable :**
  - aucun champ pour le nom du patient ou son numéro de dossier ; rappel « Pas de nom ni de numéro de patient » à côté des textes libres ;
  - aucune requête vers internet : pas de police, de script ou de mesure d'audience externes ; politique de sécurité (CSP) stricte dans `index.html` ;
  - **dépôt public** : jamais de vraies données, de nom, d'e-mail, de mot de passe ni de clé. Seulement des données fictives marquées TEST.
- **Sans framework, sans dépendance npm, sans étape de build** : les fichiers sont servis tels quels. `package.json` ne sert qu'à lancer les tests.
- **Code et commentaires en français.** Tout texte affiché passe par `textContent` (jamais `innerHTML` avec des données).
- **Chemins relatifs partout** (manifest, service worker, fetch) : l'app est servie sous `https://salem-ask.github.io/surgilog/`.
- **Jamais de perte de données :**
  - base versionnée : `js/donnees/migrations.js`. Ne jamais modifier une migration publiée, en ajouter une nouvelle à la fin ;
  - suppression douce (`supprimeLe`), numéros lisibles (INT-000001…) jamais réutilisés (compteurs dans la table `meta`, qui ne reculent jamais).
- **Mise en ligne** : travailler sur une branche, montrer des captures d'écran. Ne fusionner dans `main` (= mettre en ligne sur GitHub Pages) qu'après le « go » explicite de l'utilisateur.
- Chaque nouvelle version publiée : augmenter `VERSION` dans `sw.js` **et** dans `js/version.js` (un test vérifie qu'elles sont identiques).

## Structure

```
index.html, sw.js, manifest.webmanifest    racine = site GitHub Pages
css/                                       styles (écran et impression)
js/
  donnees/   modele.js (constantes, numéros, listes), listes-defaut.js (onglet 09 Paramètres),
             enregistrements.js (jeu de données, compteurs), operations.js (vérifier/préparer une saisie),
             listes.js (ajouter, renommer, retirer, réordonner), sauvegarde.js (fichier JSON complet),
             fusion.js (import « Fusionner » / « Remplacer tout »),
             db.js + migrations.js (IndexedDB), depot.js (état en mémoire + écritures)
  calculs/   dates.js, texte.js, calculs.js (règles du classeur : contrôles, inventaire, périodes, bilans),
             rapport.js (choix de la période, contenu du rapport PDF)
  outils/    uuid.js
  xlsx/      zip.js (lire/écrire un .xlsx), xml.js (petit lecteur XML), classeur.js (onglets, cellules),
             format.js (colonnes des onglets, comme build.py), import.js (classeur → jeu de données)
             export.js (jeu de données → copie remplie du modèle)
  ui/        dom.js (h() : construction du DOM sans innerHTML), composants.js
             (dialogues, formulaires, recherche avec suggestions, boutons de niveau, toasts),
             fichiers.js (télécharger, choisir un fichier)
  ecrans/    un fichier par écran : accueil, operation (nouvelle / modifier), journal,
             corriger (points à corriger), reglages, listes, sauvegarde, classeur (import/export),
             rapport (rapport PDF) ;
             commun.js = aides partagées
  app.js     routeur (#/...), démarrage, protection du stockage
outils/sheet/   générateur et modèles du classeur (surgilog-modele.xlsx sert à l'export)
tests/unit/     node --test (calculs, saisie, import/export, sauvegarde)
tests/e2e/      Playwright, lancé lui aussi avec node --test       [à venir]
```

Modules : ES modules (`"type": "module"`). Tout ce qui est dans `js/calculs/`, `js/donnees/` (sauf `db.js` et `depot.js`) et `js/xlsx/` doit rester sans dépendance au navigateur, pour être testé dans Node.

### Modèle de données

Un « jeu de données » (`enregistrements.js`) a la même forme dans la base, les sauvegardes et l'import :
`operations, interventions, gestes, listes, fiches, notes, evaluations, stages` (tableaux) + `reglages` + `compteurs`.

- Chaque enregistrement : `id` (UUID), `creeLe`, `modifieLe`, `supprimeLe` (null ou date).
- Opération : date, établissement, service, encadreur, urgence, type, anesthésie, durée (une fois par opération).
- Intervention : `numero` (INT), `operationId`, `ordre` (0 = 1re ligne de l'opération), nom, niveau, diagnostic, difficultés, résultat. La spécialité n'est pas stockée : elle est déduite de la liste.
- Geste : `numero` (GES), `interventionId` (null si orphelin), `lienTexte` (étiquette d'origine du classeur pour un geste orphelin), geste, niveau, répétitions (vide = 1), maîtrise, encadreur, commentaires.
- Les valeurs (établissement, niveau…) sont stockées en texte, comme dans le classeur.
- Les niveaux de participation et de compétence sont fixes (`modele.js`) : les formules du classeur dépendent de leur ordre.

### Écrans

- Navigation par l'adresse (`#/journal`, `#/operation/<id>`…), routes dans `js/app.js`.
- Un écran exporte `afficher(conteneur, { params, requete })` et peut renvoyer `{ quitter, detruire, nonEnregistre }` (`quitter` peut demander confirmation avant de partir).
- L'événement `surgilog:rafraichir` redessine l'écran courant ; `depot.surChangement` prévient après chaque écriture.
- Pas d'attribut `style` (bloqué par la CSP) : tout passe par des classes dans `css/app.css`.
- Table `meta` : `reglages`, `compteurs`, `appareil`, `saisie` (dernier lieu choisi), `brouillon` (saisie en cours d'une nouvelle opération), `sauvegarde` (date de la dernière sauvegarde, pour le rappel de l'accueil).
- Renommer un élément de liste met à jour les enregistrements qui l'utilisent (`js/donnees/listes.js`).

### Sauvegarde JSON

- Fichier `surgilog-sauvegarde-AAAA-MM-JJ.json` : `{ format: 'surgilog-sauvegarde', versionFormat, versionApp, versionBase, creeLe, avertissement, donnees }`, `donnees` = jeu de données complet, supprimés compris.
- `lireSauvegarde` vérifie tout avant de restaurer : une seule erreur et rien n'est écrit. Seuls les champs prévus (`CHAMPS`) sont repris. Un fichier venant d'une version plus récente (format ou base) est refusé.
- Restaurer = `remplacerTout` (une transaction). Les compteurs ne reculent jamais (`compteursMax`). Avant de remplacer un carnet non vide, l'app propose de télécharger les données actuelles.
- Si la forme du fichier change : augmenter `VERSION_FORMAT` et savoir relire les anciennes versions.

### Import du classeur (`#/reglages/classeur`)

- Onglets retrouvés par leur nom (exact, puis sans accents, puis par le préfixe « 01 »…) ; en-têtes vérifiés colonne par colonne (`format.js`). Accepte le modèle (textes en ligne) et l'export Google Sheets (sharedStrings, dates en nombres de jours, formules `__xludf.DUMMYFUNCTION` avec valeur en cache).
- Erreurs bloquantes (rien n'est écrit) : pas un zip, pas d'onglet Registre, en-tête différent, même numéro deux fois. Le reste = avertissements (« À vérifier »), la ligne est quand même importée.
- Regroupement : une ligne dont la colonne O (« Même opération que ») pointe vers une autre rejoint son opération ; les champs d'opération viennent de la 1re ligne. Lien illisible ou introuvable = opération à part ; boucle coupée au plus petit numéro. Étiquette de lien = `INT-000006 · 08/12/2026 · nom` (les 10 premiers caractères suffisent).
- Geste sans intervention trouvée : gardé avec `lienTexte`, à rattacher dans « Points à corriger ».
- Fusionner (`fusion.js`) : même numéro = la version du classeur remplace celle de l'app (l'`id` est gardé) ; nouveaux numéros ajoutés ; rien n'est supprimé (une opération vidée par la fusion est supprimée en douceur). Listes : valeurs manquantes ajoutées. Remplacer tout = le carnet devient le classeur (le nom de l'interne est gardé).
- Avant d'écrire dans un carnet non vide, `confirmerRemplacement` (écran sauvegarde) propose de télécharger une copie.

### Export du classeur

- Copie de `outils/sheet/surgilog-modele.xlsx` (chargé par `fetch`, chemin relatif) : seules les cases de saisie changent. Les fichiers de l'archive non modifiés sont recopiés octet pour octet ; dans un onglet modifié, seules les cellules des colonnes de saisie sont réécrites, en gardant leur style (dates en jj/mm/aaaa), le reste du XML est recopié tel quel. Textes en `inlineStr`.
- Ligne = numéro + 1. Une ligne par intervention : date et champs d'opération répétés, durée seulement sur la 1re ligne (ordre 0), les suivantes ont en colonne O l'étiquette de la 1re (`etiquetteIntervention`, même forme que la colonne X de 09 Paramètres). Supprimés non exportés (ligne vide).
- 09 Paramètres : les 12 listes modifiables (et F, G, J) réécrites sur toute leur hauteur ; niveaux fixes (M, P) et mois (R) laissés tels quels ; date de début en U2.
- Refus avant tout (`verifierExport`) : numéro au-delà de la capacité, liste trop longue, texte de plus de 32 767 caractères.
- Tests (`tests/unit/export.test.js`) : aller-retour sur les trois fichiers, fichiers non modifiés identiques, rien d'autre que les cases de saisie ne change.

### Rapport PDF (`#/rapport`)

- Pas de bibliothèque PDF : l'écran affiche le rapport en HTML, le bouton appelle `window.print()` et la personne choisit « Enregistrer au format PDF ». `document.title` (« SURGILOG – Bilan … ») sert de nom de fichier proposé.
- Période : toute la formation, année civile, mois, trimestre, année de formation ou dates libres. Le choix est gardé dans l'adresse (`#/rapport?periode=mois&annee=2026&mois=12`) : `lireChoix` / `parametresChoix` (`js/calculs/rapport.js`). Dates incohérentes = message et bouton désactivé.
- Contenu (`contenuRapport`) : en-tête (interne, période, date d'édition), synthèse, niveaux, mois par mois (année par année au-delà de 24 mois ; au-delà de 12 mois, le tableau ne garde que les mois actifs), spécialité, établissement, service, inventaire avec objectifs (les interventions à objectif non commencées y figurent), cadre « Visa de l'encadreur ». **Aucune donnée patient ni texte libre** (diagnostic, difficultés, commentaires) : un test le vérifie.
- Graphiques en SVG construits avec `s()` (pas de bibliothèque, pas d'attribut `style`).
- Impression (`css/app.css`) : `@page` A4 portrait ; tout ce qui a la classe `non-imprime`, l'en-tête et la barre du bas sont cachés ; `break-inside: avoid` sur `.rapport-tete` (titre + graphique), `.insecable` (synthèse, tableaux de 14 lignes au plus : `LIGNES_INSECABLES`), le visa et les lignes ; l'en-tête des tableaux se répète sur chaque page.
- Sur téléphone, l'inventaire cache la colonne Spécialité et la petite barre (le PDF les garde).
- Tests : `tests/unit/rapport.test.js` (calculs) ; rendu vérifié avec Playwright `page.pdf()` (3 pages A4 avec les données TEST).

## Commandes

```
npm test                 tests unitaires (node --test)
npm run test:ecrans      tests d'écran Playwright (Pixel 7 + ordinateur, sans connexion)   [à venir]
npm run serveur          sert l'app sur http://localhost:8080
```

Playwright est préinstallé dans l'environnement cloud (`require('playwright')`) : ne pas le réinstaller. Aucun test ne doit appeler internet.
Pour des dates jj/mm/aaaa dans Chromium sans écran : `chromium.launch({ args: ['--lang=fr-FR'], env: { ...process.env, LANG: 'fr_FR.UTF-8', LANGUAGE: 'fr' } })` (la `locale` du contexte ne suffit pas).

## État d'avancement (V1)

Plan validé par l'utilisateur le 19/12/2026, avec trois choix :
1. fiches, notes, compétences et stages : importés, gardés et réexportés dès la V1, sans écran avant la V2 ;
2. lecture des .xlsx avec un petit lecteur XML maison (pas DOMParser, absent de Node), compression avec `CompressionStream` ; aucune bibliothèque ;
3. import « Fusionner » : pour un numéro déjà présent, la version du classeur remplace celle de l'app ; rien n'est supprimé.

- [x] Étape 1 : socle (modèle, listes par défaut, calculs, base et migrations, dépôt, tests)
- [x] Étape 2 : Nouvelle opération + Accueil
- [x] Étape 3 : Journal + Réglages et listes (+ écran « Points à corriger »)
- [x] Étape 4 : sauvegarde et restauration JSON
- [x] Étape 5 : import du classeur
- [x] Étape 6 : export du classeur + test aller-retour
- [x] Étape 7 : rapport PDF
- [ ] Étape 8 : installation, sans connexion, mise à jour, tests Playwright
- [ ] Étape 9 : vérification par l'utilisateur dans Google Drive
- [ ] Étape 10 : après le « go », fusion dans `main` et activation de GitHub Pages

V2 (pas maintenant) : écrans Inventaire et Bilans, Compétences, Stages, Notes, Fiches, export CSV.
