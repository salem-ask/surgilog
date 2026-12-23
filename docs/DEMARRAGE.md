# SURGILOG – application de carnet de formation chirurgicale

Réponds toujours en français et tutoie-moi. Je ne suis pas développeur : explique simplement, sans jargon.

## Contexte

Je suis en formation chirurgicale. Je tiens aujourd'hui mon carnet dans un classeur Google Sheets, « SURGILOG – Carnet de formation chirurgicale » : 10 onglets, formules, tableau de bord. Je veux le remplacer par une vraie application, simple à remplir, surtout sur mon téléphone Android.

- **Maintenant :** moi seul, données en local sur l'appareil, aucune synchronisation.
- **Plus tard :** plusieurs comptes et synchronisation. Prévois-le dans la conception, sans le construire.
- **Le code est dans ce dépôt GitHub :** chaque modification passe par lui.
- **Le dossier `outils/sheet/`** contient le générateur du classeur (`build.py`), le modèle vide (`surgilog-modele.xlsx`), le modèle avec des données fictives (`surgilog-test.xlsx`) et un export réel de Google avec des données fictives (`export-google-test.xlsx`). Lis-les avant de commencer : ils font foi pour le format du classeur.

## Ce que tu construis

Une application web installable (PWA) :

- HTML, CSS et JavaScript sans framework, sans dépendance npm et sans étape de build : les fichiers sont servis tels quels.
- Données dans IndexedDB, sur l'appareil. Demande `navigator.storage.persist()` au démarrage.
- Fonctionne sans connexion (service worker) et s'installe sur l'écran d'accueil (manifest, icônes).
- Mises à jour : quand une nouvelle version est publiée, un bandeau « Nouvelle version disponible – Mettre à jour ». Jamais de perte de données : schéma de base versionné, avec des migrations numérotées.
- Interface en français, pensée d'abord pour le téléphone (375 px), utilisable aussi sur ordinateur. Couleurs : bleu foncé #1F3A5F, bleu clair, blanc. Contrastes AA, gros boutons tactiles.

**Hébergement : GitHub Pages,** depuis la branche `main` de ce dépôt (public). Ne l'active qu'au moment de la première mise en ligne, après mon « go ». L'adresse sera de la forme `https://<compte>.github.io/surgilog/` : utilise des chemins relatifs, y compris dans le manifest et le service worker.

## Confidentialité (non négociable)

- Aucun champ pour le nom du patient, son numéro de dossier ou un autre identifiant. Rappel discret « Pas de nom ni de numéro de patient » à côté des textes libres.
- Aucune donnée n'est envoyée sur internet : pas de mesure d'audience, pas de police ni de script externe, politique de sécurité du contenu (CSP) stricte. Seuls les exports que je lance sortent de l'appareil.
- **Le dépôt est public :** jamais de vraies données, de nom, d'adresse e-mail, de mot de passe ni de clé. Seulement des données fictives marquées TEST, dans les tests.

## Modèle de données

- **Opération :** date, établissement, service, encadreur, urgence ou programmée, type d'intervention, anesthésie, durée en minutes (une fois par opération).
  - **Interventions,** une ou plusieurs par opération : nom, spécialité (déduite de la liste), niveau de participation, diagnostic ou indication, difficultés, résultat et observations.
    - **Gestes techniques,** pour chaque intervention : geste, niveau de participation, répétitions, niveau de maîtrise, encadreur, commentaires.
- **Évaluations de compétences, stages, notes, fiches d'interventions.**
- **Réglages :**
  - des listes : établissements, services, encadreurs, spécialités, interventions (avec leur spécialité et un objectif), gestes, compétences (avec leur catégorie), types d'intervention, urgence, niveaux, anesthésies, statuts des notes ;
  - la date de début de formation (01/01/2026 par défaut) ;
  - les listes par défaut sont celles de l'onglet « 09 Paramètres » du modèle.
- **Chaque enregistrement :** un identifiant unique (UUID), une date de création, une date de modification et une suppression douce, pour la future synchronisation.
- **Les numéros lisibles du classeur,** permanents et jamais réutilisés : INT-000001 (intervention), GES-000001 (geste), FIC-001, NOT-00001, EVA-00001, STG-001.

## Règles reprises du classeur

- **Niveaux de participation :**
  - Observation, Assistance, Participation à certains gestes ;
  - Réalisation sous supervision directe, Réalisation sous supervision indirecte, Autonomie validée par l'encadreur : ces trois derniers comptent comme « réalisées ».
- **Niveaux de compétence :** Non abordé, Connaissance théorique, Observé, Réalisé avec assistance, Réalisé sous supervision, Validé par l'encadreur.
  - Une compétence n'est validée qu'avec ce dernier niveau, le nom de l'encadreur et la date.
  - Le niveau actuel est celui de la dernière évaluation complète.
- **Année de formation :** A1, A2… à partir de la date de début.
- **Stage :** celui dont les dates couvrent l'opération (le plus récent en cas de chevauchement), sinon « Hors stage ».
- **Contrôles :**
  - champs obligatoires : date, intervention, niveau ;
  - doublon possible : même date, même intervention, même niveau et même diagnostic ;
  - date dans le futur ;
  - geste sans intervention.
- **Inventaire :** chaque intervention compte une fois, quel que soit le nombre de gestes. Progression = réalisées ÷ objectif.

## Écrans

1. **Accueil :** gros bouton « + Nouvelle opération », chiffres clés, dernières opérations, points à corriger, rappel de sauvegarde.
2. **Nouvelle opération,** la priorité absolue : une saisie en moins d'une minute.
   - La date du jour est remplie par défaut.
   - L'établissement, le service et l'encadreur reprennent ceux de la dernière fois.
   - L'intervention se cherche en tapant (« appen » donne Appendicectomie), les plus récentes en premier.
   - Le niveau se choisit avec de gros boutons.
   - « + Ajouter une intervention » sert pour une opération combinée.
   - Les gestes sont facultatifs et repliés.
3. **Journal :** liste par date, recherche, filtres, modification, et suppression avec confirmation.
4. **Inventaire et objectifs,** avec des filtres : spécialité, année, mois, établissement, service.
5. **Bilans par période :** mois, trimestre, année, année de formation, dates libres, toute la formation.
6. **Compétences, Stages, Notes, Fiches.**
7. **Réglages :** listes, date de début, nom de l'interne (facultatif, pour le rapport), sauvegarde.

## Sauvegarde, import et export

### Sauvegarde complète
- Un fichier JSON versionné, avec sa restauration.
- Un rappel chaque semaine.
- Un avertissement : le fichier contient des données médicales anonymisées, il ne doit pas être envoyé par Gmail.

### Import d'un classeur SURGILOG
- Le fichier à importer est un .xlsx téléchargé depuis le classeur (Fichier → Télécharger → Microsoft Excel).
- Lis les valeurs, pas les formules : l'export de Google enveloppe les formules dans `__xludf.DUMMYFUNCTION`.
- Les dates arrivent en numéro de série ou en texte jj/mm/aaaa.
- Ignore les colonnes calculées.
- Avant d'écrire quoi que ce soit, montre un aperçu (nombre d'opérations, d'interventions, avertissements), puis propose « Remplacer » ou « Fusionner » (fusion par numéro INT-…).
- **Regroupement en opérations :**
  - une ligne dont « Même opération que » est vide ouvre une opération ;
  - les lignes qui pointent vers elle y sont ajoutées. Elles pointent par une étiquette comme « INT-000006 · 08/12/2026 · Laparotomie pour péritonite », dont les 10 premiers caractères sont le numéro ;
  - les champs de l'opération viennent de sa première ligne.

### Export vers le classeur SURGILOG
- Remplis une copie de `surgilog-modele.xlsx`, uniquement dans les colonnes de saisie.
- Mets chaque enregistrement à la ligne de son numéro : INT-000001 en ligne 2.
- Laisse intacts les formules, les menus, les couleurs et les graphiques.
- Mets une ligne par intervention. Les lignes suivantes d'une même opération ont « Même opération que » rempli et pas de durée.
- Envoyé sur Google Drive, le fichier doit s'ouvrir comme le classeur complet.

### Règles communes à l'import et à l'export
- **Sans bibliothèque si possible :** zip avec `CompressionStream` et `DecompressionStream`, XML avec `DOMParser`. Si c'est trop fragile, demande-moi avant d'ajouter une bibliothèque, et copie-la dans le dépôt plutôt que de la charger depuis un CDN.
- **Capacité du modèle :** 5 000 interventions, 20 000 gestes, 500 fiches, 5 000 notes, 2 000 évaluations, 100 stages. Au-delà, l'export doit le signaler.
- **Test aller-retour obligatoire :** importer `export-google-test.xlsx`, exporter, puis réimporter doit redonner exactement les mêmes données.

### Export CSV
- Le journal, à ouvrir dans Excel ou Sheets.

### Format du classeur (à vérifier dans `build.py`)
- La ligne 1 contient les en-têtes et les données commencent à la ligne 2.
- La colonne A contient les numéros, déjà écrits.
- Une colonne calculée a sa formule en ligne 1 : n'y écris jamais.
- Les noms des onglets sont exacts, avec l'apostrophe typographique ’ dans « 03 Fiches d’interventions ».

Les colonnes de chaque onglet :
- **« 01 Registre opératoire » :**
  - A ID, B Date, C Nom de l'intervention, D Niveau de participation, E Urgence ou programmée ;
  - F Type d'intervention, G Chirurgien encadreur, H Établissement, I Service, J Type d'anesthésie ;
  - K Durée (min), L Diagnostic ou indication, M Difficultés rencontrées, N Résultat et observations, O Même opération que (facultatif) ;
  - colonnes calculées : P à T.
- **« 02 Gestes techniques » :**
  - A ID, B ID intervention (étiquette comme ci-dessus), C Geste technique, D Niveau de participation ;
  - E Nombre de répétitions, F Niveau de maîtrise, G Encadreur, H Commentaires ;
  - colonnes calculées : I à L.
- **« 03 Fiches d’interventions » :**
  - A ID, B Nom de l'intervention, C à P les 14 rubriques (Définition … Références bibliographiques) ;
  - colonnes calculées : Q et R.
- **« 04 Notes et apprentissages » :**
  - A ID, B Date, C Sujet, D Spécialité, E ID intervention (facultatif, étiquette) ;
  - F Ce que j'ai appris, G Questions à approfondir, H Points à réviser, I Références bibliographiques, J Statut ;
  - colonne calculée : K.
- **« 05 Compétences » :**
  - A ID, B Compétence, D Niveau, E Date d'évaluation, F Encadreur, H Commentaires ;
  - colonnes calculées : C, G et le tableau J:O.
- **« 06 Stages et services » :**
  - A ID, B Établissement, C Service, D Spécialité, E Encadreur, F Date de début, G Date de fin, H Objectifs du stage, I Bilan personnel ;
  - colonnes calculées : J et K.
- **« 09 Paramètres » :**
  - les listes en colonnes A à R, avec les en-têtes en ligne 1 ;
  - la date de début de formation en U2 ;
  - colonnes calculées : W et X.

## Rapport PDF

- **Le bilan d'une période,** en A4 portrait, prêt à imprimer ou à présenter à l'encadreur. Il contient :
  - un en-tête : SURGILOG, le nom de l'interne s'il est réglé, la période, la date d'édition ;
  - la synthèse ;
  - les répartitions par niveau, mois par mois, par spécialité, par établissement et par service ;
  - l'inventaire par intervention, avec les objectifs et la progression ;
  - les compétences évaluées et validées ;
  - des graphiques simples en SVG ;
  - une case « Visa de l'encadreur ».
- **Sans bibliothèque :** une page d'impression avec du CSS `@media print`, puis « Imprimer → Enregistrer en PDF », qui marche sur Android comme sur ordinateur. Les sauts de page doivent être propres : rien de coupé.
- **Jamais de donnée patient** dans le rapport.
  - *Modifié par l'utilisateur le 23/12/2026 (version 1.4) :* les textes des interventions (diagnostic, difficultés, résultat, traitements) sont anonymes et peuvent figurer dans une partie « Détail des interventions », incluse d'office et retirable par une case à cocher. Toujours exclus : nom et numéro de patient, commentaires, contenu des notes et des fiches, règles d'or, objectifs et bilans de stage.

## Méthode de travail

1. **Au début :**
   - lis `outils/sheet/` ;
   - propose-moi le plan de la V1 ;
   - attends mon accord.
2. **CLAUDE.md :**
   - écris-en un, en français, qui permette à une autre session de reprendre le travail : description, structure, commandes, règles, état d'avancement ;
   - tiens-le à jour et commite-le à la fin de chaque session.
3. **Le code :** code et commentaires en français. Échappe tout texte affiché.
4. **Les tests :**
   - `node --test` pour les calculs, l'import et l'export xlsx, et la sauvegarde ;
   - Playwright (Chromium) en téléphone Android simulé (Pixel 7) et en ordinateur, sans connexion compris ;
   - aucun test ne doit appeler internet.
5. **La mise en ligne :**
   - travaille sur une branche et montre-moi le résultat avec des captures d'écran ;
   - ne fusionne dans `main`, donc ne mets en ligne, qu'après mon « go ».

## Étapes

- **V1 :**
  - nouvelle opération avec plusieurs interventions et leurs gestes ;
  - journal, réglages et listes, accueil ;
  - sauvegarde et restauration JSON ;
  - import et export compatibles avec le classeur ;
  - rapport PDF des opérations et interventions ;
  - installation sur le téléphone et fonctionnement sans connexion.
- **V2 :**
  - inventaire et objectifs, bilans complets ;
  - compétences, stages, notes, fiches, ajoutés aussi au rapport PDF et aux import et export ;
  - export CSV.
- **Plus tard, pas maintenant :** les comptes et la synchronisation.
