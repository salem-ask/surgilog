"""Construit le classeur SURGILOG (xlsx converti ensuite en Google Sheets par Drive).

Usage : python3 build.py sortie.xlsx [--test] [--small] [--test-liens]
--test        ajoute des données fictives (marquées TEST) pour vérifier les calculs ;
--small       grilles réduites (30 lignes) et filtres réglés, pour un test rapide ;
--test-liens  ajoute 3 lignes fictives qui testent les contrôles « Même opération que ».
Sans option : le modèle vide (surgilog-modele.xlsx). Dépendance : openpyxl.
"""
import sys
import datetime as dtm
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
from openpyxl.worksheet.datavalidation import DataValidation
from openpyxl.formatting.rule import FormulaRule, CellIsRule
from openpyxl.chart import BarChart, Reference
from openpyxl.worksheet.hyperlink import Hyperlink
from openpyxl.comments import Comment
from openpyxl.utils import get_column_letter

OUT = sys.argv[1]
TEST = "--test" in sys.argv
SMALL = "--small" in sys.argv  # grilles réduites pour un aperçu PDF

# ---------------------------------------------------------------- style
NAVY, SLATE, LIGHT, GREY = "1F3A5F", "4F6D8F", "DCE8F5", "F1F4F8"
BORDER, TEXT, MUTED = "C9D3E0", "1F2933", "5F6B7A"
FONT = "Arial"


def fill(c):
    return PatternFill("solid", fgColor=c)


F_HDR = Font(name=FONT, size=10, bold=True, color="FFFFFF")
F_BODY = Font(name=FONT, size=10, color=TEXT)
F_MUTED = Font(name=FONT, size=10, color=MUTED)
F_TITLE = Font(name=FONT, size=16, bold=True, color=NAVY)
F_SUB = Font(name=FONT, size=10, italic=True, color=MUTED)
F_SECTION = Font(name=FONT, size=11, bold=True, color=NAVY)
F_KPI = Font(name=FONT, size=12, bold=True, color=NAVY)
F_BOLD = Font(name=FONT, size=10, bold=True, color=TEXT)
A_HDR = Alignment(horizontal="left", vertical="center", wrap_text=True)
A_TOP = Alignment(vertical="top", wrap_text=True)
A_MID = Alignment(vertical="center")
A_WRAPMID = Alignment(vertical="center", wrap_text=True)
THIN = Side(style="thin", color=BORDER)
B_BOTTOM = Border(bottom=THIN)
DATE_FMT = "dd/mm/yyyy"
DATE_FMT_HIDE0 = "dd/mm/yyyy;;"

R, G, FI, NO, CO, ST, P = ("'01 Registre opératoire'", "'02 Gestes techniques'", "'03 Fiches d’interventions'",
                           "'04 Notes et apprentissages'", "'05 Compétences'", "'06 Stages et services'",
                           "'09 Paramètres'")


def fx(s):
    """Remplace les raccourcis @R! @G! … par les vrais noms de feuilles."""
    for k, v in (("@R!", R), ("@G!", G), ("@F!", FI), ("@N!", NO), ("@C!", CO), ("@S!", ST), ("@P!", P)):
        s = s.replace(k, v + "!")
    return s


def width(ws, col, px):
    ws.column_dimensions[col].width = round((px - 5) / 7, 2)


# ---------------------------------------------------------------- listes
LEVELS = ["Observation", "Assistance", "Participation à certains gestes",
          "Réalisation sous supervision directe", "Réalisation sous supervision indirecte",
          "Autonomie validée par l'encadreur"]
LEVEL_STYLE = [("F1F4F8", TEXT), ("DCE8F5", TEXT), ("BFD5EE", TEXT), ("93B8E0", TEXT),
               ("5B8FCB", "FFFFFF"), ("1F4E8C", "FFFFFF")]
COMP_LEVELS = ["Non abordé", "Connaissance théorique", "Observé", "Réalisé avec assistance",
               "Réalisé sous supervision", "Validé par l'encadreur"]
MAITRISE = ["Découverte", "En apprentissage", "Réalisé avec aide", "Réalisé seul sous supervision", "Maîtrisé"]
TYPES = ["Chirurgie ouverte", "Cœlioscopie", "Cœlioscopie convertie", "Endoscopie", "Petite chirurgie"]
URGENCE = ["Programmée", "Urgence"]
ANESTH = ["Générale", "Rachianesthésie", "Péridurale", "Bloc locorégional", "Locale", "Sédation"]
STATUTS = ["À réviser", "En cours", "Maîtrisé"]
# version 1.5 de l'app : finances (onglet 10 Finances, catégories en colonnes Y et Z de 09 Paramètres)
CAT_DEPENSES = ["Transport", "Repas", "Logement", "Matériel et tenue", "Livres et cours", "Frais académiques",
                "Téléphone et internet", "Santé", "Autre"]
CAT_RECUS = ["Après une intervention", "Indemnité de stage", "Bourse", "Salaire", "Aide ou cadeau", "Autre"]
SORTES_FIN = ["Dépense", "Reçu", "Payé pour moi"]
MONNAIES_FIN = ["CDF", "USD"]
PRECISIONS_FIN = ["Jour", "Mois", "Période"]
MOIS = ["Janvier", "Février", "Mars", "Avril", "Mai", "Juin", "Juillet", "Août", "Septembre",
        "Octobre", "Novembre", "Décembre"]
SPECIALITES = ["Chirurgie générale", "Chirurgie viscérale et digestive", "Urologie",
               "Gynécologie et obstétrique", "Orthopédie et traumatologie", "Chirurgie pédiatrique",
               "Chirurgie thoracique", "Chirurgie vasculaire", "Neurochirurgie",
               "ORL et chirurgie cervico-faciale", "Chirurgie plastique et brûlés"]
INTERVENTIONS = {
    "Chirurgie générale": ["Cure de hernie inguinale", "Cure de hernie ombilicale",
                           "Cure de hernie de la ligne blanche", "Cure d'éventration",
                           "Laparotomie exploratrice", "Thyroïdectomie", "Mastectomie",
                           "Tumorectomie du sein", "Exérèse de lipome", "Exérèse de kyste sébacé",
                           "Incision et drainage d'abcès", "Parage et suture de plaie",
                           "Débridement et nécrosectomie", "Biopsie ganglionnaire"],
    "Chirurgie viscérale et digestive": ["Appendicectomie", "Laparotomie pour péritonite",
                                         "Suture d'ulcère perforé", "Cholécystectomie",
                                         "Adhésiolyse pour occlusion", "Résection intestinale avec anastomose",
                                         "Colostomie", "Iléostomie", "Rétablissement de la continuité digestive",
                                         "Hémicolectomie droite", "Intervention de Hartmann", "Gastrostomie",
                                         "Gastro-entéro-anastomose", "Splénectomie", "Hémorroïdectomie",
                                         "Cure de fistule anale"],
    "Urologie": ["Circoncision", "Cure d'hydrocèle", "Adénomectomie prostatique",
                 "Cystostomie sus-pubienne", "Orchidopexie", "Orchidectomie"],
    "Gynécologie et obstétrique": ["Césarienne", "Hystérectomie", "Kystectomie ovarienne",
                                   "Salpingectomie pour grossesse extra-utérine", "Myomectomie"],
    "Orthopédie et traumatologie": ["Amputation de membre", "Ostéosynthèse",
                                    "Réduction de fracture sous anesthésie", "Pose de fixateur externe",
                                    "Parage de fracture ouverte", "Séquestrectomie"],
    "Chirurgie pédiatrique": ["Pyloromyotomie", "Désinvagination intestinale"],
    "Chirurgie thoracique": ["Drainage thoracique", "Thoracotomie"],
    "Chirurgie vasculaire": ["Création de fistule artério-veineuse"],
    "Neurochirurgie": ["Trépanation pour hématome", "Dérivation ventriculo-péritonéale"],
    "ORL et chirurgie cervico-faciale": ["Trachéotomie", "Amygdalectomie"],
    "Chirurgie plastique et brûlés": ["Greffe de peau mince", "Pansement de brûlé sous anesthésie"],
}
GESTES = ["Lavage chirurgical des mains", "Habillage et gantage stériles", "Installation du patient",
          "Antisepsie du champ opératoire", "Mise en place des champs stériles", "Incision cutanée",
          "Ouverture pariétale", "Exposition et écartement", "Dissection", "Hémostase (pince et ligature)",
          "Électrocoagulation", "Ligature vasculaire", "Exploration de la cavité abdominale", "Résection",
          "Anastomose digestive", "Confection de stomie", "Lavage péritonéal", "Mise en place d'un drain",
          "Fermeture aponévrotique", "Suture cutanée (points séparés)", "Surjet intradermique",
          "Nœuds chirurgicaux", "Pansement", "Pose de trocarts (cœlioscopie)",
          "Tenue de la caméra (cœlioscopie)", "Réduction de fracture", "Immobilisation plâtrée"]
COMPETENCES = [("Asepsie et antisepsie", "Bloc opératoire"), ("Préparation du patient", "Préopératoire"),
               ("Installation opératoire", "Préopératoire"), ("Manipulation des instruments", "Gestes de base"),
               ("Incision", "Gestes de base"), ("Dissection", "Gestes de base"), ("Hémostase", "Gestes de base"),
               ("Sutures", "Gestes de base"), ("Fermeture pariétale", "Gestes de base"),
               ("Nœuds chirurgicaux", "Gestes de base"), ("Pose d'un drain", "Gestes de base"),
               ("Surveillance postopératoire", "Postopératoire"),
               ("Rédaction du compte rendu opératoire", "Documentation")]

# ---------------------------------------------------------------- outils
LIST_ERR = ("Choisis une valeur dans la liste. Pour en ajouter une, complète d'abord "
            "la feuille 09 Paramètres.")


def dv_list(ws, rng, src, prompt=None, strict=True):
    dv = DataValidation(type="list", formula1=src, allow_blank=True, showErrorMessage=True,
                        errorStyle="stop" if strict else "warning", errorTitle="Valeur non prévue",
                        error=LIST_ERR)
    if prompt:
        dv.prompt, dv.promptTitle, dv.showInputMessage = prompt, "Aide", True
    ws.add_data_validation(dv)
    dv.add(rng)


def dv_date(ws, rng):
    dv = DataValidation(type="date", operator="greaterThan", formula1="36526", allow_blank=True,
                        showErrorMessage=True, errorStyle="stop", errorTitle="Date attendue",
                        error="Saisis une date au format jj/mm/aaaa.")
    ws.add_data_validation(dv)
    dv.add(rng)


def dv_whole(ws, rng, lo, hi, msg):
    dv = DataValidation(type="whole", operator="between", formula1=str(lo), formula2=str(hi),
                        allow_blank=True, showErrorMessage=True, errorStyle="stop",
                        errorTitle="Nombre attendu", error=msg)
    ws.add_data_validation(dv)
    dv.add(rng)


def pref(col, n=1000):
    """Plage d'une liste de 09 Paramètres pour un menu déroulant."""
    return f"{P}!${col}$2:${col}${n}"


def cf_eq(ws, rng, text, bg=None, fg=None, bold=False):
    kw = {}
    if bg:
        kw["fill"] = fill(bg)
    if fg or bold:
        kw["font"] = Font(color=fg or TEXT, bold=bold)
    ws.conditional_formatting.add(rng, CellIsRule(operator="equal", formula=['"%s"' % text], **kw))


def cf_formula(ws, rng, formula, bg=None, fg=None, bold=False):
    kw = {}
    if bg:
        kw["fill"] = fill(bg)
    if fg or bold:
        kw["font"] = Font(color=fg or TEXT, bold=bold)
    ws.conditional_formatting.add(rng, FormulaRule(formula=[formula], **kw))


def data_sheet(ws, cols, nrows, prefix, digits, freeze="B2"):
    """cols : liste de (lettre, titre ou None si formule, largeur px, type).
    type : 'id', 'text', 'long', 'date', 'num', 'calc', 'calcdate'."""
    ws.sheet_view.zoomScale = 100
    for letter, title, px, kind in cols:
        width(ws, letter, px)
        h = ws[f"{letter}1"]
        if title is not None:
            h.value = title
        h.font, h.alignment = F_HDR, A_HDR
        h.fill = fill(SLATE if kind.startswith("calc") else NAVY)
    ws.row_dimensions[1].height = 34
    last = nrows + 1
    for r in range(2, last + 1):
        ws.cell(r, 1, f"{prefix}{r - 1:0{digits}d}")
    for letter, title, px, kind in cols:
        for r in range(2, last + 1):
            c = ws[f"{letter}{r}"]
            if kind == "id":
                c.font, c.fill = F_MUTED, fill(GREY)
            elif kind == "date":
                c.number_format = DATE_FMT
            elif kind == "long":
                c.alignment = A_TOP
            elif kind == "calc":
                c.fill, c.font = fill(GREY), F_BODY
            elif kind == "calcdate":
                c.fill, c.font, c.number_format = fill(GREY), F_BODY, DATE_FMT_HIDE0
    ws.freeze_panes = freeze
    ws.auto_filter.ref = f"A1:{cols[-1][0]}{last}"


# ---------------------------------------------------------------- classeur
wb = Workbook()
wb._named_styles["Normal"].font = Font(name=FONT, size=10)
ws0 = wb.active
ws0.title = "00 Tableau de bord"
ws1 = wb.create_sheet("01 Registre opératoire")
ws2 = wb.create_sheet("02 Gestes techniques")
ws3 = wb.create_sheet("03 Fiches d’interventions")
ws4 = wb.create_sheet("04 Notes et apprentissages")
ws5 = wb.create_sheet("05 Compétences")
ws6 = wb.create_sheet("06 Stages et services")
ws7 = wb.create_sheet("07 Inventaire chirurgical")
ws8 = wb.create_sheet("08 Bilan et rapports")
ws9 = wb.create_sheet("09 Paramètres")
ws10 = wb.create_sheet("10 Finances")  # ajouté en version 1.5 de l'app, après les autres pour ne rien décaler
TAB_SAISIE, TAB_CONSULT, TAB_REGLAGE = NAVY, "8DB4E2", "9AA3AD"  # à remplir / à consulter / réglages
for ws, color in ((ws0, TAB_CONSULT), (ws1, TAB_SAISIE), (ws2, TAB_SAISIE), (ws3, TAB_SAISIE),
                  (ws4, TAB_SAISIE), (ws5, TAB_SAISIE), (ws6, TAB_REGLAGE), (ws7, TAB_CONSULT),
                  (ws8, TAB_CONSULT), (ws9, TAB_REGLAGE), (ws10, TAB_SAISIE)):
    ws.sheet_properties.tabColor = color

# ================================================================ 09 Paramètres
ws = ws9
pcols = [("A", "Établissements", 190), ("B", "Services", 170), ("C", "Encadreurs", 190),
         ("D", "Spécialités", 230), ("E", "Interventions", 260), ("F", "Spécialité de l'intervention", 230),
         ("G", "Objectif (nombre à réaliser)", 110), ("H", "Gestes techniques", 240),
         ("I", "Compétences", 240), ("J", "Catégorie de compétence", 160),
         ("K", "Types d'intervention", 160), ("L", "Urgence ou programmée", 140),
         ("M", "Niveaux de participation", 250), ("N", "Niveaux de maîtrise", 200),
         ("O", "Types d'anesthésie", 150), ("P", "Niveaux de compétence", 190),
         ("Q", "Statuts des notes", 120), ("R", "Mois", 100), ("S", None, 18),
         ("T", "Réglages", 320), ("U", "Valeur", 110), ("V", None, 18),
         ("W", "Années (automatique)", 120), ("X", "Interventions enregistrées (automatique)", 380),
         # ajoutées en version 1.5 de l'app (finances), après les colonnes automatiques
         ("Y", "Catégories de dépenses", 190), ("Z", "Catégories d’argent reçu", 190),
         # ajoutée en version 1.7 : commune de chaque établissement (même ligne que la colonne A)
         ("AA", "Commune de l'établissement", 190)]
for letter, title, px in pcols:
    width(ws, letter, px)
    if title:
        h = ws[f"{letter}1"]
        h.value, h.font, h.alignment = title, F_HDR, A_HDR
        h.fill = fill(SLATE if letter in "WX" else NAVY)
ws.row_dimensions[1].height = 34
ws.freeze_panes = "A2"


def put_col(letter, values, start=2):
    for i, v in enumerate(values):
        ws[f"{letter}{start + i}"] = v


put_col("D", SPECIALITES)
iv_names, iv_specs = [], []
for spec in SPECIALITES:
    for name in INTERVENTIONS.get(spec, []):
        iv_names.append(name)
        iv_specs.append(spec)
put_col("E", iv_names)
put_col("F", iv_specs)
put_col("H", GESTES)
put_col("I", [c for c, _ in COMPETENCES])
put_col("J", [k for _, k in COMPETENCES])
put_col("K", TYPES)
put_col("L", URGENCE)
put_col("M", LEVELS)
put_col("N", MAITRISE)
put_col("O", ANESTH)
put_col("P", COMP_LEVELS)
put_col("Q", STATUTS)
put_col("R", MOIS)
put_col("Y", CAT_DEPENSES)
put_col("Z", CAT_RECUS)
ws["T2"], ws["U2"] = "Date de début de formation", dtm.date(2026, 1, 1)
ws["U2"].number_format = DATE_FMT
ws["U2"].fill = fill("FFFFFF")
ws["T2"].font = F_BOLD
guide = ["Mode d'emploi",
         "Ajoute un élément à la fin d'une liste : il apparaît aussitôt dans les menus déroulants.",
         "Donne une spécialité à chaque intervention (colonne F) : le registre la reprend tout seul.",
         "Objectif : nombre d'interventions à réaliser sous supervision ou en autonomie. Facultatif.",
         "Ne renomme ni ne déplace les niveaux de participation et les niveaux de compétence : "
         "les calculs s'appuient sur eux.",
         "Pour retirer un élément déjà utilisé dans le registre, corrige d'abord les lignes concernées.",
         "Les colonnes W et X sont calculées automatiquement : ne les modifie pas.",
         "Colonnes Y et Z : catégories de l'onglet 10 Finances (dépenses, argent reçu).",
         "Colonne AA : commune de chaque établissement, sur la même ligne que lui (facultatif)."]
for i, line in enumerate(guide):
    c = ws[f"T{4 + i}"]
    c.value = line
    c.font = F_SECTION if i == 0 else F_BODY
    c.alignment = A_WRAPMID
    ws.merge_cells(f"T{4 + i}:U{4 + i}")
    if i:
        ws.row_dimensions[4 + i].height = 30
ws["W2"] = fx('=ARRAYFORMULA(SORT(UNIQUE({YEAR(TODAY());IFERROR(FILTER(YEAR(@R!B:B),ISNUMBER(@R!B:B)),'
              'YEAR(TODAY()))})))')
ws["X2"] = fx('=IFERROR(ARRAYFORMULA(INDEX(SORT(FILTER({@R!A:A&" · "&TEXT(@R!B:B,"dd/mm/yyyy")&" · "&@R!C:C,'
              'IF(ISNUMBER(@R!B:B),@R!B:B,0)},@R!C:C<>"",ROW(@R!A:A)>1),2,FALSE,1,FALSE),0,1)),"")')
for r in range(2, 101):
    ws[f"W{r}"].fill = fill(GREY)
for r in range(2, 32 if SMALL else 5002):
    ws[f"X{r}"].fill = fill(GREY)
dv_list(ws, "F2:F1000", pref("D", 100))
dv_whole(ws, "G2:G1000", 0, 100000, "Saisis un nombre entier (0 ou plus).")
dv_date(ws, "U2")

# ================================================================ 01 Registre
ws = ws1
cols1 = [("A", "ID intervention", 105, "id"), ("B", "Date", 92, "date"),
         ("C", "Nom de l'intervention", 220, "text"), ("D", "Niveau de participation", 200, "text"),
         ("E", "Urgence ou programmée", 110, "text"), ("F", "Type d'intervention", 135, "text"),
         ("G", "Chirurgien encadreur", 170, "text"), ("H", "Établissement", 170, "text"),
         ("I", "Service", 150, "text"), ("J", "Type d'anesthésie", 135, "text"),
         ("K", "Durée (min)", 75, "num"), ("L", "Diagnostic ou indication", 240, "long"),
         ("M", "Difficultés rencontrées", 240, "long"), ("N", "Résultat et observations", 240, "long"),
         ("O", "Même opération que (facultatif)", 230, "text"),
         ("P", None, 190, "calc"), ("Q", None, 90, "calc"), ("R", None, 100, "calc"),
         ("S", None, 90, "calc"), ("T", None, 230, "calc"),
         # ajoutées en version 1.4 de l'app, après les colonnes calculées pour ne rien décaler
         ("U", "Traitement peropératoire", 240, "long"), ("V", "Traitement postopératoire", 240, "long")]
NR = 30 if SMALL else 5000
data_sheet(ws, cols1, NR, "INT-", 6)
ws["P1"] = fx('=ARRAYFORMULA(IF(ROW(C:C)=1,"Spécialité",IF(C:C="",,IFERROR(VLOOKUP(C:C,FILTER(@P!E:F,'
              '@P!F:F<>"",ROW(@P!F:F)>1),2,FALSE),"Non classée"))))')
ws["Q1"] = fx('=ARRAYFORMULA(LET(dates,B:B,stages,IFERROR(SORT(FILTER({@S!F:F,IF(ISNUMBER(@S!G:G),@S!G:G,'
              'DATE(2999,12,31)),@S!A:A},ISNUMBER(@S!F:F)),1,TRUE),{0,0,""}),IF(ROW(dates)=1,"Stage",'
              'IF(ISNUMBER(dates),IF(IFERROR(VLOOKUP(dates,stages,2,TRUE),0)>=dates,'
              'IFERROR(VLOOKUP(dates,stages,3,TRUE),"Hors stage"),"Hors stage"),))))')
ws["R1"] = fx('=ARRAYFORMULA(LET(dates,B:B,debut,@P!U2,IF(ROW(dates)=1,"Année de formation",'
              'IF(ISNUMBER(dates)*ISNUMBER(debut),IF(dates<debut,"Avant formation",'
              '"A"&(DATEDIF(debut,dates,"Y")+1)),))))')
ws["S1"] = fx('=ARRAYFORMULA(IF(ROW(C:C)=1,"Fiche détaillée",IF(C:C="",,IFERROR(VLOOKUP(C:C,'
              'FILTER({@F!B:B,@F!A:A},@F!B:B<>"",ROW(@F!B:B)>1),2,FALSE),""))))')
ws["T1"] = fx('=ARRAYFORMULA(LET(rempli,LEN(B:B&C:C&D:D&E:E&F:F&G:G&H:H&I:I&J:J&K:K&L:L&M:M&N:N&O:O&U:U&V:V)>0,'
              'manque,IF(B:B="","date, ","")&IF(C:C="","intervention, ","")&IF(D:D="","niveau, ",""),'
              'cle,B:B&"|"&C:C&"|"&D:D&"|"&L:L,'
              'groupes,IFERROR(QUERY(FILTER(cle,C:C<>"",ROW(C:C)>1),'
              '"select Col1, count(Col1) group by Col1 label count(Col1) \'\'",0),{"§",0}),'
              'doublons,IFERROR(FILTER(INDEX(groupes,0,1),INDEX(groupes,0,2)>1),{"§"}),'
              'lien,LEFT(O:O,10),reg,SORT(FILTER({A:A,B:B},C:C<>"",ROW(A:A)>1),1,TRUE),'
              'trouve,IFERROR(VLOOKUP(lien,reg,1,TRUE),""),date1,IFERROR(VLOOKUP(lien,reg,2,TRUE),""),'
              'pblien,IF(O:O="","",IF(trouve<>lien,"lien introuvable",IF(lien=A:A,"lien vers la même ligne",'
              'IF(date1<>B:B,"date différente de la 1re ligne",IF(K:K<>"","durée à mettre sur la 1re ligne",""))))),'
              'IF(ROW(B:B)=1,"Contrôle",IF(rempli,IF(manque<>"","À compléter : "&REGEXREPLACE(manque,", $",""),'
              'IF(B:B>TODAY()+1,"Date future",IF(pblien<>"","À vérifier : "&pblien,'
              'IF(ISNUMBER(MATCH(cle,doublons,0)),"Doublon possible","OK")))),))))')
L1 = NR + 1
dv_date(ws, f"B2:B{L1}")
dv_list(ws, f"C2:C{L1}", pref("E"), "Choisis l'intervention. Pour en ajouter une : 09 Paramètres, colonne Interventions.")
dv_list(ws, f"D2:D{L1}", pref("M", 7), "Niveau de participation à cette intervention.")
dv_list(ws, f"E2:E{L1}", pref("L", 20))
dv_list(ws, f"F2:F{L1}", pref("K", 50))
dv_list(ws, f"G2:G{L1}", pref("C", 500))
dv_list(ws, f"H2:H{L1}", pref("A", 500))
dv_list(ws, f"I2:I{L1}", pref("B", 500))
dv_list(ws, f"J2:J{L1}", pref("O", 50))
dv_whole(ws, f"K2:K{L1}", 0, 1440, "Durée en minutes, de 0 à 1440.")
dv_list(ws, f"O2:O{L1}", f"{P}!$X$2:$X$5001",
        "Seulement si plusieurs interventions ont été faites dans la même opération : sur la 2e ligne, "
        "choisis la 1re (les plus récentes en haut). Mets la durée sur la 1re ligne seulement.")
for lvl, (bg, fg) in zip(LEVELS, LEVEL_STYLE):
    cf_eq(ws, f"D2:D{L1}", lvl, bg, fg, bold=(fg == "FFFFFF"))
cf_eq(ws, f"T2:T{L1}", "OK", fg="2E7D32")
cf_formula(ws, f"T2:T{L1}", 'LEFT($T2,11)="À compléter"', "FDE7D3", "9A4B00")
cf_formula(ws, f"T2:T{L1}", 'LEFT($T2,10)="À vérifier"', "FDE7D3", "9A4B00")
cf_eq(ws, f"T2:T{L1}", "Doublon possible", "FFF2CC", "7A5B00")
cf_eq(ws, f"T2:T{L1}", "Date future", "FDE7D3", "9A4B00")
cf_eq(ws, f"Q2:Q{L1}", "Hors stage", fg=MUTED)
cf_formula(ws, f"B2:D{L1}", 'AND(LEN($B2&$C2&$D2&$E2&$F2&$G2&$H2&$I2&$J2&$K2&$L2&$M2&$N2&$O2&$U2&$V2)>0,B2="")', "FBE3E3")
ws["O1"].comment = Comment(
    "Facultatif. Quand tu as fait plusieurs interventions dans la même opération : une ligne par intervention, "
    "et sur la 2e ligne (et les suivantes) choisis ici la 1re. Mets la durée sur la 1re ligne seulement.",
    "SURGILOG", width=320, height=110)
cf_formula(ws, f"A2:A{L1}", f"COUNTIF($A$2:$A${L1},$A2)>1", "F8D7DA", "8A1C1C", bold=True)
ws["U1"].comment = Comment(
    "Facultatif : un traitement particulier pendant l'intervention (U) ou après (V), "
    "par exemple une antibioprophylaxie. Pas de nom ni de numéro de patient.",
    "SURGILOG", width=320, height=90)

# colonnes facultatives repliées (bouton + au-dessus des en-têtes) : urgence, type ; anesthésie à résultat
for col in "EFJKLMN":
    ws1.column_dimensions[col].outlineLevel = 1
    ws1.column_dimensions[col].hidden = True
for col in "GO":
    ws1.column_dimensions[col].collapsed = True
ws1.column_dimensions.max_outline = 1  # écrit outlineLevelCol="1"

# ================================================================ 02 Gestes
ws = ws2
cols2 = [("A", "ID geste", 105, "id"), ("B", "ID intervention", 320, "text"),
         ("C", "Geste technique", 230, "text"), ("D", "Niveau de participation", 200, "text"),
         ("E", "Nombre de répétitions", 95, "num"), ("F", "Niveau de maîtrise", 180, "text"),
         ("G", "Encadreur", 170, "text"), ("H", "Commentaires", 250, "long"),
         ("I", None, 92, "calcdate"), ("J", None, 190, "calc"), ("K", None, 220, "calc"),
         ("L", None, 200, "calc")]
NG = 30 if SMALL else 20000
data_sheet(ws, cols2, NG, "GES-", 6)


def lookup_reg(header, col):
    return fx('=ARRAYFORMULA(LET(cle,LEFT(B:B,10),reg,SORT(FILTER({@R!A:A,' + col + '},@R!C:C<>"",'
              'ROW(@R!A:A)>1),1,TRUE),trouve,IFERROR(VLOOKUP(cle,reg,1,TRUE),""),IF(ROW(B:B)=1,"' + header +
              '",IF((cle<>"")*(trouve=cle),IFERROR(VLOOKUP(cle,reg,2,TRUE),""),))))')


ws["I1"] = lookup_reg("Date", "@R!B:B")
ws["J1"] = lookup_reg("Spécialité", "@R!P:P")
ws["K1"] = lookup_reg("Intervention concernée", "@R!C:C")
ws["L1"] = fx('=ARRAYFORMULA(LET(rempli,LEN(B:B&C:C&D:D&E:E&F:F&G:G&H:H)>0,manque,IF(B:B="","intervention, ","")'
              '&IF(C:C="","geste, ","")&IF(D:D="","niveau, ",""),IF(ROW(B:B)=1,"Contrôle",IF(rempli,'
              'IF(manque<>"","À compléter : "&REGEXREPLACE(manque,", $",""),IF(K:K="","Intervention introuvable",'
              '"OK")),))))')
L2 = NG + 1
dv_list(ws, f"B2:B{L2}", f"{P}!$X$2:$X$5001",
        "Choisis l'intervention (les plus récentes en haut). Elle doit d'abord exister dans 01 Registre opératoire.")
dv_list(ws, f"C2:C{L2}", pref("H"))
dv_list(ws, f"D2:D{L2}", pref("M", 7))
dv_whole(ws, f"E2:E{L2}", 1, 999, "Nombre entier de 1 à 999. Vide = 1.")
dv_list(ws, f"F2:F{L2}", pref("N", 30))
dv_list(ws, f"G2:G{L2}", pref("C", 500))
for lvl, (bg, fg) in zip(LEVELS, LEVEL_STYLE):
    cf_eq(ws, f"D2:D{L2}", lvl, bg, fg, bold=(fg == "FFFFFF"))
cf_eq(ws, f"L2:L{L2}", "OK", fg="2E7D32")
cf_formula(ws, f"L2:L{L2}", 'LEFT($L2,11)="À compléter"', "FDE7D3", "9A4B00")
cf_eq(ws, f"L2:L{L2}", "Intervention introuvable", "F8D7DA", "8A1C1C")
cf_formula(ws, f"B2:D{L2}", 'AND(LEN($B2&$C2&$D2&$E2&$F2&$G2&$H2)>0,B2="")', "FBE3E3")
cf_formula(ws, f"A2:A{L2}", f"COUNTIF($A$2:$A${L2},$A2)>1", "F8D7DA", "8A1C1C", bold=True)

# ================================================================ 03 Fiches
ws = ws3
fiche_fields = ["Définition", "Indications", "Contre-indications", "Anatomie concernée", "Bilan préopératoire",
                "Préparation du patient", "Installation et positionnement", "Matériel et instruments",
                "Étapes opératoires", "Gestes techniques importants", "Complications possibles",
                "Surveillance postopératoire", "Points essentiels à retenir", "Références bibliographiques"]
cols3 = [("A", "ID fiche", 85, "id"), ("B", "Nom de l'intervention", 220, "text")]
for i, f in enumerate(fiche_fields):
    cols3.append((get_column_letter(3 + i), f, 260, "long"))
cols3 += [("Q", None, 190, "calc"), ("R", None, 110, "calc"),
          # ajoutée en version 1.4 de l'app, après les colonnes calculées pour ne rien décaler
          ("S", "Règles d’or", 260, "long")]
NF = 20 if SMALL else 500
data_sheet(ws, cols3, NF, "FIC-", 3)
ws["Q1"] = fx('=ARRAYFORMULA(IF(ROW(B:B)=1,"Spécialité",IF(B:B="",,IFERROR(VLOOKUP(B:B,FILTER(@P!E:F,'
              '@P!F:F<>"",ROW(@P!F:F)>1),2,FALSE),"Non classée"))))')
ws["R1"] = fx('=ARRAYFORMULA(LET(grp,IFERROR(QUERY(FILTER(@R!C:C,@R!C:C<>"",ROW(@R!C:C)>1),'
              '"select Col1, count(Col1) group by Col1 label count(Col1) \'\'",0),{"§",0}),'
              'IF(ROW(B:B)=1,"Interventions enregistrées",IF(B:B="",,IFERROR(VLOOKUP(B:B,grp,2,FALSE),0)))))')
dv_list(ws, f"B2:B{NF + 1}", pref("E"), "Choisis l'intervention décrite par cette fiche.")
cf_formula(ws, f"A2:A{NF + 1}", f"COUNTIF($A$2:$A${NF + 1},$A2)>1", "F8D7DA", "8A1C1C", bold=True)
cf_formula(ws, f"B2:B{NF + 1}", f"AND($B2<>\"\",COUNTIF($B$2:$B${NF + 1},$B2)>1)", "FFF2CC", "7A5B00")
ws["S1"].comment = Comment(
    "Facultatif : ce que tu veux te rappeler à chaque fois que tu fais cette intervention. "
    "L'app les affiche quand tu choisis l'intervention. Pas de nom ni de numéro de patient.",
    "SURGILOG", width=320, height=100)

# ================================================================ 04 Notes
ws = ws4
cols4 = [("A", "ID note", 95, "id"), ("B", "Date", 92, "date"), ("C", "Sujet", 230, "text"),
         ("D", "Spécialité", 190, "text"), ("E", "ID intervention (facultatif)", 300, "text"),
         ("F", "Ce que j'ai appris", 280, "long"), ("G", "Questions à approfondir", 240, "long"),
         ("H", "Points à réviser", 240, "long"), ("I", "Références bibliographiques", 230, "long"),
         ("J", "Statut", 100, "text"), ("K", None, 220, "calc")]
NN = 20 if SMALL else 5000
data_sheet(ws, cols4, NN, "NOT-", 5)
ws["K1"] = fx('=ARRAYFORMULA(LET(cle,LEFT(E:E,10),reg,SORT(FILTER({@R!A:A,@R!C:C},@R!C:C<>"",ROW(@R!A:A)>1),1,TRUE),'
              'trouve,IFERROR(VLOOKUP(cle,reg,1,TRUE),""),IF(ROW(E:E)=1,"Intervention associée",IF(cle="",,'
              'IF(trouve=cle,IFERROR(VLOOKUP(cle,reg,2,TRUE),""),"Intervention introuvable")))))')
L4 = NN + 1
dv_date(ws, f"B2:B{L4}")
dv_list(ws, f"D2:D{L4}", pref("D", 100))
dv_list(ws, f"E2:E{L4}", f"{P}!$X$2:$X$5001", "Facultatif : relie la note à une intervention du registre.")
dv_list(ws, f"J2:J{L4}", pref("Q", 20))
cf_eq(ws, f"J2:J{L4}", "À réviser", "FDE7D3", "9A4B00")
cf_eq(ws, f"J2:J{L4}", "En cours", "DCE8F5")
cf_eq(ws, f"J2:J{L4}", "Maîtrisé", "D7EFDF", "1E6B34")
cf_eq(ws, f"K2:K{L4}", "Intervention introuvable", "F8D7DA", "8A1C1C")
cf_formula(ws, f"B2:C{L4}", 'AND(LEN($B2&$C2&$D2&$E2&$F2&$G2&$H2&$I2&$J2)>0,B2="")', "FBE3E3")
cf_formula(ws, f"A2:A{L4}", f"COUNTIF($A$2:$A${L4},$A2)>1", "F8D7DA", "8A1C1C", bold=True)

# ================================================================ 05 Compétences
ws = ws5
cols5 = [("A", "ID évaluation", 105, "id"), ("B", "Compétence", 220, "text"), ("C", None, 150, "calc"),
         ("D", "Niveau", 190, "text"), ("E", "Date d'évaluation", 100, "date"),
         ("F", "Encadreur", 170, "text"), ("G", None, 180, "calc"), ("H", "Commentaires", 250, "long")]
NE = 20 if SMALL else 2000
data_sheet(ws, cols5, NE, "EVA-", 5)
ws["C1"] = fx('=ARRAYFORMULA(IF(ROW(B:B)=1,"Catégorie",IF(B:B="",,IFERROR(VLOOKUP(B:B,@P!I:J,2,FALSE),""))))')
ws["G1"] = fx('=ARRAYFORMULA(IF(ROW(B:B)=1,"Validation",IF(LEN(B:B&D:D&E:E&F:F)=0,,'
              'IF((B:B="")+(D:D="")+(ISNUMBER(E:E)=FALSE),"À compléter",IF(D:D=@P!P7,'
              'IF(F:F<>"","Validée","Validation incomplète"),IF(F:F="","Auto-évaluation",'
              '"Évaluation par l\'encadreur"))))))')
# bloc de synthèse : niveau actuel de chaque compétence
width(ws, "I", 22)
for letter, px in (("J", 230), ("K", 150), ("L", 190), ("M", 110), ("N", 170), ("O", 100)):
    width(ws, letter, px)
    ws[f"{letter}1"].font, ws[f"{letter}1"].fill, ws[f"{letter}1"].alignment = F_HDR, fill(SLATE), A_HDR
    for r in range(2, 302):
        c = ws[f"{letter}{r}"]
        c.fill, c.font = fill(GREY), F_BODY
        if letter in "MO":
            c.number_format = DATE_FMT_HIDE0
HDR5 = '{"Compétence","Catégorie","Niveau actuel","Dernière évaluation","Évaluée par","Validée le"}'
ws["J1"] = fx('=IFERROR(ARRAYFORMULA(LET(comp,FILTER(@P!I:I,@P!I:I<>"",ROW(@P!I:I)>1),'
              'categ,IFERROR(VLOOKUP(comp,@P!I:J,2,FALSE),""),'
              'jour,IFERROR(SORT(FILTER({B:B,D:D,E:E,IF(F:F="","Auto-évaluation",F:F)},B:B<>"",D:D<>"",'
              'ISNUMBER(E:E),G:G<>"Validation incomplète",G:G<>"À compléter"),3,FALSE),{"§","","",""}),'
              'vali,IFERROR(SORT(FILTER({B:B,E:E},G:G="Validée"),2,TRUE),{"§",""}),'
              '{"Compétence","Catégorie","Niveau actuel","Dernière évaluation","Évaluée par","Validée le";'
              'comp,categ,IFERROR(VLOOKUP(comp,jour,2,FALSE),@P!P2),IFERROR(VLOOKUP(comp,jour,3,FALSE),""),'
              'IFERROR(VLOOKUP(comp,jour,4,FALSE),""),IFERROR(VLOOKUP(comp,vali,2,FALSE),"")})),' + HDR5 + ')')
L5 = NE + 1
dv_list(ws, f"B2:B{L5}", pref("I", 500), "Choisis la compétence évaluée.")
dv_list(ws, f"D2:D{L5}", pref("P", 7),
        "« Validé par l'encadreur » ne compte comme validation que si l'encadreur et la date sont remplis.")
dv_date(ws, f"E2:E{L5}")
dv_list(ws, f"F2:F{L5}", pref("C", 500), "Laisse vide pour une auto-évaluation.")
for lvl, (bg, fg) in zip(COMP_LEVELS, LEVEL_STYLE):
    cf_eq(ws, f"D2:D{L5}", lvl, bg, fg, bold=(fg == "FFFFFF"))
    cf_eq(ws, "L2:L301", lvl, bg, fg, bold=(fg == "FFFFFF"))
cf_eq(ws, f"G2:G{L5}", "Validée", "D7EFDF", "1E6B34", bold=True)
cf_eq(ws, f"G2:G{L5}", "Validation incomplète", "FDE7D3", "9A4B00")
cf_eq(ws, f"G2:G{L5}", "À compléter", "FDE7D3", "9A4B00")
cf_eq(ws, f"G2:G{L5}", "Auto-évaluation", fg=MUTED)
cf_formula(ws, f"B2:B{L5}", 'AND(LEN($B2&$D2&$E2&$F2&$H2)>0,B2="")', "FBE3E3")
cf_formula(ws, f"D2:E{L5}", 'AND(LEN($B2&$D2&$E2&$F2&$H2)>0,D2="")', "FBE3E3")
cf_formula(ws, f"A2:A{L5}", f"COUNTIF($A$2:$A${L5},$A2)>1", "F8D7DA", "8A1C1C", bold=True)

# ================================================================ 06 Stages
ws = ws6
cols6 = [("A", "ID stage", 85, "id"), ("B", "Établissement", 180, "text"), ("C", "Service", 160, "text"),
         ("D", "Spécialité", 190, "text"), ("E", "Encadreur", 170, "text"), ("F", "Date de début", 95, "date"),
         ("G", "Date de fin", 95, "date"), ("H", "Objectifs du stage", 270, "long"),
         ("I", "Bilan personnel", 270, "long"), ("J", None, 100, "calc"), ("K", None, 125, "calc")]
NS = 10 if SMALL else 100
data_sheet(ws, cols6, NS, "STG-", 3)
ws["J1"] = fx('=ARRAYFORMULA(LET(grp,IFERROR(QUERY(FILTER(@R!Q:Q,@R!Q:Q<>"",ROW(@R!Q:Q)>1),'
              '"select Col1, count(Col1) group by Col1 label count(Col1) \'\'",0),{"§",0}),'
              'IF(ROW(A:A)=1,"Interventions",IF(ISNUMBER(F:F),IFERROR(VLOOKUP(A:A,grp,2,FALSE),0),))))')
ws["K1"] = fx('=ARRAYFORMULA(IF(ROW(A:A)=1,"Statut",IF(ISNUMBER(F:F),IF(ISNUMBER(G:G)*(G:G<F:F),'
              '"Dates à vérifier",IF(F:F>TODAY(),"À venir",IF(ISNUMBER(G:G)*(G:G<TODAY()),"Terminé","En cours"))),)))')
L6 = NS + 1
dv_list(ws, f"B2:B{L6}", pref("A", 500))
dv_list(ws, f"C2:C{L6}", pref("B", 500))
dv_list(ws, f"D2:D{L6}", pref("D", 100))
dv_list(ws, f"E2:E{L6}", pref("C", 500))
dv_date(ws, f"F2:G{L6}")
cf_eq(ws, f"K2:K{L6}", "En cours", "DCE8F5", NAVY, bold=True)
cf_eq(ws, f"K2:K{L6}", "À venir", "FFF2CC", "7A5B00")
cf_eq(ws, f"K2:K{L6}", "Terminé", fg=MUTED)
cf_eq(ws, f"K2:K{L6}", "Dates à vérifier", "F8D7DA", "8A1C1C")
cf_formula(ws, f"F2:F{L6}", 'AND(LEN($B2&$C2&$D2&$E2&$G2&$H2&$I2)>0,F2="")', "FBE3E3")


# ================================================================ rapports : outils
def title(ws, cell, text, merge):
    ws[cell] = text
    ws[cell].font = F_TITLE
    ws[cell].alignment = A_MID
    ws.merge_cells(merge)


def section(ws, row, first, last, text):
    c = ws[f"{first}{row}"]
    c.value, c.font, c.fill, c.alignment = text, F_SECTION, fill(LIGHT), A_MID
    for col in range(ord(first), ord(last) + 1):
        ws[f"{chr(col)}{row}"].fill = fill(LIGHT)
    ws.merge_cells(f"{first}{row}:{last}{row}")
    ws.row_dimensions[row].height = 22


def header(ws, row, first, labels):
    for i, lab in enumerate(labels):
        c = ws.cell(row, ord(first) - 64 + i)
        if lab is not None:
            c.value = lab
        c.font, c.fill, c.alignment = F_HDR, fill(NAVY), A_HDR
    ws.row_dimensions[row].height = 30


def body(ws, r1, r2, first, last, fmt=None):
    for r in range(r1, r2 + 1):
        for col in range(ord(first), ord(last) + 1):
            c = ws[f"{chr(col)}{r}"]
            c.border, c.font = B_BOTTOM, F_BODY
            if fmt and chr(col) in fmt:
                c.number_format = fmt[chr(col)]


def input_cell(c):
    c.fill = fill("FFFFFF")
    c.border = Border(top=Side(style="thin", color="7F9CC0"), bottom=Side(style="thin", color="7F9CC0"),
                      left=Side(style="thin", color="7F9CC0"), right=Side(style="thin", color="7F9CC0"))
    c.font = F_BOLD


REAL = "@P!$M$5:$M$7"  # niveaux comptés comme « réalisées »


def realisees(mois):
    """Interventions réalisées (supervision directe, indirecte, autonomie) du mois commençant en `mois`."""
    parts = [f'COUNTIFS(@R!$D:$D,@P!$M${k},@R!$B:$B,">="&{mois},@R!$B:$B,"<="&EOMONTH({mois},0))' for k in (5, 6, 7)]
    return "=" + "+".join(parts)

# ================================================================ 07 Inventaire
ws = ws7
ws.sheet_view.showGridLines = False
for letter, px in (("A", 250), ("B", 190), ("C", 100), ("D", 100), ("E", 100), ("F", 100), ("G", 100),
                   ("H", 100), ("I", 80), ("J", 90), ("K", 80), ("L", 95)):
    width(ws, letter, px)
title(ws, "A1", "Inventaire chirurgical", "A1:L1")
ws.row_dimensions[1].height = 32
ws["A2"] = ("Chaque ligne du registre compte pour une intervention, quel que soit le nombre de gestes "
            "enregistrés. Laisse un filtre vide pour tout afficher.")
ws["A2"].font, ws["A2"].alignment = F_SUB, A_WRAPMID
ws.merge_cells("A2:L2")
ws.row_dimensions[2].height = 30
section(ws, 4, "A", "B", "Filtres")
for i, (lab, src) in enumerate((("Spécialité", pref("D", 100)), ("Intervention", pref("E")),
                                ("Année", f"{P}!$W$2:$W$100"), ("Mois", pref("R", 13)),
                                ("Établissement", pref("A", 500)), ("Service", pref("B", 500)))):
    r = 5 + i
    ws[f"A{r}"] = lab
    ws[f"A{r}"].font, ws[f"A{r}"].border = F_BODY, B_BOTTOM
    input_cell(ws[f"B{r}"])
    dv_list(ws, f"B{r}", src)
ws["A11"], ws["B11"] = "Interventions retenues", "=I14"
ws["A11"].font, ws["B11"].font = F_BOLD, F_KPI
ws["B11"].alignment = Alignment(horizontal="left")
header(ws, 13, "A", ["Intervention", "Spécialité", None, None, None, None, None, None, "Total", "Réalisées",
                     "Objectif", "Progression"])
ws["C13"] = fx("=TRANSPOSE(@P!M2:M7)")
ws.row_dimensions[13].height = 44
ws["A14"] = "Total"
for col in "CDEFGHIJ":
    ws[f"{col}14"] = f"=SUM({col}15:{col}400)"
for col in "ABCDEFGHIJKL":
    c = ws[f"{col}14"]
    c.font, c.fill, c.border = F_BOLD, fill(LIGHT), B_BOTTOM
ws["A15"] = fx(
    '=IFERROR(QUERY(ARRAYFORMULA(LET(dates,@R!B:B,interv,@R!C:C,niv,@R!D:D,etab,@R!H:H,serv,@R!I:I,spec,@R!P:P,'
    'niveaux,@P!M2:M7,anneedt,IF(ISNUMBER(dates),YEAR(dates),0),moisdt,IF(ISNUMBER(dates),MONTH(dates),0),'
    'nummois,IFERROR(MATCH($B$8,@P!R2:R13,0),0),'
    'garder,(ROW(interv)>1)*(interv<>"")*(($B$5="")+(spec=$B$5))*(($B$6="")+(interv=$B$6))'
    '*(($B$7="")+(anneedt=$B$7))*(($B$8="")+(moisdt=nummois))*(($B$9="")+(etab=$B$9))*(($B$10="")+(serv=$B$10)),'
    'FILTER({interv,spec,(niv=INDEX(niveaux,1))*1,(niv=INDEX(niveaux,2))*1,(niv=INDEX(niveaux,3))*1,'
    '(niv=INDEX(niveaux,4))*1,(niv=INDEX(niveaux,5))*1,(niv=INDEX(niveaux,6))*1,(interv<>"")*1},garder>0))),'
    '"select Col1, Col2, sum(Col3), sum(Col4), sum(Col5), sum(Col6), sum(Col7), sum(Col8), sum(Col9) '
    'group by Col1, Col2 order by sum(Col9) desc, Col1 label sum(Col3) \'\', sum(Col4) \'\', sum(Col5) \'\', '
    'sum(Col6) \'\', sum(Col7) \'\', sum(Col8) \'\', sum(Col9) \'\'",0),'
    '"Aucune intervention ne correspond à ces filtres.")')
ws["J15"] = "=ARRAYFORMULA(IF(ISNUMBER(C15:C400),F15:F400+G15:G400+H15:H400,))"
ws["K15"] = fx('=ARRAYFORMULA(LET(obj,IFERROR(VLOOKUP(A15:A400,@P!E:G,3,FALSE),""),'
               'IF(ISNUMBER(C15:C400)*ISNUMBER(obj),IF(obj>0,obj,""),)))')
ws["L15"] = "=ARRAYFORMULA(IF(ISNUMBER(K15:K400),J15:J400/K15:K400,))"
body(ws, 15, 400, "A", "L", {"L": "0%"})
ws["L14"].number_format = "0%"
cf_formula(ws, "L15:L400", "AND(ISNUMBER($L15),$L15>=1)", "D7EFDF", "1E6B34", bold=True)
ws.freeze_panes = "B1"

# ================================================================ 08 Bilans
ws = ws8
ws.sheet_view.showGridLines = False
for letter, px in (("A", 300), ("B", 120), ("C", 150), ("D", 140), ("E", 160)):
    width(ws, letter, px)
title(ws, "A1", "Bilan de formation", "A1:E1")
ws.row_dimensions[1].height = 32
ws["A2"] = ("Choisis la période dans les cases encadrées. Export PDF : Fichier > Télécharger > PDF sur "
            "ordinateur (choisir « Feuille actuelle »), ou ⋮ > Partager et exporter > Enregistrer sous > PDF "
            "sur Android.")
ws["A2"].font, ws["A2"].alignment = F_SUB, A_WRAPMID
ws.merge_cells("A2:E2")
ws.row_dimensions[2].height = 44
section(ws, 4, "A", "E", "Période")
per = [("Type de période", "Mois"), ("Année (mois, trimestre, année)", 2026), ("Mois", "Décembre"),
       ("Trimestre", "T4"), ("Année de formation", "A1"), ("Du (dates libres)", None), ("Au (dates libres)", None)]
for i, (lab, val) in enumerate(per):
    r = 5 + i
    ws[f"A{r}"] = lab
    ws[f"A{r}"].font, ws[f"A{r}"].border = F_BODY, B_BOTTOM
    ws[f"B{r}"] = val
    input_cell(ws[f"B{r}"])
ws["B10"].number_format = ws["B11"].number_format = DATE_FMT
dv_list(ws, "B5", '"Mois,Trimestre,Année,Année de formation,Dates libres,Toute la formation"')
dv_list(ws, "B6", f"{P}!$W$2:$W$100")
dv_list(ws, "B7", pref("R", 13))
dv_list(ws, "B8", '"T1,T2,T3,T4"')
dv_list(ws, "B9", '"A1,A2,A3,A4,A5,A6,A7,A8,A9,A10"')
dv_date(ws, "B10:B11")
ws["A12"], ws["A13"] = "Début de la période (calculé)", "Fin de la période (calculé)"
ws["B12"] = fx('=IFERROR(SWITCH($B$5,"Mois",DATE($B$6,MATCH($B$7,@P!$R$2:$R$13,0),1),'
               '"Trimestre",DATE($B$6,3*VALUE(RIGHT($B$8,1))-2,1),"Année",DATE($B$6,1,1),'
               '"Année de formation",EDATE(@P!$U$2,12*(VALUE(MID($B$9,2,3))-1)),'
               '"Dates libres",IF(ISNUMBER($B$10),$B$10,0),'
               '"Toute la formation",IF(COUNT(@R!B:B)=0,@P!$U$2,MIN(@P!$U$2,MIN(@R!B:B)))),0)')
ws["B13"] = fx('=IFERROR(SWITCH($B$5,"Mois",EOMONTH($B$12,0),"Trimestre",EOMONTH($B$12,2),'
               '"Année",DATE($B$6,12,31),"Année de formation",EDATE($B$12,12)-1,'
               '"Dates libres",IF(ISNUMBER($B$11),$B$11,-1),"Toute la formation",MAX(TODAY(),MAX(@R!B:B))),-1)')
for r in (12, 13):
    ws[f"A{r}"].font, ws[f"A{r}"].border = F_MUTED, B_BOTTOM
    ws[f"B{r}"].number_format, ws[f"B{r}"].fill, ws[f"B{r}"].font = DATE_FMT_HIDE0, fill(GREY), F_BODY
ws["A15"] = ('=IF(($B$12>0)*($B$13>=$B$12),"Bilan du "&TEXT($B$12,"dd/mm/yyyy")&" au "&TEXT($B$13,"dd/mm/yyyy"),'
             '"Période incomplète : vérifie les choix ci-dessus.")')
ws["A15"].font = Font(name=FONT, size=13, bold=True, color=NAVY)
ws.merge_cells("A15:E15")
ws.row_dimensions[15].height = 24
PER = '"&$B$12,@R!B:B,"<="&$B$13'
section(ws, 17, "A", "E", "1. Synthèse")
header(ws, 18, "A", ["Indicateur", "Valeur", None, None, None])
synth = [
    ("Interventions enregistrées", fx('=COUNTIFS(@R!C:C,"<>",@R!B:B,">=' + PER + ')')),
    ("dont réalisées (supervision directe, indirecte ou autonomie)", "=SUM(B35:B37)"),
    ("Gestes techniques enregistrés", fx('=COUNTIFS(@G!C:C,"<>",@G!I:I,">="&$B$12,@G!I:I,"<="&$B$13)')),
    ("Répétitions de gestes (case vide = 1)", fx('=SUMIFS(@G!E:E,@G!C:C,"<>",@G!I:I,">="&$B$12,@G!I:I,"<="&$B$13)'
                                                 '+COUNTIFS(@G!C:C,"<>",@G!I:I,">="&$B$12,@G!I:I,"<="&$B$13,@G!E:E,"")')),
    ("Spécialités pratiquées", fx('=COUNTUNIQUEIFS(@R!P:P,@R!B:B,">=' + PER + ',@R!P:P,"<>Non classée")')),
    ("Établissements fréquentés", fx('=COUNTUNIQUEIFS(@R!H:H,@R!B:B,">=' + PER + ',@R!H:H,"<>")')),
    ("Temps opératoire cumulé (heures, une fois par opération)",
     fx('=SUMIFS(@R!K:K,@R!B:B,">=' + PER + ',@R!O:O,"")/60')),
    ("Notes rédigées", fx('=COUNTIFS(@N!B:B,">="&$B$12,@N!B:B,"<="&$B$13)')),
    ("Évaluations de compétences", fx('=COUNTIFS(@C!B:B,"<>",@C!E:E,">="&$B$12,@C!E:E,"<="&$B$13)')),
    ("Compétences validées par un encadreur", fx('=COUNTUNIQUEIFS(@C!B:B,@C!G:G,"Validée",@C!E:E,">="&$B$12,'
                                                 '@C!E:E,"<="&$B$13)')),
]
for i, (lab, f) in enumerate(synth):
    r = 19 + i
    ws[f"A{r}"], ws[f"B{r}"] = lab, f
body(ws, 19, 28, "A", "B")
ws["B25"].number_format = "0.0"
for r in range(19, 29):
    ws[f"B{r}"].font = F_BOLD
ws["C19"] = fx('=LET(n,COUNTIFS(@R!C:C,"<>",@R!O:O,"",@R!B:B,">=' + PER + '),'
               'IF(n=0,"","en "&n&IF(n=1," opération"," opérations")))')
ws["C19"].font = F_MUTED
section(ws, 30, "A", "E", "2. Par niveau de participation")
header(ws, 31, "A", ["Niveau", "Interventions", "Part", None, None])
ws["A32"] = fx("={@P!M2:M7}")
for r_ in range(32, 38):
    ws[f"B{r_}"] = fx(f'=COUNTIFS(@R!$D:$D,$A{r_},@R!$C:$C,"<>",@R!$B:$B,">="&$B$12,@R!$B:$B,"<="&$B$13)')
ws["C32"] = "=ARRAYFORMULA(IF($B$38=0,,B32:B37/$B$38))"
ws["A38"], ws["B38"], ws["C38"] = "Total", "=SUM(B32:B37)", "=IF($B$38=0,,SUM(C32:C37))"
body(ws, 32, 38, "A", "C", {"C": "0%"})
for col in "ABC":
    ws[f"{col}38"].font, ws[f"{col}38"].fill = F_BOLD, fill(LIGHT)
ws["A39"] = fx('=LET(n,COUNTIFS(@R!$D:$D,"",@R!$C:$C,"<>",@R!$B:$B,">="&$B$12,@R!$B:$B,"<="&$B$13),'
               'IF(n=0,"",n&IF(n=1," intervention sans niveau renseigné n\'est pas comptée ici.",'
               '" interventions sans niveau renseigné ne sont pas comptées ici.")))')
ws["A39"].font = F_SUB
section(ws, 40, "A", "E", None)
ws["A40"] = '="3. Mois par mois, année "&$B$6'
header(ws, 41, "A", ["Mois", "Interventions", "Réalisées", "Gestes", None])
ws["A42"] = "=DATE($B$6,1,1)"
for r in range(43, 54):
    ws[f"A{r}"] = f"=EDATE(A{r - 1},1)"
for r in range(42, 54):
    ws[f"B{r}"] = fx(f'=COUNTIFS(@R!$C:$C,"<>",@R!$B:$B,">="&$A{r},@R!$B:$B,"<="&EOMONTH($A{r},0))')
    ws[f"C{r}"] = fx(realisees(f'$A{r}'))
    ws[f"D{r}"] = fx(f'=COUNTIFS(@G!$C:$C,"<>",@G!$I:$I,">="&$A{r},@G!$I:$I,"<="&EOMONTH($A{r},0))')
ws["A54"] = "Total"
for col in "BCD":
    ws[f"{col}54"] = f"=SUM({col}42:{col}53)"
body(ws, 42, 54, "A", "D", {"A": "mmmm"})
for r in range(42, 54):
    ws[f"A{r}"].alignment = Alignment(horizontal="left")
for col in "ABCD":
    ws[f"{col}54"].font, ws[f"{col}54"].fill = F_BOLD, fill(LIGHT)


def breakdown(row0, label, group_expr, nmax, what):
    section(ws, row0, "A", "E", label)
    header(ws, row0 + 1, "A", [what, "Interventions", "Réalisées", "Part", None])
    first, last = row0 + 2, row0 + 1 + nmax
    ws[f"A{first}"] = fx(
        '=IFERROR(ARRAY_CONSTRAIN(QUERY(ARRAYFORMULA(LET(dates,@R!B:B,interv,@R!C:C,groupe,' + group_expr +
        ',niv,@R!D:D,FILTER({groupe,ISNUMBER(MATCH(niv,' + REAL + ',0))*1,(interv<>"")*1},ROW(interv)>1,'
        'interv<>"",ISNUMBER(dates),dates>=$B$12,dates<=$B$13))),"select Col1, sum(Col3), sum(Col2) '
        'group by Col1 order by sum(Col3) desc, Col1 label sum(Col3) \'\', sum(Col2) \'\'",0),'
        + str(nmax) + ',3),"Aucune intervention pendant la période.")')
    ws[f"D{first}"] = f"=ARRAYFORMULA(IF(ISNUMBER(B{first}:B{last}),IF($B$19=0,,B{first}:B{last}/$B$19),))"
    body(ws, first, last, "A", "D", {"D": "0%"})
    return last + 1


r = breakdown(56, "4. Par spécialité", "@R!P:P", 15, "Spécialité")
ws[f"A{r}"] = fx('=IF(COUNTUNIQUEIFS(@R!P:P,@R!B:B,">=' + PER + ')>15,'
                 '"Seules les 15 premières spécialités sont affichées.","")')
ws[f"A{r}"].font = F_SUB
r = breakdown(75, "5. Par établissement", 'IF(@R!H:H="","(non renseigné)",@R!H:H)', 10, "Établissement")
ws[f"A{r}"] = fx('=IF(COUNTUNIQUEIFS(@R!H:H,@R!B:B,">=' + PER + ')>10,'
                 '"Seuls les 10 premiers établissements sont affichés.","")')
ws[f"A{r}"].font = F_SUB
r = breakdown(89, "6. Par service", 'IF(@R!I:I="","(non renseigné)",@R!I:I)', 15, "Service")
ws[f"A{r}"] = fx('=IF(COUNTUNIQUEIFS(@R!I:I,@R!B:B,">=' + PER + ')>15,'
                 '"Seuls les 15 premiers services sont affichés.","")')
ws[f"A{r}"].font = F_SUB
section(ws, 108, "A", "E", "7. Compétences évaluées pendant la période")
header(ws, 109, "A", ["Compétence", "Date", "Niveau", "Encadreur", "Validation"])
ws["A110"] = fx('=IFERROR(SORT(ARRAYFORMULA(FILTER({@C!B:B,@C!E:E,@C!D:D,@C!F:F,@C!G:G},@C!B:B<>"",'
                'ISNUMBER(@C!E:E),@C!E:E>=$B$12,@C!E:E<=$B$13)),2,TRUE),"Aucune évaluation pendant la période.")')
body(ws, 110, 160, "A", "E", {"B": DATE_FMT})
ws.page_setup.orientation = "portrait"
ws.page_setup.fitToWidth = 1
ws.page_setup.fitToHeight = 0
ws.sheet_properties.pageSetUpPr.fitToPage = True

# ================================================================ 00 Tableau de bord
ws = ws0
ws.sheet_view.showGridLines = False
for letter, px in (("A", 16), ("B", 270), ("C", 100), ("D", 110), ("E", 16)):
    width(ws, letter, px)
title(ws, "B1", "SURGILOG – Carnet de formation chirurgicale", "B1:L1")
ws.row_dimensions[1].height = 34
ws["B2"] = ('="Situation au "&TEXT(TODAY(),"dd/mm/yyyy")&". Tous les chiffres sont calculés à partir des '
            'feuilles de saisie."')
ws["B2"].font = F_SUB
ws.merge_cells("B2:L2")

# ---- sommaire cliquable : un lien par onglet, regroupés comme les couleurs des onglets
SOMMAIRE = [
    ("Après chaque intervention", TAB_SAISIE, "FFFFFF", [
        (ws1, "Une ligne par intervention : date, intervention et niveau suffisent. Deux interventions dans "
              "la même opération : deux lignes, et sur la 2e, choisis la 1re dans « Même opération que ». "
              "Le bouton + au-dessus des en-têtes ouvre les colonnes facultatives."),
        (ws2, "Facultatif : les gestes que tu as faits pendant l'intervention."),
    ]),
    ("De temps en temps", TAB_SAISIE, "FFFFFF", [
        (ws4, "Ce que tu as appris : cours, lectures, conseils d'un encadreur."),
        (ws5, "Quand un encadreur évalue une de tes compétences."),
        (ws3, "Facultatif : ta bibliothèque de fiches techniques, une par intervention."),
        (ws10, "Facultatif : tes dépenses, l'argent reçu et ce qu'on paie pour toi (CDF et USD)."),
    ]),
    ("Une seule fois, au début", TAB_REGLAGE, "FFFFFF", [
        (ws9, "Tes hôpitaux, services et encadreurs : ils apparaîtront ensuite dans les menus."),
        (ws6, "Tes stages et leurs dates : chaque intervention est rattachée à son stage."),
    ]),
    ("Pour consulter, rien à écrire", TAB_CONSULT, NAVY, [
        (ws7, "Combien de fois tu as fait chaque intervention, et à quel niveau."),
        (ws8, "Le bilan d'une période (mois, année…), à exporter en PDF."),
    ]),
]
F_LINK = Font(name=FONT, size=10, bold=True, color="2E6DB4", underline="single")
section(ws, 4, "B", "L", "Par où commencer ?  Touche le nom d'un onglet pour l'ouvrir.")
row = 5
for label, bg, fg, items in SOMMAIRE:
    c = ws[f"B{row}"]
    c.value, c.font, c.fill, c.alignment = label, Font(name=FONT, size=10, bold=True, color=fg), fill(bg), A_MID
    ws.row_dimensions[row].height = 20
    row += 1
    for target, text in items:
        c = ws[f"B{row}"]
        c.value, c.font, c.alignment = target.title, F_LINK, A_MID
        c.hyperlink = Hyperlink(ref=f"B{row}", location=f"'{target.title}'!A1", display=target.title)
        d = ws[f"C{row}"]
        d.value, d.font, d.alignment = text, F_BODY, A_WRAPMID
        ws.merge_cells(f"C{row}:L{row}")
        for col in "BCDEFGHIJKL":
            ws[f"{col}{row}"].border = B_BOTTOM
        ws.row_dimensions[row].height = 44 if len(text) > 190 else (30 if len(text) > 95 else 20)
        row += 1
ws[f"B{row}"] = ("Règle : tu écris seulement dans les cellules blanches. Les cellules grises se calculent "
                 "toutes seules : n'y touche pas.")
ws[f"B{row}"].font, ws[f"B{row}"].alignment = F_BOLD, A_WRAPMID
ws.merge_cells(f"B{row}:L{row}")
ws.row_dimensions[row].height = 20
row += 1
ws[f"B{row}"] = ("Couleur des onglets, en bas de l'écran : bleu foncé = à remplir ; bleu clair = à consulter ; "
                 "gris = réglages, à remplir une fois.")
ws[f"B{row}"].font, ws[f"B{row}"].alignment = F_SUB, A_WRAPMID
ws.merge_cells(f"B{row}:L{row}")
ws.row_dimensions[row].height = 20
S = row + 2 - 4  # décalage du reste du tableau de bord (anciennement à partir de la ligne 4)


def o(n):
    return n + S


section(ws, o(4), "B", "D", "Indicateurs")
ws[f"B{o(5)}"], ws[f"C{o(5)}"] = "Interventions enregistrées", fx("=COUNTA(@R!C:C)-1")
ws[f"B{o(6)}"] = fx("={@P!M2:M7}")
for r_ in range(o(6), o(12)):
    ws[f"C{r_}"] = fx(f'=COUNTIFS(@R!$D:$D,$B{r_},@R!$C:$C,"<>")')
ws[f"D{o(6)}"] = f"=ARRAYFORMULA(IF($C${o(5)}=0,,C{o(6)}:C{o(11)}/$C${o(5)}))"
kpis = [
    (o(12), "Gestes techniques enregistrés", fx("=COUNTA(@G!C:C)-1"), None),
    (o(13), "Spécialités explorées", fx('=COUNTUNIQUEIFS(@R!P:P,@R!C:C,"<>",@R!A:A,"INT-*",@R!P:P,"<>Non classée")'),
     None),
    (o(14), "Compétences validées par un encadreur", fx("=COUNT(@C!O:O)"), fx('="sur "&(COUNTA(@C!J:J)-1)')),
    (o(15), "Interventions ce mois-ci", fx('=COUNTIFS(@R!C:C,"<>",@R!B:B,">="&(EOMONTH(TODAY(),-1)+1),'
                                           '@R!B:B,"<="&EOMONTH(TODAY(),0))'), None),
    (o(16), "Gestes ce mois-ci", fx('=COUNTIFS(@G!C:C,"<>",@G!I:I,">="&(EOMONTH(TODAY(),-1)+1),'
                                    '@G!I:I,"<="&EOMONTH(TODAY(),0))'), None),
]
for r_, lab, f, extra in kpis:
    ws[f"B{r_}"], ws[f"C{r_}"] = lab, f
    if extra:
        ws[f"D{r_}"] = extra
ws[f"D{o(5)}"] = fx('=LET(n,COUNTIFS(@R!C:C,"<>",@R!O:O,""),IF(n=0,"","en "&n&IF(n=1," opération"," opérations")))')
body(ws, o(5), o(16), "B", "D", {"D": "0%"})
for r_ in range(o(5), o(17)):
    ws[f"C{r_}"].font = F_KPI
    ws[f"D{r_}"].font = F_MUTED
ws[f"B{o(5)}"].font = F_BOLD
section(ws, o(18), "B", "D", "Contrôle des données")
controls = [
    (o(19), "Interventions à compléter ou à vérifier",
     fx('=COUNTIF(@R!T:T,"À compléter*")+COUNTIF(@R!T:T,"À vérifier*")')),
    (o(20), "Doublons possibles", fx('=COUNTIF(@R!T:T,"Doublon possible")')),
    (o(21), "Dates dans le futur", fx('=COUNTIF(@R!T:T,"Date future")')),
    (o(22), "Gestes à compléter ou sans intervention",
     fx('=COUNTIFS(@G!L:L,"<>OK",@G!L:L,"<>",@G!L:L,"<>Contrôle")')),
    (o(23), "Identifiants manquants ou en double",
     fx('=(COUNTA(@R!A:A)-COUNTUNIQUE(@R!A:A))+(COUNTA(@G!A:A)-COUNTUNIQUE(@G!A:A))'
        '+COUNTIFS(@R!C:C,"<>",@R!A:A,"")+COUNTIFS(@G!C:C,"<>",@G!A:A,"")')),
]
for r_, lab, f in controls:
    ws[f"B{r_}"], ws[f"C{r_}"] = lab, f
body(ws, o(19), o(23), "B", "D")
for r_ in range(o(19), o(24)):
    ws[f"C{r_}"].font = F_KPI
cf_formula(ws, f"C{o(19)}:C{o(23)}", f"C{o(19)}>0", "FDE7D3", "9A4B00", bold=True)
cf_formula(ws, f"C{o(19)}:C{o(23)}", f"C{o(19)}=0", fg="2E7D32", bold=True)
section(ws, o(25), "B", "D", "Répartition par spécialité")
header(ws, o(26), "B", ["Spécialité", "Interventions", "Part"])
ws[f"B{o(27)}"] = fx('=IFERROR(ARRAY_CONSTRAIN(QUERY(ARRAYFORMULA(FILTER(@R!P:P,@R!C:C<>"",ROW(@R!C:C)>1)),'
                     '"select Col1, count(Col1) group by Col1 order by count(Col1) desc, Col1 '
                     'label count(Col1) \'\'",0),12,2),"Aucune intervention enregistrée.")')
ws[f"D{o(27)}"] = (f"=ARRAYFORMULA(IF(ISNUMBER(C{o(27)}:C{o(38)}),IF($C${o(5)}=0,,"
                   f"C{o(27)}:C{o(38)}/$C${o(5)}),))")
body(ws, o(27), o(38), "B", "D", {"D": "0%"})
section(ws, o(40), "B", "D", "Évolution mensuelle (12 derniers mois)")
header(ws, o(41), "B", ["Mois", "Interventions", "Réalisées"])
ws[f"B{o(42)}"] = "=EDATE(EOMONTH(TODAY(),-1)+1,-11)"
for r in range(o(43), o(54)):
    ws[f"B{r}"] = f"=EDATE(B{r - 1},1)"
for r in range(o(42), o(54)):
    ws[f"C{r}"] = fx(f'=COUNTIFS(@R!$C:$C,"<>",@R!$B:$B,">="&$B{r},@R!$B:$B,"<="&EOMONTH($B{r},0))')
    ws[f"D{r}"] = fx(realisees(f'$B{r}'))
body(ws, o(42), o(53), "B", "D", {"B": "mmm yyyy"})
for r in range(o(42), o(54)):
    ws[f"B{r}"].alignment = Alignment(horizontal="left")
section(ws, o(55), "B", "D", "Dernières interventions")
header(ws, o(56), "B", ["Intervention", "Date", "Niveau"])
ws[f"B{o(57)}"] = fx('=IFERROR(ARRAY_CONSTRAIN(SORT(ARRAYFORMULA(FILTER({@R!C:C,@R!B:B,@R!D:D,@R!A:A},@R!C:C<>"",'
                     'ISNUMBER(@R!B:B))),2,FALSE,4,FALSE),10,3),"Aucune intervention enregistrée.")')
body(ws, o(57), o(66), "B", "D", {"C": DATE_FMT})
for r in range(o(57), o(67)):
    ws[f"D{r}"].alignment = A_WRAPMID
section(ws, o(68), "B", "D", "Progression des compétences (niveau actuel)")
header(ws, o(69), "B", ["Niveau", "Compétences", "Part"])
ws[f"B{o(70)}"] = fx("={@P!P2:P7}")
for r_ in range(o(70), o(76)):
    ws[f"C{r_}"] = fx(f"=COUNTIF(@C!$L:$L,$B{r_})")
ws[f"D{o(70)}"] = f"=ARRAYFORMULA(IF(SUM(C{o(70)}:C{o(75)})=0,,C{o(70)}:C{o(75)}/SUM(C{o(70)}:C{o(75)})))"
body(ws, o(70), o(75), "B", "D", {"D": "0%"})
ws[f"B{o(77)}"] = ("Légende des feuilles de saisie : en-tête bleu foncé et cellules blanches = à remplir ; "
                   "en-tête bleu-gris et cellules grises = calcul automatique, ne pas modifier.")
ws[f"B{o(77)}"].font, ws[f"B{o(77)}"].alignment = F_SUB, A_WRAPMID
ws.merge_cells(f"B{o(77)}:L{o(77)}")
ws.row_dimensions[o(77)].height = 30
DASH_ROW = o  # pour les vérifications


def chart(kind, ttl, cats, vals, anchor, w=16, h=7.2, horizontal=True):
    ch = BarChart()
    ch.type = "bar" if horizontal else "col"
    ch.title = ttl
    ch.add_data(vals, titles_from_data=False)
    ch.set_categories(cats)
    ch.legend = None
    ch.width, ch.height = w, h
    s = ch.series[0]
    s.graphicalProperties.solidFill = NAVY
    s.graphicalProperties.line.solidFill = NAVY
    ch.x_axis.delete = False
    ch.y_axis.delete = False
    ch.y_axis.majorGridlines = None
    if horizontal:
        ch.x_axis.scaling.orientation = "maxMin"
    ch.gapWidth = 60
    ws.add_chart(ch, anchor)


chart("bar", "Interventions par niveau de participation", Reference(ws, min_col=2, min_row=o(6), max_row=o(11)),
      Reference(ws, min_col=3, min_row=o(6), max_row=o(11)), f"F{o(4)}")
chart("bar", "Interventions par spécialité", Reference(ws, min_col=2, min_row=o(27), max_row=o(38)),
      Reference(ws, min_col=3, min_row=o(27), max_row=o(38)), f"F{o(25)}")
chart("col", "Interventions par mois", Reference(ws, min_col=2, min_row=o(42), max_row=o(53)),
      Reference(ws, min_col=3, min_row=o(42), max_row=o(53)), f"F{o(40)}", horizontal=False)

# ================================================================ 10 Finances
ws = ws10
cols10 = [("A", "ID finance", 95, "id"), ("B", "Date", 92, "date"), ("C", "Précision de la date", 110, "text"),
          ("D", "Jusqu’au (période)", 100, "date"), ("E", "Sorte", 120, "text"), ("F", "Montant", 100, "num"),
          ("G", "Monnaie", 80, "text"), ("H", "Montant approximatif", 105, "text"), ("I", "Catégorie", 180, "text"),
          ("J", "Personne", 170, "text"), ("K", "Intervention liée (facultatif)", 300, "text"),
          ("L", "Note", 270, "long"),
          # version 1.6 de l'app : la même ligne pour plusieurs interventions (montant compté une seule fois)
          ("M", "Autres interventions liées (une par ligne)", 300, "long"),
          # version 1.7 : centres choisis (vide : le centre est trouvé d'après le registre)
          ("N", "Centres choisis (vide : d’après le registre)", 260, "long")]
NFIN = 20 if SMALL else 5000
data_sheet(ws, cols10, NFIN, "FIN-", 5)
L10 = NFIN + 1
dv_date(ws, f"B2:B{L10}")
dv_date(ws, f"D2:D{L10}")
dv_list(ws, f"C2:C{L10}", '"%s"' % ",".join(PRECISIONS_FIN),
        "Jour (vide = jour) ; Mois : la date est le 1er du mois ; Période : de la date à « Jusqu’au ».")
dv_list(ws, f"E2:E{L10}", '"%s"' % ",".join(SORTES_FIN),
        "Payé pour moi : ce qu'un encadreur ou un autre a payé pour toi. Compté à part, pas dans le solde.")
dv_list(ws, f"G2:G{L10}", '"%s"' % ",".join(MONNAIES_FIN), "CDF sans centimes, USD avec. Jamais convertis.")
dv_list(ws, f"H2:H{L10}", '"Oui"', "Oui si le montant est une estimation.")
dv_list(ws, f"J2:J{L10}", pref("C", 500), strict=False)
dv_list(ws, f"K2:K{L10}", f"{P}!$X$2:$X$5001", "Facultatif : relie la ligne à une intervention du registre.")
dv = DataValidation(type="decimal", operator="greaterThan", formula1="0", allow_blank=True, showErrorMessage=True,
                    errorStyle="stop", errorTitle="Montant attendu", error="Saisis un montant plus grand que 0.")
ws.add_data_validation(dv)
dv.add(f"F2:F{L10}")
cf_eq(ws, f"E2:E{L10}", "Reçu", "D7EFDF", "1E6B34")
cf_eq(ws, f"E2:E{L10}", "Payé pour moi", "DCE8F5")
cf_formula(ws, f"B2:B{L10}", 'AND(LEN($C2&$D2&$E2&$F2&$G2&$H2&$I2&$J2&$K2&$L2&$M2&$N2)>0,B2="")', "FBE3E3")
cf_formula(ws, f"E2:G{L10}", 'AND(LEN($B2&$C2&$D2&$E2&$F2&$G2&$H2&$I2&$J2&$K2&$L2&$M2&$N2)>0,E2="")', "FBE3E3")
cf_formula(ws, f"D2:D{L10}", 'AND($C2="Période",D2="")', "FBE3E3")
cf_formula(ws, f"A2:A{L10}", f"COUNTIF($A$2:$A${L10},$A2)>1", "F8D7DA", "8A1C1C", bold=True)
ws["M1"].comment = Comment(
    "Facultatif : quand la même dépense (ou le même argent reçu) concerne plusieurs interventions, "
    "mets la 1re en K et les autres ici, une par ligne (copie l'étiquette INT-… de la colonne X de 09 Paramètres). "
    "Le montant n'est compté qu'une seule fois.",
    "SURGILOG", width=340, height=120)
ws["N1"].comment = Comment(
    "Facultatif : laisse vide, l'app trouve le centre d'après le registre (le jour, le mois ou les mois de la ligne, "
    "les interventions liées, sinon le stage). Pour le choisir toi-même : un établissement par ligne de la case, "
    "suivi si tu veux de « : montant » (par exemple « Hôpital A : 30000 »). Avec des montants, leur somme doit "
    "faire le montant de la ligne ; sans montants, il est partagé à parts égales.",
    "SURGILOG", width=360, height=150)

# ================================================================ données de test
if TEST:
    d = dtm.date
    ws9["A2"], ws9["B2"], ws9["C2"] = "TEST Hôpital A", "TEST Service 1", "TEST Dr Encadreur"
    ws9["AA2"] = "TEST Commune 1"
    gi = iv_names.index("Cure de hernie inguinale") + 2
    ws9[f"G{gi}"] = 20
    reg = [
        (d(2026, 11, 3), "Appendicectomie", "Observation", "Urgence", "Chirurgie ouverte", 60, "TEST appendicite aiguë"),
        (d(2026, 12, 2), "Cure de hernie inguinale", "Réalisation sous supervision directe", "Programmée",
         "Chirurgie ouverte", 75, "TEST hernie inguinale droite"),
        (d(2026, 12, 2), "Cure de hernie inguinale", "Réalisation sous supervision directe", "Programmée",
         "Chirurgie ouverte", 75, "TEST hernie inguinale droite"),
        (d(2026, 12, 5), "Cholécystectomie", None, "Programmée", "Cœlioscopie", None, "TEST lithiase vésiculaire"),
        (d(2027, 3, 1), "Appendicectomie", "Assistance", "Urgence", "Cœlioscopie", 50, "TEST date future"),
        (d(2026, 12, 8), "Laparotomie pour péritonite", "Autonomie validée par l'encadreur", "Urgence",
         "Chirurgie ouverte", 90, "TEST péritonite"),
        # même opération que INT-000006 (même date, sans durée) : OK
        (d(2026, 12, 8), "Kystectomie ovarienne", "Assistance", "Urgence", "Chirurgie ouverte", None,
         "TEST kyste ovarien", "INT-000006 · 08/12/2026 · Laparotomie pour péritonite"),
        # lien vers INT-000006 mais date différente et durée : « À vérifier »
        (d(2026, 12, 5), "Hystérectomie", "Observation", "Programmée", "Chirurgie ouverte", 30,
         "TEST fibrome utérin", "INT-000006 · 08/12/2026 · Laparotomie pour péritonite"),
    ]
    for i, (dt_, iv, lv, urg, typ, dur, diag, *lien) in enumerate(reg):
        r = 2 + i
        if lien:
            ws1[f"O{r}"] = lien[0]
        ws1[f"B{r}"], ws1[f"C{r}"], ws1[f"D{r}"], ws1[f"E{r}"], ws1[f"F{r}"] = dt_, iv, lv, urg, typ
        ws1[f"G{r}"], ws1[f"H{r}"], ws1[f"I{r}"] = "TEST Dr Encadreur", "TEST Hôpital A", "TEST Service 1"
        ws1[f"J{r}"], ws1[f"K{r}"], ws1[f"L{r}"] = "Générale", dur, diag
    ws1["U2"], ws1["V2"] = "TEST antibioprophylaxie", "TEST antalgiques 48 h"
    lab2 = "INT-000002 · 02/12/2026 · Cure de hernie inguinale"
    ges = [
        (lab2, "Incision cutanée", "Réalisation sous supervision directe", 1, "Réalisé avec aide"),
        (lab2, "Dissection", "Participation à certains gestes", 2, "En apprentissage"),
        (lab2, "Suture cutanée (points séparés)", "Réalisation sous supervision directe", None, "Réalisé avec aide"),
        ("INT-000099 · 01/01/2026 · Inconnue", "Hémostase (pince et ligature)", "Assistance", 1, None),
        ("INT-000001 · 03/11/2026 · Appendicectomie", None, None, None, None),
    ]
    for i, (b, c, dd, e, f) in enumerate(ges):
        r = 2 + i
        ws2[f"B{r}"], ws2[f"C{r}"], ws2[f"D{r}"], ws2[f"E{r}"], ws2[f"F{r}"] = b, c, dd, e, f
    ws3["B2"], ws3["C2"] = "Appendicectomie", "TEST : exérèse de l'appendice vermiforme."
    ws3["S2"] = "TEST : toujours vérifier la base appendiculaire."
    ws4["B2"], ws4["C2"], ws4["D2"] = d(2026, 12, 2), "TEST anatomie du canal inguinal", "Chirurgie générale"
    ws4["E2"], ws4["F2"], ws4["J2"] = lab2, "TEST", "En cours"
    eva = [("Sutures", "Réalisé sous supervision", d(2026, 11, 20), "TEST Dr Encadreur"),
           ("Sutures", "Validé par l'encadreur", d(2026, 12, 3), "TEST Dr Encadreur"),
           ("Incision", "Validé par l'encadreur", d(2026, 12, 4), None),
           ("Hémostase", "Observé", d(2026, 12, 1), None)]
    for i, (b, dd, e, f) in enumerate(eva):
        r = 2 + i
        ws5[f"B{r}"], ws5[f"D{r}"], ws5[f"E{r}"], ws5[f"F{r}"] = b, dd, e, f
    ws6["B2"], ws6["C2"], ws6["D2"], ws6["E2"] = "TEST Hôpital A", "TEST Service 1", "Chirurgie générale", "TEST Dr Encadreur"
    ws6["F2"], ws6["G2"] = d(2026, 11, 1), d(2026, 12, 31)
    fin = [(d(2026, 12, 8), "Jour", None, "Reçu", 20, "USD", None, "Après une intervention", "TEST Dr Encadreur",
            "INT-000006 · 08/12/2026 · Laparotomie pour péritonite", "TEST",
            "INT-000007 · 08/12/2026 · Kystectomie ovarienne"),
           (d(2026, 12, 8), "Jour", None, "Dépense", 5000, "CDF", None, "Transport", None, None, "TEST taxi"),
           (d(2026, 12, 8), "Jour", None, "Payé pour moi", 10, "USD", None, "Repas", "TEST Dr Encadreur", None, None),
           (d(2026, 10, 1), "Mois", None, "Dépense", 40, "USD", "Oui", "Transport", None, None, "TEST estimation"),
           (d(2026, 1, 1), "Période", d(2026, 11, 30), "Dépense", 300, "USD", "Oui", "Logement", None, None,
            "TEST estimation sur plusieurs mois")]
    for i, ligne in enumerate(fin):
        for col, v in zip("BCDEFGHIJKLM", ligne):
            if v is not None:
                ws10[f"{col}{2 + i}"] = v

if TEST and "--test-liens" in sys.argv:
    extra = [(dtm.date(2026, 12, 8), "Salpingectomie pour grossesse extra-utérine", "Observation", None,
              "INT-000099 · 08/12/2026 · Inconnue"),
             (dtm.date(2026, 12, 8), "Césarienne", "Observation", None, "INT-000010 · 08/12/2026 · Césarienne"),
             (dtm.date(2026, 12, 8), "Hystérectomie", "Assistance", 20,
              "INT-000006 · 08/12/2026 · Laparotomie pour péritonite")]
    for i, (dt_, iv, lv, dur, lien) in enumerate(extra):
        r = 10 + i
        ws1[f"B{r}"], ws1[f"C{r}"], ws1[f"D{r}"], ws1[f"K{r}"], ws1[f"O{r}"] = dt_, iv, lv, dur, lien

if SMALL and TEST:
    ws7["B5"], ws7["B7"], ws7["B8"], ws7["B9"] = "Chirurgie viscérale et digestive", 2026, "Décembre", "TEST Hôpital A"
    ws8["B5"] = "Toute la formation"

wb.save(OUT)
print("écrit :", OUT)
