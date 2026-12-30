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
- **Couleurs : vert bloc opératoire** (choix de l'utilisateur le 19/12/2026, à la place du bleu du cahier des charges) : principal #0B5D52, clair #D3EEE7, fond #EEF6F3, niveaux du plus clair au plus foncé. Variables `--principal…`, `--niveau-1…6` dans `css/app.css` ; `COULEURS_NIVEAUX` dans `js/ecrans/rapport.js` ; `theme-color` (index.html, manifest) ; icônes (`icones/*.svg`, puis `node outils/icones.js`). Contrastes AA vérifiés. Le classeur Google Sheets garde ses propres couleurs.
- Chaque nouvelle version publiée : augmenter `VERSION` dans `sw.js` **et** dans `js/version.js` (un test vérifie qu'elles sont identiques).

## Structure

```
index.html, sw.js, manifest.webmanifest    racine = site GitHub Pages (+ .nojekyll : fichiers servis tels quels)
icones/                                    icone.svg, icone-masquable.svg (dessins) et PNG 192, 512, masquable 512, apple 180
css/                                       styles (écran et impression)
js/
  donnees/   modele.js (constantes, numéros, listes), listes-defaut.js (onglet 09 Paramètres),
             enregistrements.js (jeu de données, compteurs), operations.js (vérifier/préparer une saisie),
             carnets.js (vérifier/préparer une évaluation, un stage, une note, une fiche ; suppression douce),
             finances.js (lire un montant, vérifier/préparer une ligne d'argent),
             listes.js (ajouter, renommer, retirer, réordonner), sauvegarde.js (fichier JSON complet),
             fusion.js (import « Fusionner » / « Remplacer tout »),
             db.js + migrations.js (IndexedDB), depot.js (état en mémoire + écritures)
  calculs/   dates.js, texte.js, calculs.js (règles du classeur : contrôles, inventaire, périodes, bilans),
             competences.js (statut d'une évaluation, niveau actuel), stages.js (stage d'une date, statut),
             rapport.js (choix de la période, contenu du rapport PDF), csv.js (export CSV du journal),
             finances.js (périodes, totaux par monnaie, répartitions, CSV des finances),
             centres.js (version 1.7 : centre de chaque ligne d'argent, parts, par centre / par commune)
  outils/    uuid.js
  xlsx/      zip.js (lire/écrire un .xlsx), xml.js (petit lecteur XML), classeur.js (onglets, cellules),
             format.js (colonnes des onglets, comme build.py), import.js (classeur → jeu de données)
             export.js (jeu de données → copie remplie du modèle)
  ui/        dom.js (h() : construction du DOM sans innerHTML), composants.js
             (dialogues, formulaires, recherche avec suggestions, boutons de niveau, toasts),
             fichiers.js (télécharger, choisir un fichier)
  ecrans/    un fichier par écran : accueil, operation (nouvelle / modifier), journal,
             corriger (points à corriger), reglages, listes, sauvegarde, classeur (import/export),
             suivi (page à tuiles), inventaire, rapport (bilans et rapport PDF),
             competences (liste + page d'une compétence), evaluation (saisie), stages (liste + saisie),
             notes (liste + saisie), fiches (liste + saisie), finances (bilan + liste, saisie) ;
             commun.js = aides partagées
  app.js     routeur (#/...), démarrage, protection du stockage
  installation.js  service worker, bandeau « Nouvelle version disponible », bouton « Installer »
outils/sheet/   générateur et modèles du classeur (surgilog-modele.xlsx sert à l'export)
outils/icones.js  refait les PNG à partir des SVG (Chromium de Playwright) : node outils/icones.js
tests/unit/     node --test (calculs, saisie, carnets (évaluations, stages), notes-fiches (+ CSV), traitements-regles (version 1.4), finances (version 1.5), finances-liens (version 1.6), centres-communes (version 1.7), suivi, import/export, sauvegarde, rapport, pwa)
tests/e2e/      Playwright, lancé lui aussi avec node --test (aides.js, parcours, hors-connexion, mise-a-jour)
tests/outils/serveur.js  petit serveur de fichiers (option racine et préfixe /surgilog/)
```

Modules : ES modules (`"type": "module"`). Tout ce qui est dans `js/calculs/`, `js/donnees/` (sauf `db.js` et `depot.js`) et `js/xlsx/` doit rester sans dépendance au navigateur, pour être testé dans Node.

### Modèle de données

Un « jeu de données » (`enregistrements.js`) a la même forme dans la base, les sauvegardes et l'import :
`operations, interventions, gestes, listes, fiches, notes, evaluations, stages, finances` (tableaux) + `reglages` + `compteurs`.

- Chaque enregistrement : `id` (UUID), `creeLe`, `modifieLe`, `supprimeLe` (null ou date).
- Opération : date, établissement, service, encadreur, urgence, type, anesthésie, durée (une fois par opération).
- Intervention : `numero` (INT), `operationId`, `ordre` (0 = 1re ligne de l'opération), nom, niveau, diagnostic, difficultés, résultat, `traitementPer`, `traitementPost` (version 1.4, facultatifs). La spécialité n'est pas stockée : elle est déduite de la liste.
- Fiche : intervention, 14 rubriques, `reglesOr` (version 1.4, texte libre facultatif).
- Geste : `numero` (GES), `interventionId` (null si orphelin), `lienTexte` (étiquette d'origine du classeur pour un geste orphelin), geste, niveau, répétitions (vide = 1), maîtrise, encadreur, commentaires.
- Finance (version 1.5) : `numero` (FIN), `date`, `precision` (Jour, Mois, Période), `fin` (Période seulement), `sorte` (Dépense, Reçu, Payé pour moi), `montant` (nombre), `monnaie` (CDF, USD), `approximatif`, `categorie`, `personne`, `interventionId` / `lienTexte`, `note`. Version 1.6 : `autresInterventionIds` (les interventions suivantes, tableau ou null) et `autresLiensTexte` (liens du classeur introuvables, tableau ou null). Toujours lire les liens avec `interventionsDeLaLigne`, `lieeA`, `liensTexteDe` et les écrire avec `champsLiens` (`js/calculs/finances.js`) : la 1re intervention reste dans `interventionId` (compatible avec les lignes 1.5), `lienTexte` seulement s'il n'y a aucune intervention. Version 1.7 : `centres` (centres choisis par la personne, tableau de noms d'établissement ou null = trouvé d'après le journal) et `partsCentres` (montant de chaque centre, même ordre, ou null = parts égales ; leur somme fait toujours `montant`).
- Élément de liste (version 1.7) : `commune` (établissements seulement, facultatif, `LISTES.etablissements.avecCommune`). C'est la commune de l'hôpital, jamais celle d'un patient. Affichage « Hôpital A (Commune) » : `avecCommune` (`calculs.js`), `nomEtablissement` (`commun.js`). `construireVue` donne `communes` (index sans majuscules ni espaces autour) et `ligne.commune`.
- Les valeurs (établissement, niveau…) sont stockées en texte, comme dans le classeur.
- Les niveaux de participation et de compétence sont fixes (`modele.js`) : les formules du classeur dépendent de leur ordre.

### Écrans

- Navigation par l'adresse (`#/journal`, `#/operation/<id>`…), routes dans `js/app.js`.
- Barre du bas : Accueil, Journal, + Nouvelle, **Suivi**, Réglages. Suivi (`#/suivi`) mène à Inventaire (`#/inventaire`), Bilans et rapport PDF (`#/rapport`), Compétences (`#/competences`), Stages (`#/stages`), Notes (`#/notes`), Fiches (`#/fiches`), Finances (`#/finances`).
- Adresses des carnets : `#/competence?nom=…` (page d'une compétence), `#/evaluation` (nouvelle, `?competence=…` la préremplit), `#/evaluation/<id>`, `#/stage`, `#/stage/<id>`, `#/notes?intervention=<id>` (notes d'une intervention), `#/note` (`?intervention=<id>` la relie), `#/note/<id>`, `#/fiche` (`?intervention=<nom>` : ouvre la fiche existante ou en commence une ; `&operation=<id>` ramène à l'opération), `#/fiche/<id>`, `#/finances` (`?periode=mois&annee=…&mois=…`, `annee`, `stage&stage=<id>`, `toute` ; `?intervention=<id>` : les lignes d'une intervention), `#/finance` (`?sorte=…&intervention=<id>` depuis une opération : date, encadreur, intervention repris, retour à l'opération), `#/finance/<id>`.
- Le routeur (`lireAdresse`, `js/app.js`) ne décode que le chemin : les paramètres sont lus par `URLSearchParams`, pour qu'un nom avec « & » ou « + » reste entier. Construire les adresses avec `new URLSearchParams({ … })`.
- Le journal accepte des filtres dans l'adresse (`#/journal?intervention=…&annee=…&mois=…&etablissement=…&commune=…&service=…&stage=…`, depuis l'inventaire ou les stages ; `stage` = id du stage ou `hors`) : ils remplacent les filtres en cours, l'année devient Du/Au, le bloc Filtres reste fermé (une ligne « Filtres : … · Effacer » les résume), puis l'adresse redevient `#/journal`.
- Un écran exporte `afficher(conteneur, { params, requete })` et peut renvoyer `{ quitter, detruire, nonEnregistre }` (`quitter` peut demander confirmation avant de partir).
- L'événement `surgilog:rafraichir` redessine l'écran courant ; `depot.surChangement` prévient après chaque écriture.
- Pas d'attribut `style` (bloqué par la CSP) : tout passe par des classes dans `css/app.css`.
- `html { scroll-padding-top }` : un message amené à l'écran (`scrollIntoView`) ne passe pas sous l'en-tête. Sur ordinateur, l'en-tête (z-index 35) passe au-dessus du menu de gauche (30) pour que le nom SURGILOG reste visible.
- Table `meta` : `reglages`, `compteurs`, `appareil`, `saisie` (dernier lieu choisi), `brouillon` (saisie en cours d'une nouvelle opération), `sauvegarde` (date de la dernière sauvegarde, pour le rappel de l'accueil), `finances` (dernière monnaie choisie).
- Renommer un élément de liste met à jour les enregistrements qui l'utilisent (`js/donnees/listes.js`), y compris dans un champ tableau (les `centres` des finances).
- Réglages → Listes → Établissements : champ « Commune (facultatif) » avec suggestions (communes déjà notées, `champCommune`) ; la liste montre la commune ou « Commune non notée ».

### Sauvegarde JSON

- Fichier `surgilog-sauvegarde-AAAA-MM-JJ.json` : `{ format: 'surgilog-sauvegarde', versionFormat, versionApp, versionBase, creeLe, avertissement, donnees }`, `donnees` = jeu de données complet, supprimés compris.
- `lireSauvegarde` vérifie tout avant de restaurer : une seule erreur et rien n'est écrit. Seuls les champs prévus (`CHAMPS`) sont repris. Un fichier venant d'une version plus récente (format ou base) est refusé.
- Restaurer = `remplacerTout` (une transaction). Les compteurs ne reculent jamais (`compteursMax`). Avant de remplacer un carnet non vide, l'app propose de télécharger les données actuelles.
- Si la forme du fichier change : augmenter `VERSION_FORMAT` et savoir relire les anciennes versions. Version 2 (app 1.4) : traitements et règles d'or ; une sauvegarde de version 1 se relit (cases vides), une app plus ancienne refuse une sauvegarde de version 2 au lieu de perdre ces champs. Version 3 (app 1.5) : finances. Une sauvegarde d'avant (sans finances) renvoie `absents` ; la restauration garde alors les finances et les deux listes de catégories de l'app (`garderAbsents`, `enregistrements.js`). Version 4 (app 1.6) : plusieurs interventions par ligne d'argent (types `ids` et `textes`) ; une sauvegarde de version 3 se relit (une seule intervention), une app 1.5 refuse une sauvegarde de version 4. Version 5 (app 1.7) : commune des établissements, centres choisis (`centres`, `partsCentres`, type `montants`) ; une sauvegarde d'avant renvoie `absents.communes` et la restauration garde alors les communes de l'app (`garderAbsents`).

### Import du classeur (`#/reglages/classeur`)

- Onglets retrouvés par leur nom (exact, puis sans accents, puis par le préfixe « 01 »…) ; en-têtes vérifiés colonne par colonne (`format.js`). Accepte le modèle (textes en ligne) et l'export Google Sheets (sharedStrings, dates en nombres de jours, formules `__xludf.DUMMYFUNCTION` avec valeur en cache).
- Erreurs bloquantes (rien n'est écrit) : pas un zip, pas d'onglet Registre, en-tête différent, même numéro deux fois. Le reste = avertissements (« À vérifier »), la ligne est quand même importée.
- Regroupement : une ligne dont la colonne O (« Même opération que ») pointe vers une autre rejoint son opération ; les champs d'opération viennent de la 1re ligne. Lien illisible ou introuvable = opération à part ; boucle coupée au plus petit numéro. Étiquette de lien = `INT-000006 · 08/12/2026 · nom` (les 10 premiers caractères suffisent).
- Geste sans intervention trouvée : gardé avec `lienTexte`, à rattacher dans « Points à corriger ».
- Colonne M de « 10 Finances » (version 1.6, `ajoutee`, `depuis: '1.6'`, `champs` : les deux champs de l'app qu'elle remplit) : « Autres interventions liées (une par ligne) » ; chaque ligne de la case est une étiquette, ou des numéros INT-… séparés par n'importe quoi ; un numéro introuvable est gardé tel quel (avertissement). Sans K, la 1re de M devient l'intervention principale. Classeur 1.5 sans cette colonne : avertissement, et « Fusionner » garde les autres interventions de l'app.
- Version 1.7 : colonne N de « 10 Finances » « Centres choisis (vide : d’après le registre) » (`depuis: '1.7'`, `champs: ['centres','partsCentres']`) : un centre par ligne de la case (ou séparés par « ; »), « : montant » facultatif (« FC », « $ » acceptés) ; des montants illisibles ou dont la somme ne fait pas le montant = avertissement, centres gardés à parts égales. Colonne AA de 09 Paramètres « Commune de l'établissement » (en face de la colonne A) ; sans cet en-tête : avertissement, `absents.communes`, et l'app garde ses communes (« Fusionner » comme « Remplacer tout »).
- Onglet ajouté en version 1.5 : « 10 Finances » (`ajoute: true`) ; listes Y et Z de 09 Paramètres (catégories, `ajoutee: true` dans `LISTES`). Un classeur d'avant 1.5 (sans cet onglet ni ces colonnes) s'importe avec un avertissement ; `absents` les note, et « Remplacer tout » garde les finances et catégories de l'app (`preparerRemplacement(…, absents)`). Sorte et monnaie lues avec des synonymes (FC → CDF, $ → USD) ; montant arrondi (CDF entier, USD au cent).
- Colonnes ajoutées en version 1.4 (`ajoutee: true` dans `format.js`), placées après les colonnes calculées pour ne rien décaler : U et V du registre (traitements), S des fiches (règles d'or). Un classeur d'avant 1.4 (en-tête vide) s'importe avec un avertissement ; le champ est noté dans `champsAbsents` et « Fusionner » garde alors ce que l'app avait (`preparerFusion(…, { champsAbsents })`). Un autre en-tête à cette place = avertissement, colonne non lue. `export-google-test.xlsx` reste à l'ancien format exprès (il teste ce cas).
- Fusionner (`fusion.js`) : même numéro = la version du classeur remplace celle de l'app (l'`id` est gardé) ; nouveaux numéros ajoutés ; rien n'est supprimé (une opération vidée par la fusion est supprimée en douceur). Listes : valeurs manquantes ajoutées. Remplacer tout = le carnet devient le classeur (le nom de l'interne est gardé).
- Avant d'écrire dans un carnet non vide, `confirmerRemplacement` (écran sauvegarde) propose de télécharger une copie.

### Export du classeur

- Copie de `outils/sheet/surgilog-modele.xlsx` (chargé par `fetch`, chemin relatif) : seules les cases de saisie changent. Les fichiers de l'archive non modifiés sont recopiés octet pour octet ; dans un onglet modifié, seules les cellules des colonnes de saisie sont réécrites, en gardant leur style (dates en jj/mm/aaaa), le reste du XML est recopié tel quel. Textes en `inlineStr`.
- Ligne = numéro + 1. Une ligne par intervention : date et champs d'opération répétés, durée seulement sur la 1re ligne (ordre 0), les suivantes ont en colonne O l'étiquette de la 1re (`etiquetteIntervention`, même forme que la colonne X de 09 Paramètres). Supprimés non exportés (ligne vide).
- 10 Finances : une ligne par numéro FIN (« Oui » pour un montant approximatif) ; colonne M : les autres interventions, une étiquette par ligne de la case (longueur vérifiée par `verifierExport`) ; colonne N : les centres choisis, « nom : montant » par ligne (vide = trouvé d'après le registre).
- 09 Paramètres : les 14 listes modifiables (et F, G, J) réécrites sur toute leur hauteur, AA = commune de l'établissement de la même ligne ; niveaux fixes (M, P) et mois (R) laissés tels quels ; date de début en U2.
- Refus avant tout (`verifierExport`) : numéro au-delà de la capacité, liste trop longue, texte de plus de 32 767 caractères.
- Tests (`tests/unit/export.test.js`) : aller-retour sur les trois fichiers, fichiers non modifiés identiques, rien d'autre que les cases de saisie ne change.

### Inventaire et objectifs (`#/inventaire`)

- Comme « 07 Inventaire chirurgical » : chaque intervention compte une fois ; filtres spécialité, intervention, année, mois (de toutes les années si pas d'année), établissement, commune (si une commune est notée, version 1.7), service (`inventaireFiltre`, `js/calculs/calculs.js`). Journal : même filtre Commune, et la recherche trouve la commune.
- Les interventions à objectif pas encore faites sont montrées (case à cocher), filtrées seulement par spécialité et intervention (`completerObjectifs`, aussi utilisé par le rapport).
- Une ligne : barre empilée des niveaux (SVG, couleurs `COULEURS_NIVEAUX`, contour pour les niveaux clairs), détail par niveau, progression vers l'objectif. Tri : fréquence, spécialité, objectifs les moins avancés. Appui = journal filtré.

### Compétences et stages (règles, `js/calculs/competences.js` et `stages.js`)

- Statut d'une évaluation (colonne G de « 05 Compétences ») : À compléter (compétence, niveau ou date manquant) ; Validée (« Validé par l'encadreur » + encadreur) ou Validation incomplète (sans encadreur) ; sinon Auto-évaluation ou Évaluation par l'encadreur.
- Niveau actuel = dernière évaluation complète (une validation incomplète ne compte pas ; à date égale, la première saisie, comme le classeur) ; « Non abordé » sans évaluation ; validée le = première validation.
- Stage d'une date (colonne Q du registre) : parmi les stages qui ont une date de début, celui qui a commencé le plus récemment (à début égal, le dernier saisi) ; s'il est fini à cette date : « Hors stage » (même si un stage plus ancien la couvrait). Sans date de fin = en cours. `construireVue` met `ligne.stage`.
- Statut d'un stage (colonne K) : Dates à vérifier (fin avant début), À venir, Terminé, En cours.

### Écrans Compétences et Stages (version 1.2)

- Compétences : tuiles (validées / abordées / évaluations), barre des niveaux actuels, « À compléter » (évaluations À compléter ou Validation incomplète, appui = correction), recherche + « Afficher », liste par catégorie (ordre de la liste ; « Plus dans la liste des compétences » pour celles retirées). Badge de niveau : `badgeCompetence` (`commun.js`, couleurs `data-n` 1 à 6).
- Saisie d'une évaluation : compétence (recherche dans la liste, ajout possible), niveau (6 gros boutons), date (Aujourd'hui / Hier), encadreur facultatif (vide = auto-évaluation), commentaires + rappel. Une ligne dit en direct ce que sera l'évaluation (validée, validation incomplète…). Obligatoires : compétence, niveau, date. Avertissements : date future, validation sans encadreur. Après l'enregistrement : page de la compétence.
- Stages : liste du plus récent au plus ancien (statut, dates, nombre d'interventions → journal filtré), ligne « Hors stage ». Saisie : établissement ou service (au moins un), spécialité, encadreur, début obligatoire, fin facultative (pas avant le début), objectifs et bilan + rappel. Chevauchement = avertissement seulement.
- Le stage d'une opération est affiché sous sa date dans le formulaire (s'il existe des stages) et en fin de ligne dans le journal (« Stage STG-001 »).
- Numéros EVA (2000 au plus) et STG (100 au plus) : capacité du classeur vérifiée avant un nouveau numéro. Textes de plus de 32 767 caractères refusés (sinon l'export serait impossible).

### Notes, fiches et export CSV (version 1.3)

- Notes (`js/ecrans/notes.js`) : liste du plus récent au plus ancien (recherche dans le sujet et les textes, filtre par statut avec les nombres), badge du statut (À réviser orange, Maîtrisé vert). Saisie : sujet et date obligatoires (Aujourd'hui / Hier), statut en boutons (liste « Statuts des notes », 1er statut choisi par défaut), intervention liée facultative (recherche par étiquette « INT-… · date · nom »), spécialité (reprise de l'intervention si vide), 4 textes + rappel. Un lien du classeur introuvable (`lienTexte`) est gardé tant qu'on ne choisit pas d'intervention. Commencée depuis une intervention, la note ramène à l'opération.
- Fiches (`js/ecrans/fiches.js`) : une fiche par intervention (comparaison sans accents ni majuscules, `ficheDe` ; la plus ancienne si le classeur en a deux). Créer une 2e fiche pour la même intervention est refusé ; deux fiches déjà en double restent modifiables tant qu'on ne change pas leur intervention. Liste par spécialité (ordre de la liste), « N/14 » rubriques remplies, nombre de fois où l'intervention a été faite ; « Interventions faites sans fiche » (les 5 plus fréquentes). Saisie : intervention obligatoire, 14 rubriques facultatives + rappel ; fiche vide = avertissement.
- Depuis l'opération (`#/operation/<id>`), chaque intervention enregistrée a « Fiche et notes » : Fiche FIC-… (n/14) ou « ＋ Créer la fiche », « N notes », « ＋ Ajouter une note ».
- Les textes longs s'agrandissent avec leur contenu (`.texte-extensible`, `field-sizing: content` si le navigateur le permet).
- Numéros NOT (5000 au plus) et FIC (500 au plus) : capacité vérifiée avant un nouveau numéro ; textes de plus de 32 767 caractères refusés.
- Export CSV (`js/calculs/csv.js`, bouton « Exporter en CSV » du journal) : les interventions affichées (recherche et filtres appliqués), de la plus ancienne à la plus récente, après le même avertissement « données médicales » que la sauvegarde. Fichier `surgilog-journal-AAAA-MM-JJ.csv` : UTF-8 avec BOM, séparateur « ; », CRLF, dates jj/mm/aaaa. Colonnes du registre + commune (version 1.7, après « Établissement »), spécialité, stage, année de formation, gestes ; durée seulement sur la 1re intervention de l'opération, les suivantes ont « Même opération que ». Un texte qui commence par = + - @ est précédé d'une apostrophe (sinon Excel le lirait comme une formule).

### Traitements et règles d'or (version 1.4)

- Traitement particulier : dans le formulaire d'une intervention, bloc replié « Traitement particulier (facultatif) » (ouvert s'il est rempli) entre « Difficultés et résultat » et « Gestes techniques » : « Traitement peropératoire » et « Traitement postopératoire » + rappel. Rien d'obligatoire. Journal : mention « Traitement per et postopératoire » (`texteTraitement`, `commun.js`) ; recherche du journal et export CSV (deux colonnes après « Résultat et observations ») les reprennent.
- Règles d'or (nom choisi par l'utilisateur) : texte libre de la fiche de l'intervention, écrit comme la personne veut ; **jamais obligatoire, rien à cocher ni à valider**. Carte « ★ Règles d'or (facultatif) » en haut de la fiche. Une fiche qui n'a que des règles d'or n'est pas « vide ».
- Affichage : quand l'intervention est choisie dans une opération, encadré jaune « ★ Règles d'or » sous son nom (`reglesOrDe`, `carnets.js` ; zone `aria-live`), simple rappel. En modification : lien « Modifier les règles d'or ». Dans « Fiche et notes » : « ＋ Ajouter une règle d'or » si la fiche n'en a pas. Ces liens ouvrent la fiche avec `regles=1` (la case reçoit le focus) puis ramènent à l'opération.

### Finances (version 1.5, `#/finances`)

- Trois sortes : « J’ai dépensé » (Dépense), « J’ai reçu » (Reçu), « Payé pour moi » (payé par un encadreur ou un autre : **compté à part**, ni dans les dépenses ni dans le solde). Solde = reçu − dépensé ; coût réel de la formation = dépensé + payé pour moi.
- Deux monnaies, **jamais converties** : chaque total garde CDF et USD (« 12 000 CDF + 490 USD »). CDF sans centimes, USD au cent (`lireMontant`, `finances.js` des données : « 45 000 », « 45.000 » = 45 000 CDF, « 12,50 »). Sommes en centièmes entiers. La dernière monnaie choisie est retenue (`meta.finances`).
- Dates : un jour (Aujourd’hui / Hier), un mois, ou plusieurs mois (de tel mois à tel mois). « Montant approximatif » = estimation, marquée « ≈ » partout (lignes, totaux), à remplacer plus tard. Une ligne d'un jour ou d'un mois compte dans ce jour, ce mois et son stage (le 15 pour un mois) ; une ligne sur plusieurs mois ne compte que dans une période qui la contient tout entière (jamais répartie entre les mois, aucun stage) ; sinon elle est signalée à part (« aCheval »).
- Saisie : 3 gros boutons de sorte, montant (seul obligatoire avec la sorte, la monnaie et la date), catégorie (deux listes : « Catégories de dépenses » pour Dépense et Payé pour moi, « Catégories d’argent reçu » ; renommer une catégorie ne change que les lignes de sa sorte), personne (liste des encadreurs : « Reçu de », « Payé par »), interventions liées, note + rappel.
- **Plusieurs interventions pour une ligne (version 1.6)** : « Interventions liées » (`champInterventions`, `js/ecrans/finances.js`) : une carte par intervention avec ✕, recherche « Ajouter une intervention », raccourci « ＋ Toutes celles du jour (N) » (ou « Celle du jour : … ») pour une ligne d'un jour. Depuis une opération : toutes ses interventions sont reliées d'avance (celle de départ en premier). 50 liens au plus. **Le montant n'est jamais divisé ni compté deux fois** : une fois dans le bilan, en entier sur chaque intervention liée (`#/finances?intervention=` le dit). Liste : « Partagée entre N interventions : noms » ; CSV : colonne « Interventions liées » séparées par « ; » ; « N lignes d'argent » de l'opération compte aussi les lignes partagées. Date future = avertissement. « Enregistrer et ajouter une autre » garde sorte, monnaie, catégorie et date. Numéros FIN (5000 au plus).
- Écran : période (mois en cours par défaut, année, stage, toute la formation ; gardée dans l'adresse), 4 tuiles (dépensé, reçu, solde, payé pour moi), coût réel, répartitions (catégories, mois par mois, personnes, stages), liste avec recherche et filtre par sorte (« À compléter » pour une ligne incomplète, jamais comptée), export CSV (`surgilog-finances-AAAA-MM-JJ.csv`, même avertissement que la sauvegarde), « Imprimer ou enregistrer en PDF » (bilan financier, `window.print()`).
- **Centre de chaque ligne (version 1.7, `js/calculs/centres.js`)** : la personne ne note que le jour, le mois ou la période ; le centre (l'établissement) est trouvé tout seul, dans cet ordre (`centresDeLaLigne`, `ORIGINES`) : 1) les centres qu'elle a choisis (« Changer le centre ») ; 2) les interventions liées ; 3) le journal : opérations du jour, du mois ou de la période, chaque centre pesant le nombre de jours différents où elle y a opéré ; 4) le stage de chaque jour ; 5) sinon « Centre non précisé ». **La ligne garde son montant entier** : le partage ne sert qu'aux répartitions « Par centre » et « Par commune ». `repartirCentimes` (plus grands restes, CDF en francs entiers) : les parts font toujours exactement le montant ; une part calculée par l'app est marquée ≈. À égalité, l'ordre de la liste des établissements. Centres choisis : 20 au plus, avec ou sans le montant de chacun (sans = parts égales ≈ ; avec = la somme doit faire le montant de la ligne, sinon erreur « Les montants par centre font … : il faut … »).
- Saisie : carte du centre sous « Quand ? » (`champCentres`) : « Centre (d’après ton journal) : Hôpital A (Commune) » ou la liste des centres avec leur part ≈, en direct ; « Changer le centre » → cartes avec ✕, « Ajouter un centre », montant de chacun s'il y en a deux ou plus (« Total des centres : … ✓ / il manque … ») ; « ↺ Le trouver d’après mon journal ». Liste : « Centre : … · d’après ton journal » ; écran : cartes « Par centre » (si un centre est connu) et « Par commune » (si une commune est notée) ; CSV : colonnes « Centres » et « Communes » après « Interventions liées ».
- Accueil : ligne « Finances ce mois-ci » (s'il y a des lignes) ; Suivi : tuile Finances ; opération : bloc « Argent » sous chaque intervention enregistrée (« N lignes d’argent », « ＋ Argent reçu », « ＋ Dépense », « ＋ Payé pour moi »).
- **Confidentialité : les finances ne vont jamais dans le bilan de formation (rapport PDF).** `construireVue` ne les contient pas ; un test le vérifie (`finances.test.js`).
- Base : migration 2 (table `finances`, catégories par défaut si la liste est vide). Vérifié : un carnet 1.4 passe en 1.5 sans rien perdre.

### Rapport PDF (`#/rapport`)

- Pas de bibliothèque PDF : l'écran affiche le rapport en HTML, le bouton appelle `window.print()` et la personne choisit « Enregistrer au format PDF ». `document.title` (« SURGILOG – Bilan … ») sert de nom de fichier proposé.
- Période : toute la formation, année civile, mois, trimestre, année de formation ou dates libres. Le choix est gardé dans l'adresse (`#/rapport?periode=mois&annee=2026&mois=12`) : `lireChoix` / `parametresChoix` (`js/calculs/rapport.js`). Dates incohérentes = message et bouton désactivé.
- Contenu (`contenuRapport`, `choix.detail`) : en-tête (interne, période, date d'édition), synthèse (avec évaluations, compétences validées, notes de la période, fiches), niveaux, mois par mois (année par année au-delà de 24 mois ; au-delà de 12 mois, le tableau ne garde que les mois actifs), spécialité, établissement (avec sa commune), commune (version 1.7, si une commune est notée ; « (commune non renseignée) » pour les autres), service, inventaire avec objectifs (les interventions à objectif non commencées y figurent), compétences évaluées pendant la période (compétence, date, niveau, évaluée par), stages qui touchent la période (interventions de la période dans chaque stage, hors stage à part), détail des interventions (si la case est cochée), cadre « Visa de l'encadreur ». Sections numérotées dans l'ordre ; sans intervention, seules la synthèse, les compétences et les stages restent ; rien du tout = « Aucune intervention, évaluation ni note… ».
- **Textes libres (décision de l'utilisateur du 23/12/2026, version 1.4)** : les textes des interventions (diagnostic, difficultés, résultat, traitements) et leurs gestes (nom, répétitions) vont dans la section « Détail des interventions » (`detailInterventions`, de la plus ancienne à la plus récente, seules les cases remplies), avant le visa. Case « Inclure le détail des interventions » cochée d'office ; décochée = `detail=non` dans l'adresse, et le rapport redevient sans aucun texte libre (« Ce bilan ne contient aucune donnée patient »). **Jamais** : commentaires des gestes, contenu des notes et des fiches, règles d'or, commentaires des évaluations, objectifs et bilan des stages. Des tests le vérifient (`rapport.test.js`, `suivi.test.js`). `stagesDeLaPeriode` ne recopie que les champs affichés.
- Graphiques en SVG construits avec `s()` (pas de bibliothèque, pas d'attribut `style`).
- Impression (`css/app.css`) : `@page` A4 portrait ; tout ce qui a la classe `non-imprime`, l'en-tête et la barre du bas sont cachés ; `break-inside: avoid` sur `.rapport-tete` (titre + graphique), `.insecable` (synthèse, tableaux de 14 lignes au plus : `LIGNES_INSECABLES`), le visa, les lignes et chaque intervention du détail (`.detail-intervention`) ; l'en-tête des tableaux se répète sur chaque page.
- Sur téléphone, l'inventaire cache la colonne Spécialité et la petite barre (le PDF les garde).
- Tests : `tests/unit/rapport.test.js` (calculs) ; rendu vérifié avec Playwright `page.pdf()` (5 pages A4 avec les données TEST et le détail, 4 sans). Pour un `page.pdf()` après une capture d'écran, remettre `emulateMedia({ media: 'print' })`.

### Installation, sans connexion, mises à jour

- `sw.js` (racine) : à l'installation, copie dans le cache `surgilog-<VERSION>` tous les fichiers de `FICHIERS` (avec `cache: 'reload'`), y compris le modèle `.xlsx` pour l'export sans connexion. Les fichiers sont ensuite servis depuis ce cache ; l'ouverture de l'app (navigation) renvoie toujours `index.html` de la version installée. Les anciens caches sont effacés à l'activation. Rien n'est jamais demandé à un autre site.
- **Tout nouveau fichier de l'app doit être ajouté à `FICHIERS`** : `tests/unit/pwa.test.js` le vérifie (avec VERSION identique dans `sw.js` et `js/version.js`, manifest et icônes, chemins relatifs, CSP sans site extérieur).
- Nouvelle version : le navigateur voit que `sw.js` a changé (au chargement, au retour sur l'app au plus toutes les 10 min, toutes les heures). Elle s'installe puis **attend** : bandeau « Nouvelle version disponible – Mettre à jour ». Au clic : `avantMiseAJour()` quitte l'écran comme pour en changer (une nouvelle opération est gardée en brouillon, une modification non enregistrée demande confirmation), puis message `ACTIVER` → `skipWaiting` → `controllerchange` → rechargement. Les autres onglets voient « SURGILOG a été mis à jour » (ou, si la base a migré, « nouvelle version ouverte dans un autre onglet »).
- Première visite : pas de bandeau ; l'app devient disponible sans connexion dès que le service worker prend la main (`clients.claim`). Réglages affiche « Fonctionne sans connexion : Oui / Pas encore ».
- Installation : `manifest.webmanifest` (id, start_url et scope `./`, icônes 192/512 + masquable, raccourcis Nouvelle opération et Journal). Réglages propose « Installer SURGILOG sur cet appareil » quand Chrome envoie `beforeinstallprompt`, sinon explique le menu ⋮ → « Ajouter à l'écran d'accueil ».
- Le service worker est enregistré même si la base ne s'ouvre pas, pour qu'une version corrigée puisse toujours s'installer.

### Tests d'écran (`npm run test:ecrans`)

- Chromium de Playwright, téléphone Pixel 7 et ordinateur 1280 × 800, app servie sous `/surgilog/` comme GitHub Pages. Le navigateur passe par un proxy fermé (seul localhost répond) ; requêtes extérieures et erreurs de console font échouer le test.
- `parcours` : saisie d'une opération par l'écran, rechargement, tous les écrans sans débordement horizontal, Suivi → Inventaire → journal filtré, une évaluation saisie (EVA-00001, page de la compétence), un stage saisi (STG-001, en cours) → journal filtré sur le stage, depuis l'intervention : fiche (FIC-001) puis note (NOT-00001) et retour à l'opération, règle d'or écrite depuis l'opération puis rappelée dans une nouvelle opération, traitement → mention dans le journal, détail du rapport (et case décochée), export CSV du journal (fichier relu, avec le traitement), argent reçu depuis l'intervention (FIN-00001), dépense estimée sur un mois, tuiles, CSV des finances, 2e intervention le même jour puis dépense partagée (« Toutes celles du jour (2) », ✕, comptée une fois, « 2 lignes d'argent »), commune d'un hôpital (Réglages → Listes) puis « Hôpital (Commune) » dans l'opération et le journal, dépense dont le centre est trouvé « d’après ton journal » (Changer puis revenir), cartes Par centre et Par commune, rapport sans aucune finance mais avec « Par commune ».
- Dans le journal, chercher une intervention par `.operation-titre` (le menu de filtre « Intervention » contient aussi son nom).
- `hors-connexion` : conditions d'installation (CDP `Page.getInstallabilityErrors`), puis sans réseau : saisie, journal, export du classeur, sauvegarde, rapport, export CSV, écrans Notes et Fiches, une dépense notée.
- `mise-a-jour` : copie de l'app dans un dossier temporaire, nouvelle version 9.9.9 avec une migration d'essai (n° `VERSION_BASE + 1`), bandeau dans les deux onglets, mise à jour, brouillon et opérations retrouvés, base passée à la version suivante, ancien cache effacé.
- Sans Playwright installé, ces tests sont ignorés (pas d'échec).

## Commandes

```
npm test                 tests unitaires (node --test)
npm run test:ecrans      tests d'écran Playwright (Pixel 7 + ordinateur, sans connexion, mise à jour)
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
- [x] Étape 8 : installation, sans connexion, mise à jour, tests Playwright
- [x] Étape 9 : le 19/12/2026, l'export TEST de l'app déposé dans le Drive de l'utilisateur et converti en Google Sheets : formules calculées (spécialité, stage, année de formation, contrôle, liens des gestes, liste automatique X), dates jj/mm/aaaa. Fichier « SURGILOG – TEST export de l'app (données fictives) », à regarder par l'utilisateur.
- [x] Étape 10 : « go » donné le 19/12/2026, `main` mis à jour, GitHub Pages activé par l'utilisateur (Settings → Pages → `main` / `(root)` ; l'API Pages est bloquée depuis la session cloud). En ligne : https://salem-ask.github.io/surgilog/ (version 1.0.0). Vérifié sur Pixel 7 simulé : fichiers et types corrects, service worker en place, conditions d'installation remplies, saisie et journal sans connexion, aucune requête extérieure.
- [x] Version 1.0.1 (19/12/2026, « go » de l'utilisateur) : couleurs vert bloc opératoire. En ligne et vérifiée sur Pixel 7 simulé (cache `surgilog-1.0.1`, barre du téléphone #0B5D52, sans connexion OK, aucune erreur).
- Ensuite : chaque changement passe par la branche, puis `main` après le « go » (augmenter VERSION dans sw.js et js/version.js pour que le bandeau de mise à jour apparaisse).

## V2 (plan validé par l'utilisateur le 19/12/2026, mise en ligne en trois fois)

- [x] Version 1.1 : bouton Suivi, Inventaire et objectifs, bilans complets (compétences, notes, stages dans le bilan et le PDF). « Go » le 19/12/2026, en ligne (1.1.0), vérifiée sur Pixel 7 simulé : cache `surgilog-1.1.0`, sans connexion : saisie, Suivi → Inventaire → journal, bilan ; aucune erreur.
- [x] Version 1.2 : écrans Compétences (« + Évaluation », niveaux en gros boutons, validation) et Stages (statut, nombre d'interventions, stage visible dans le journal + filtre par stage). « Go » le 20/12/2026, en ligne (1.2.0), vérifiée sur Pixel 7 simulé : cache `surgilog-1.2.0`, conditions d'installation OK, sans connexion : saisie, journal, inventaire → journal, évaluation (EVA-00001), stage (STG-001) → journal filtré, bilan ; aucune erreur ni requête extérieure.
- [x] Version 1.3 : écrans Notes (liée à une intervention, « Ajouter une note » depuis l'intervention) et Fiches (14 rubriques, lien depuis l'intervention), export CSV du journal (filtres appliqués, avertissement comme la sauvegarde). « Go » le 20/12/2026, en ligne (1.3.0), vérifiée sur Pixel 7 simulé : cache `surgilog-1.3.0`, conditions d'installation OK, sans connexion : saisie, journal, évaluation, stage, fiche (FIC-001) et note (NOT-00001) depuis l'intervention, tuiles Notes et Fiches, export CSV, bilan ; aucune erreur ni requête extérieure.
- Plan V2 terminé. Plus tard : comptes et synchronisation (ne pas commencer sans l'accord de l'utilisateur).
- [x] Version 1.4 (demandée le 23/12/2026) : traitement particulier per et postopératoire (facultatif), règles d'or dans la fiche (texte libre, rappel quand on choisit l'intervention, jamais obligatoire), détail des interventions dans le PDF (case cochée d'office). « Go » le 24/12/2026, en ligne (1.4.0), vérifiée sur Pixel 7 simulé : cache `surgilog-1.4.0`, conditions d'installation OK, sans connexion : saisie, journal, évaluation, stage, fiche et note, règle d'or depuis l'opération puis rappelée dans une nouvelle opération, traitement (journal, CSV, détail du bilan), case « détail » décochée ; aucune erreur ni requête extérieure.
- Dans le PDF : notes et fiches seulement en nombres, jamais leur contenu (ni les règles d'or).
- [x] Version 1.5 (demandée en décembre 2026) : finances (dépenses, argent reçu, payé pour moi ; CDF et USD jamais convertis ; estimations « ≈ » d'un mois ou de plusieurs mois pour les dépenses passées). « Construis et met directement en ligne » : go donné d'avance, en ligne le 27/12/2026 (1.5.0), vérifiée sur Pixel 7 simulé : cache `surgilog-1.5.0`, conditions d'installation OK, passage réel 1.4 → 1.5 sans perte (base en version 2, 15 catégories ajoutées) ; sans connexion : saisie, argent reçu depuis l'intervention (FIN-00001) puis retour, estimation sur plusieurs mois, export CSV des finances, rapport sans aucune finance ; aucune erreur ni requête extérieure.
- [x] Version 1.6 (demandée le 27/12/2026) : une ligne d'argent reliée à plusieurs interventions (montant jamais divisé, compté une fois). « Construis et met en ligne » : go donné d'avance, en ligne le 27/12/2026 (1.6.0), vérifiée sur Pixel 7 simulé : cache `surgilog-1.6.0`, conditions d'installation OK, passage réel 1.5 → 1.6 sans perte (base toujours en version 2, la ligne d'avant garde son intervention) ; sans connexion : deux opérations le même jour, dépense « Toutes celles du jour (2) » comptée une fois, argent reçu depuis l'intervention, export CSV (colonne « Interventions liées »), rapport sans aucune finance ; aucune erreur ni requête extérieure.
- [x] Version 1.7 (demandée le 29/12/2026) : centre (hôpital) de chaque ligne d'argent, trouvé d'après le journal (jour, mois ou période, selon les jours opérés dans chaque centre ; sinon interventions liées, stage ; « Changer le centre » pour le choisir, avec ou sans montant par centre) ; commune de chaque établissement (Réglages → Listes), affichée « Hôpital (Commune) », filtres Commune (journal, inventaire), « Par commune » dans le bilan PDF, cartes Par centre et Par commune dans Finances, colonnes dans les CSV et le classeur (AA de 09 Paramètres, N de 10 Finances). « Construis et met en ligne » : go donné d'avance, en ligne le 30/12/2026 (1.7.0), vérifiée sur Pixel 7 simulé : cache `surgilog-1.7.0`, conditions d'installation OK, passage réel 1.6 → 1.7 sans perte (base toujours en version 2, les lignes d'avant ont leur centre tout de suite) ; sans connexion : communes notées, deux opérations le même jour dans deux hôpitaux, dépense du jour partagée ≈ 3 000 / 3 000 CDF « d’après ton journal » (montant entier, compté une fois), Par centre / Par commune, export CSV (Centres, Communes), rapport avec « Par commune » et sans aucune finance ; aucune erreur ni requête extérieure.
