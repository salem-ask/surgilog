# Le classeur SURGILOG (Google Sheets)

Ces fichiers décrivent le classeur « SURGILOG – Carnet de formation chirurgicale » que l'application doit pouvoir importer et exporter.

- `build.py` : générateur du classeur (Python, openpyxl). Il fait foi pour les noms d'onglets, les colonnes, les listes par défaut et les formules.
- `surgilog-modele.xlsx` : le modèle vide (`python3 build.py surgilog-modele.xlsx`). L'export de l'application remplit une copie de ce fichier.
- `surgilog-test.xlsx` : le modèle avec des données fictives TEST (`--test`).
- `export-google-test.xlsx` : un classeur réduit avec des données fictives TEST, converti par Google Drive puis retéléchargé en .xlsx. C'est exactement ce que l'application recevra à l'import (formules enveloppées dans `__xludf.DUMMYFUNCTION`, valeurs en cache).
- `verif.py` : affiche les valeurs calculées d'un .xlsx exporté par Google et signale les erreurs (`python3 verif.py fichier.xlsx "01 Registre opératoire|A1:T9"`).

Toutes les données de ces fichiers sont fictives.

Pièges connus de la conversion par Google Drive : les plages ouvertes (`B2:B`) donnent #NAME? (utiliser `B:B` ou une plage fermée) ; l'apostrophe droite dans un nom d'onglet est supprimée (d'où « 03 Fiches d’interventions » avec ’) ; un COUNTIFS à critère tableau dans ARRAYFORMULA ne s'étend pas.
