// Import d'un classeur SURGILOG (.xlsx) : transforme ses onglets en jeu de données.
// Rien n'est écrit ici : le résultat est montré en aperçu, puis l'utilisateur choisit
// « Remplacer » ou « Fusionner ». Les lignes incomplètes sont gardées (elles apparaîtront
// dans « Points à corriger ») ; seules les incohérences graves bloquent l'import.
// Module sans dépendance au navigateur (testé dans Node).

import { ONGLETS, PARAMETRES, TABLE_ONGLET, cleTexte, trouverOnglet } from './format.js';
import { ouvrirClasseur, ErreurClasseur } from './classeur.js';
import {
  NIVEAUX_PARTICIPATION, NIVEAUX_COMPETENCE, LISTES, NOMS_LISTES, DATE_DEBUT_DEFAUT, formaterNumero, lireNumero,
  SORTES_FINANCES, MONNAIES, PRECISIONS,
} from '../donnees/modele.js';
import { normaliserDates, champsLiens, enCentimes, formaterMontant } from '../calculs/finances.js';
import { lireMontant } from '../donnees/finances.js';
import {
  TABLES, nouvelEnregistrement, elementListe, listesParDefaut, compteursAJour,
} from '../donnees/enregistrements.js';
import { depuisSerie, depuisFr, estDateIso, versFr } from '../calculs/dates.js';
import { nettoyer, normaliser } from '../calculs/texte.js';
import { horodatage } from '../outils/uuid.js';

const MAX_ERREURS = 15;

/** Ouvre le fichier puis l'importe. Renvoie le même résultat que importerClasseur. */
export async function importerFichierClasseur(octets, options = {}) {
  let classeur;
  try {
    classeur = await ouvrirClasseur(octets);
  } catch (e) {
    if (e instanceof ErreurClasseur) return echec([e.message]);
    throw e;
  }
  return importerClasseur(classeur, options);
}

function echec(erreurs) {
  return { erreurs, avertissements: [], jeu: null, resume: null };
}

/**
 * classeur : résultat de ouvrirClasseur.
 * Renvoie { erreurs, avertissements, jeu, resume, dateDebutLue, champsAbsents, absents }. jeu est null s'il y a une erreur.
 * champsAbsents : { table: [champs] }, champs des colonnes que le classeur n'a pas (ex. { interventions: ['traitementPer'] }).
 * absents : { tables, listes, communes } que le classeur n'a pas du tout (classeur d'avant la version 1.5 :
 * finances et leurs catégories ; d'avant la version 1.7 : communes des établissements) ; pour
 * « Remplacer tout », l'app garde alors les siens.
 */
export async function importerClasseur(classeur, { maintenant = horodatage() } = {}) {
  const ctx = {
    erreurs: [],
    avertissements: [],
    date1904: classeur.date1904,
    maintenant,
    // Champs que le classeur n'a pas (colonnes ajoutées depuis) : la fusion garde ceux de l'app.
    champsAbsents: {},
    absents: { tables: [], listes: [], communes: false },
  };

  const nomRegistre = trouverOnglet(classeur.onglets, ONGLETS.registre.nom);
  if (!nomRegistre) {
    return echec([`Ce fichier ne ressemble pas au classeur SURGILOG : l’onglet « ${ONGLETS.registre.nom} » est introuvable.`]);
  }

  // Lecture des onglets de saisie
  const lignes = {};
  for (const [cle, def] of Object.entries(ONGLETS)) {
    const nom = cle === 'registre' ? nomRegistre : trouverOnglet(classeur.onglets, def.nom);
    if (!nom) {
      if (def.ajoute) {
        ctx.absents.tables.push(TABLE_ONGLET[cle]);
        ctx.avertissements.push(`L’onglet « ${def.nom} » est absent (classeur d’avant la version 1.5 de l’app) : les finances de l’app sont gardées.`);
      } else {
        ctx.avertissements.push(`L’onglet « ${def.nom} » est absent : rien n’est importé pour lui.`);
      }
      lignes[cle] = [];
      continue;
    }
    const feuille = await classeur.lireOnglet(nom);
    lignes[cle] = feuille ? lireLignes(ctx, def, feuille) : [];
  }
  if (ctx.erreurs.length) return { ...echec(limiter(ctx.erreurs)) };

  const jeu = Object.fromEntries(TABLES.map((t) => [t, []]));
  construireOperations(ctx, lignes.registre, jeu);
  const parNumero = new Map(jeu.interventions.map((i) => [i.numero, i]));
  construireGestes(ctx, lignes.gestes, jeu, parNumero);
  construireSimples(ctx, lignes.fiches, jeu.fiches, ONGLETS.fiches);
  construireSimples(ctx, lignes.notes, jeu.notes, ONGLETS.notes, parNumero);
  construireSimples(ctx, lignes.evaluations, jeu.evaluations, ONGLETS.evaluations);
  construireSimples(ctx, lignes.stages, jeu.stages, ONGLETS.stages);
  construireSimples(ctx, lignes.finances, jeu.finances, ONGLETS.finances, parNumero);

  // Paramètres : listes et date de début
  const nomParam = trouverOnglet(classeur.onglets, PARAMETRES.nom);
  let dateDebut = null;
  if (nomParam) {
    const feuille = await classeur.lireOnglet(nomParam);
    const res = lireParametres(ctx, feuille);
    jeu.listes = res.listes;
    dateDebut = res.dateDebut;
  } else {
    ctx.avertissements.push(`L’onglet « ${PARAMETRES.nom} » est absent : les listes par défaut sont utilisées.`);
    jeu.listes = listesParDefaut(maintenant);
  }
  if (ctx.erreurs.length) return { ...echec(limiter(ctx.erreurs)) };
  if (!dateDebut) {
    ctx.avertissements.push('Date de début de formation absente (09 Paramètres, U2) : le 01/01/2026 est utilisé, modifiable dans les Réglages.');
  }
  jeu.reglages = { dateDebut: dateDebut || DATE_DEBUT_DEFAUT, nomInterne: null, modifieLe: maintenant };
  jeu.compteurs = compteursAJour(jeu);

  const resume = {};
  for (const t of TABLES) resume[t] = jeu[t].length;
  // dateDebutLue : null si le classeur n'en a pas (la fusion garde alors celle de l'app).
  return {
    erreurs: [], avertissements: ctx.avertissements, jeu, resume, dateDebutLue: dateDebut,
    champsAbsents: ctx.champsAbsents, absents: ctx.absents,
  };
}

function limiter(erreurs) {
  if (erreurs.length <= MAX_ERREURS) return erreurs;
  return [...erreurs.slice(0, MAX_ERREURS), `… et ${erreurs.length - MAX_ERREURS} autre(s) problème(s).`];
}

// ------------------------------------------------------------ lecture des cellules

/** Lieu d'un message : « 01 Registre, ligne 9 (INT-000008) ». */
function ou(def, ligne, numero) {
  const court = def.nom.replace(/ (opératoire|techniques|d’interventions|et apprentissages|et services)$/, '');
  return `${court}, ligne ${ligne}${numero ? ` (${formaterNumero(def.numero, numero)})` : ''}`;
}

function valeurTexte(v) {
  if (v === null || v === undefined) return null;
  if (typeof v === 'object') return null;
  if (typeof v === 'boolean') return v ? 'VRAI' : 'FAUX';
  return nettoyer(v);
}

function valeurDate(ctx, v, lieu, colonne) {
  if (v === null || v === undefined) return null;
  let d = null;
  if (typeof v === 'number') d = depuisSerie(v, ctx.date1904);
  else if (typeof v === 'string') {
    const t = v.trim();
    if (!t) return null;
    d = depuisFr(t) || (estDateIso(t) ? t : null) || (estDateIso(t.slice(0, 10)) && /^\d{4}-\d{2}-\d{2}T/.test(t) ? t.slice(0, 10) : null);
  }
  if (!d) ctx.avertissements.push(`${lieu} : ${colonne} illisible (« ${afficherBrut(v)} »), laissée vide.`);
  return d;
}

function valeurNombre(ctx, v, lieu, colonne, entier = false) {
  if (v === null || v === undefined) return null;
  let n = null;
  if (typeof v === 'number') n = v;
  else if (typeof v === 'string' && v.trim()) {
    const x = Number(v.trim().replace(',', '.'));
    n = Number.isFinite(x) ? x : null;
  } else if (typeof v === 'string') return null;
  if (n === null || n < 0 || (entier && !Number.isInteger(n))) {
    ctx.avertissements.push(`${lieu} : ${colonne} illisible (« ${afficherBrut(v)} »), laissé vide.`);
    return null;
  }
  return n;
}

function afficherBrut(v) {
  if (v && typeof v === 'object') return v.erreur || '?';
  return String(v).slice(0, 40);
}

/** Table du jeu de données remplie par chaque onglet de saisie. */
const TABLE_DE_L_ONGLET = new Map(Object.entries(ONGLETS).map(([cle, def]) => [def, TABLE_ONGLET[cle]]));

/** Case « Oui » (ou Vrai, X…) : vrai ; vide : faux. */
function valeurOui(v) {
  if (v === true) return true;
  if (typeof v === 'number') return v !== 0;
  const t = normaliser(String(v ?? '').trim());
  return ['oui', 'vrai', 'x', 'yes', 'true', 'o', '1'].includes(t);
}

/**
 * Lit les lignes remplies d'un onglet de saisie.
 * Renvoie [{ ligne, numero, valeurs: { champ: valeur } }] ; vérifie les en-têtes et les numéros.
 */
function lireLignes(ctx, def, feuille) {
  // En-têtes : la ligne 1 doit être celle du modèle.
  const entetes = feuille.lignes.get(1) || new Map();
  const attendues = [...Object.entries(def.entetes), ...def.colonnes.filter((c) => !c.ajoutee).map((c) => [c.col, c.entete])];
  for (const [col, entete] of attendues) {
    const trouve = entetes.get(col);
    if (cleTexte(trouve) !== cleTexte(entete)) {
      ctx.erreurs.push(`Onglet « ${def.nom} » : en colonne ${col}, l’en-tête « ${entete} » est attendu (trouvé : « ${trouve === undefined ? 'vide' : afficherBrut(trouve)} »). Le classeur a peut-être été modifié.`);
      return [];
    }
  }
  // Colonnes ajoutées depuis (version 1.4) : absentes d'un ancien classeur, elles sont lues comme vides.
  // Un autre en-tête à leur place (colonne personnelle) : la colonne est ignorée, avec un avertissement.
  const colonnes = def.colonnes.filter((c) => {
    if (!c.ajoutee) return true;
    const trouve = entetes.get(c.col);
    if (cleTexte(trouve) === cleTexte(c.entete)) return true;
    if (cleTexte(trouve) !== '') {
      ctx.avertissements.push(`Onglet « ${def.nom} » : en colonne ${c.col}, l’en-tête « ${c.entete} » est attendu (trouvé : « ${afficherBrut(trouve)} ») : cette colonne n’est pas lue.`);
    }
    return false;
  });
  const absentes = def.colonnes.filter((c) => !colonnes.includes(c));
  if (absentes.length) {
    const table = TABLE_DE_L_ONGLET.get(def);
    ctx.champsAbsents[table] = [...(ctx.champsAbsents[table] || []), ...absentes.flatMap((c) => c.champs || [c.champ])];
    const noms = absentes.map((c) => `« ${c.entete} »`).join(', ');
    const depuis = absentes.map((c) => c.depuis || '1.4').sort()[0];
    ctx.avertissements.push(`Onglet « ${def.nom} » : pas de colonne ${noms} (classeur d’avant la version ${depuis} de l’app). Avec « Fusionner », ce que l’app a déjà dans ${absentes.length > 1 ? 'ces cases' : 'cette case'} est gardé.`);
  }
  const resultat = [];
  const vus = new Map();
  const numeros = [...feuille.lignes.keys()].filter((n) => n > 1).sort((a, b) => a - b);
  for (const n of numeros) {
    const cellules = feuille.lignes.get(n);
    const remplie = colonnes.some((c) => {
      const v = cellules.get(c.col);
      return v !== undefined && v !== null && !(typeof v === 'string' && v.trim() === '');
    });
    if (!remplie) continue;
    let numero = lireNumero(def.numero, typeof cellules.get('A') === 'string' ? cellules.get('A') : '');
    if (!numero) {
      numero = n - 1;
      ctx.avertissements.push(`${ou(def, n)} : numéro absent ou illisible en colonne A, ${formaterNumero(def.numero, numero)} lui est donné.`);
    }
    if (vus.has(numero)) {
      ctx.erreurs.push(`Onglet « ${def.nom} » : le numéro ${formaterNumero(def.numero, numero)} apparaît deux fois (lignes ${vus.get(numero)} et ${n}). Corrige le classeur, puis réessaie.`);
      continue;
    }
    vus.set(numero, n);
    const lieu = ou(def, n, numero);
    const valeurs = {};
    for (const c of def.colonnes) if (!colonnes.includes(c)) valeurs[c.champ] = null;
    for (const c of colonnes) {
      const v = cellules.get(c.col);
      if (v && typeof v === 'object' && v.erreur) {
        ctx.avertissements.push(`${lieu} : la cellule ${c.col}${n} contient une erreur (${v.erreur}), laissée vide.`);
      }
      let x;
      if (c.type === 'date') x = valeurDate(ctx, v, lieu, c.entete.toLowerCase());
      else if (c.type === 'nombre') x = valeurNombre(ctx, v, lieu, c.entete.toLowerCase());
      else if (c.type === 'entier') x = valeurNombre(ctx, v, lieu, c.entete.toLowerCase(), true);
      else if (c.type === 'oui') x = valeurOui(v);
      else x = valeurTexte(v);
      if (c.champ === 'rubriques') {
        valeurs.rubriques = valeurs.rubriques || new Array(14).fill(null);
        valeurs.rubriques[c.rang] = x;
      } else valeurs[c.champ] = x;
    }
    resultat.push({ ligne: n, numero, lieu, valeurs });
  }
  return resultat;
}

/** Numéro INT d'une étiquette « INT-000006 · 08/12/2026 · … » (les 10 premiers caractères). */
export function numeroDEtiquette(etiquette) {
  if (typeof etiquette !== 'string') return null;
  return lireNumero('INT', etiquette.trim().slice(0, 10));
}

// ------------------------------------------------------------ registre → opérations

const CHAMPS_OPERATION = ONGLETS.registre.colonnes.filter((c) => c.niveau === 'operation');

function construireOperations(ctx, lignes, jeu) {
  const parNumero = new Map(lignes.map((l) => [l.numero, l]));
  // 1. Lien direct de chaque ligne vers la 1re ligne de son opération.
  const parent = new Map();
  for (const l of lignes) {
    const lien = l.valeurs.lien;
    if (!lien) continue;
    const cible = numeroDEtiquette(lien);
    if (!cible) {
      ctx.avertissements.push(`${l.lieu} : « Même opération que » illisible (« ${lien.slice(0, 40)} ») : la ligne est gardée comme une opération à part.`);
    } else if (cible === l.numero) {
      ctx.avertissements.push(`${l.lieu} : « Même opération que » pointe vers la même ligne : la ligne est gardée comme une opération à part.`);
    } else if (!parNumero.has(cible)) {
      ctx.avertissements.push(`${l.lieu} : « Même opération que » pointe vers ${formaterNumero('INT', cible)}, introuvable : la ligne est gardée comme une opération à part.`);
    } else parent.set(l.numero, cible);
  }
  // 2. Liens en boucle : on coupe la boucle au plus petit numéro.
  for (const l of lignes) {
    const chemin = [];
    const vu = new Set();
    let n = l.numero;
    while (parent.has(n) && !vu.has(n)) {
      vu.add(n);
      chemin.push(n);
      n = parent.get(n);
    }
    if (parent.has(n) && vu.has(n)) {
      const boucle = chemin.slice(chemin.indexOf(n));
      const coupe = Math.min(...boucle);
      parent.delete(coupe);
      ctx.avertissements.push(`${parNumero.get(coupe).lieu} : liens « Même opération que » en boucle : cette ligne devient la 1re de son opération.`);
    }
  }
  const racine = (n) => {
    while (parent.has(n)) n = parent.get(n);
    return n;
  };
  // 3. Une opération par 1re ligne ; ses champs viennent de cette ligne.
  const groupes = new Map();
  for (const l of [...lignes].sort((a, b) => a.numero - b.numero)) {
    const r = racine(l.numero);
    if (!groupes.has(r)) groupes.set(r, []);
    groupes.get(r).push(l);
  }
  for (const [r, membres] of [...groupes].sort((a, b) => a[0] - b[0])) {
    const premiere = parNumero.get(r);
    const champsOp = {};
    for (const c of CHAMPS_OPERATION) champsOp[c.champ] = premiere.valeurs[c.champ] ?? null;
    const op = nouvelEnregistrement(champsOp, ctx.maintenant);
    jeu.operations.push(op);
    membres.sort((a, b) => (a.numero === r ? -1 : b.numero === r ? 1 : a.numero - b.numero));
    membres.forEach((l, ordre) => {
      if (ordre > 0) verifierSuivante(ctx, l, premiere);
      const v = l.valeurs;
      if (v.niveau && !NIVEAUX_PARTICIPATION.includes(v.niveau)) {
        ctx.avertissements.push(`${l.lieu} : niveau de participation inconnu « ${v.niveau} » (gardé, à corriger).`);
      }
      jeu.interventions.push(nouvelEnregistrement({
        numero: l.numero,
        operationId: op.id,
        ordre,
        nom: v.nom,
        niveau: v.niveau,
        diagnostic: v.diagnostic,
        difficultes: v.difficultes,
        resultat: v.resultat,
        traitementPer: v.traitementPer ?? null,
        traitementPost: v.traitementPost ?? null,
      }, ctx.maintenant));
    });
  }
}

/** Ligne suivante d'une opération : ses champs d'opération sont ceux de la 1re ligne. */
function verifierSuivante(ctx, l, premiere) {
  const v = l.valeurs;
  const p = premiere.valeurs;
  const ref = formaterNumero('INT', premiere.numero);
  if (v.date && p.date && v.date !== p.date) {
    ctx.avertissements.push(`${l.lieu} : date différente de la 1re ligne de l’opération (${ref}) : la date de l’opération, le ${versFr(p.date)}, est gardée.`);
  }
  if (v.duree !== null && v.duree !== undefined) {
    ctx.avertissements.push(`${l.lieu} : durée ignorée, elle se met sur la 1re ligne de l’opération (${ref}).`);
  }
  for (const c of CHAMPS_OPERATION) {
    if (c.champ === 'date' || c.champ === 'duree') continue;
    if (v[c.champ] && p[c.champ] && v[c.champ] !== p[c.champ]) {
      ctx.avertissements.push(`${l.lieu} : « ${c.entete} » n’est pas le même que sur la 1re ligne de l’opération (${ref}) : celui de la 1re ligne est gardé.`);
    }
  }
}

// ------------------------------------------------------------ gestes, fiches, notes, évaluations, stages

function construireGestes(ctx, lignes, jeu, interventions) {
  const parIntervention = new Map();
  for (const l of lignes) {
    const v = l.valeurs;
    let interventionId = null;
    let lienTexte = null;
    if (v.lien) {
      const n = numeroDEtiquette(v.lien);
      const itv = n ? interventions.get(n) : null;
      if (itv) interventionId = itv.id;
      else {
        lienTexte = v.lien;
        ctx.avertissements.push(`${l.lieu} : intervention introuvable (« ${v.lien.slice(0, 60)} ») : le geste est gardé, à rattacher dans « Points à corriger ».`);
      }
    }
    if (v.niveau && !NIVEAUX_PARTICIPATION.includes(v.niveau)) {
      ctx.avertissements.push(`${l.lieu} : niveau de participation inconnu « ${v.niveau} » (gardé, à corriger).`);
    }
    let repetitions = v.repetitions;
    if (repetitions !== null && (repetitions < 1 || repetitions > 999)) {
      ctx.avertissements.push(`${l.lieu} : nombre de répétitions hors limites (${repetitions}), laissé vide (= 1).`);
      repetitions = null;
    }
    const g = nouvelEnregistrement({
      numero: l.numero,
      interventionId,
      lienTexte,
      ordre: 0,
      geste: v.geste,
      niveau: v.niveau,
      repetitions,
      maitrise: v.maitrise,
      encadreur: v.encadreur,
      commentaires: v.commentaires,
    }, ctx.maintenant);
    jeu.gestes.push(g);
    const cle = interventionId || `#${lienTexte || ''}`;
    if (!parIntervention.has(cle)) parIntervention.set(cle, []);
    parIntervention.get(cle).push(g);
  }
  for (const liste of parIntervention.values()) {
    liste.sort((a, b) => a.numero - b.numero).forEach((g, i) => { g.ordre = i; });
  }
}

function construireSimples(ctx, lignes, table, def, interventions = null) {
  for (const l of lignes) {
    const v = { ...l.valeurs };
    const champs = { numero: l.numero };
    if ('lien' in v) {
      champs.interventionId = null;
      champs.lienTexte = null;
      if (v.lien) {
        const n = numeroDEtiquette(v.lien);
        const itv = n && interventions ? interventions.get(n) : null;
        if (itv) champs.interventionId = itv.id;
        else {
          champs.lienTexte = v.lien;
          ctx.avertissements.push(`${l.lieu} : intervention introuvable (« ${v.lien.slice(0, 60)} ») : le lien est gardé tel quel.`);
        }
      }
      delete v.lien;
    }
    if ('autresLiens' in v) {
      // Version 1.6 : les autres interventions de la ligne, une étiquette par ligne de la case.
      const { ids, textes } = lireAutresLiens(ctx, l, v.autresLiens, interventions);
      Object.assign(champs, champsLiens(
        [champs.interventionId, ...ids],
        [champs.lienTexte, ...textes],
      ));
      delete v.autresLiens;
    }
    if (def === ONGLETS.evaluations && v.niveau && !NIVEAUX_COMPETENCE.includes(v.niveau)) {
      ctx.avertissements.push(`${l.lieu} : niveau de compétence inconnu « ${v.niveau} » (gardé, à corriger).`);
    }
    if (def === ONGLETS.fiches && !v.rubriques) v.rubriques = new Array(14).fill(null);
    if (def === ONGLETS.finances) verifierFinanceImportee(ctx, l, v);
    if ('centresChoisis' in v) {
      Object.assign(champs, lireCentresChoisis(ctx, l, v.centresChoisis, v));
      delete v.centresChoisis;
    }
    table.push(nouvelEnregistrement({ ...champs, ...v }, ctx.maintenant));
  }
}

/**
 * Case « Autres interventions liées » : une étiquette « INT-000007 · 08/12/2026 · … » par ligne
 * (ou plusieurs numéros sur une même ligne, séparés par n'importe quoi). Renvoie les interventions
 * trouvées et, tels quels, les liens introuvables (avec un avertissement).
 */
function lireAutresLiens(ctx, l, texte, interventions) {
  const ids = [];
  const textes = [];
  if (!texte) return { ids, textes };
  const introuvable = (t) => {
    textes.push(t);
    ctx.avertissements.push(`${l.lieu} : intervention introuvable dans « Autres interventions liées » (« ${t.slice(0, 60)} ») : le lien est gardé tel quel.`);
  };
  for (const ligne of String(texte).split('\n').map((x) => x.trim()).filter(Boolean)) {
    const numeros = [...ligne.matchAll(/INT-\d{6}/gi)].map((m) => m[0].toUpperCase());
    if (!numeros.length) { introuvable(ligne); continue; }
    for (const brut of numeros) {
      const n = lireNumero('INT', brut);
      const itv = n && interventions ? interventions.get(n) : null;
      if (itv) ids.push(itv.id);
      else introuvable(numeros.length === 1 ? ligne : brut);
    }
  }
  return { ids, textes };
}

/** Une valeur parmi celles prévues, sans tenir compte des accents ni des majuscules (ou null). */
function parmi(valeur, permises, synonymes = {}) {
  if (!valeur) return null;
  const n = normaliser(valeur);
  return permises.find((p) => normaliser(p) === n) ?? synonymes[n] ?? undefined;
}

const SYNONYMES_SORTE = { depense: 'Dépense', depenses: 'Dépense', recu: 'Reçu', recus: 'Reçu', 'paye pour moi': 'Payé pour moi' };
const SYNONYMES_MONNAIE = { fc: 'CDF', 'franc congolais': 'CDF', 'francs congolais': 'CDF', $: 'USD', dollar: 'USD', dollars: 'USD' };

/** Ligne de « 10 Finances » : valeurs reconnues, dates propres, montant arrondi comme dans l'app. */
function verifierFinanceImportee(ctx, l, v) {
  const sorte = parmi(v.sorte, SORTES_FINANCES, SYNONYMES_SORTE);
  if (sorte === undefined) ctx.avertissements.push(`${l.lieu} : sorte inconnue « ${v.sorte} » (attendu : Dépense, Reçu ou Payé pour moi) : ligne gardée, à compléter.`);
  v.sorte = sorte ?? v.sorte;
  const monnaie = parmi(v.monnaie, MONNAIES, SYNONYMES_MONNAIE);
  if (monnaie === undefined) ctx.avertissements.push(`${l.lieu} : monnaie inconnue « ${v.monnaie} » (attendu : CDF ou USD) : ligne gardée, à compléter.`);
  v.monnaie = monnaie ?? v.monnaie;
  let precision = v.precision ? parmi(v.precision, PRECISIONS, { periode: 'Période' }) : 'Jour';
  if (precision === undefined) {
    ctx.avertissements.push(`${l.lieu} : précision de la date inconnue « ${v.precision} » : la date est lue comme un jour.`);
    precision = 'Jour';
  }
  if (precision === 'Période' && v.date && (!v.fin || v.fin < v.date)) {
    ctx.avertissements.push(`${l.lieu} : « Jusqu’au » ${v.fin ? 'est avant la date' : 'est vide'} : la ligne est comptée sur le mois de la date.`);
    precision = 'Mois';
  }
  Object.assign(v, normaliserDates(precision, v.date, v.fin));
  if (typeof v.montant === 'number') {
    const arrondi = v.monnaie === 'CDF' ? Math.round(v.montant) : Math.round(v.montant * 100) / 100;
    if (arrondi !== v.montant) {
      ctx.avertissements.push(`${l.lieu} : montant arrondi à ${String(arrondi).replace('.', ',')} ${v.monnaie === 'CDF' ? '(pas de centimes en CDF)' : '(au cent près)'}.`);
      v.montant = arrondi;
    }
    if (v.montant === 0) v.montant = null;
  }
}

/**
 * Case « Centres choisis » (version 1.7) : un centre par ligne de la case, suivi ou non de « : montant »
 * (« TEST Hôpital A : 30 000 »). Sans montants : le montant de la ligne est partagé à parts égales.
 * Des montants incomplets ou dont la somme ne fait pas le montant de la ligne ne sont pas gardés.
 */
function lireCentresChoisis(ctx, l, texte, v) {
  const vide = { centres: null, partsCentres: null };
  if (!texte) return vide;
  const centres = [];
  const montants = [];
  for (const brut of String(texte).split(/[\n;]/).map((x) => x.trim()).filter(Boolean)) {
    const m = /^(.*?)\s*:\s*([\d\s.,\u00a0\u202f']+)\s*(?:CDF|FC|USD|\$)?\s*$/i.exec(brut);
    const nom = (m ? m[1] : brut).trim();
    if (!nom || centres.includes(nom)) continue;
    centres.push(nom);
    montants.push(m ? lireMontant(m[2], v.monnaie).valeur : null);
  }
  if (!centres.length) return vide;
  const avecMontant = montants.filter((x) => x !== null);
  if (!avecMontant.length || centres.length < 2) return { centres, partsCentres: null };
  const somme = avecMontant.reduce((t, x) => t + enCentimes(x), 0);
  const attendu = typeof v.montant === 'number' ? enCentimes(v.montant) : null;
  if (avecMontant.length < centres.length || somme !== attendu) {
    const pourquoi = avecMontant.length < centres.length
      ? 'certains centres n’ont pas de montant'
      : `leur somme (${formaterMontant(somme, v.monnaie || 'CDF')}) ne fait pas le montant de la ligne`;
    ctx.avertissements.push(`${l.lieu} : montants des « Centres choisis » non gardés (${pourquoi}) : le montant est partagé à parts égales.`);
    return { centres, partsCentres: null };
  }
  return { centres, partsCentres: montants };
}

// ------------------------------------------------------------ paramètres

function lireParametres(ctx, feuille) {
  const entetes = feuille.lignes.get(1) || new Map();
  for (const [col, entete] of Object.entries(PARAMETRES.entetes)) {
    if (cleTexte(entetes.get(col)) !== cleTexte(entete)) {
      ctx.erreurs.push(`Onglet « ${PARAMETRES.nom} » : en colonne ${col}, l’en-tête « ${entete} » est attendu. Le classeur a peut-être été modifié.`);
      return { listes: [], dateDebut: null };
    }
  }
  const lignes = [...feuille.lignes.keys()].filter((n) => n > 1).sort((a, b) => a - b);
  const colonne = (col) => lignes.map((n) => ({ n, v: feuille.lignes.get(n).get(col) }));

  const listes = [];
  const manquantes = [];
  // Commune des établissements (version 1.7, colonne AA) : un ancien classeur ne l'a pas, l'app garde les siennes.
  const enteteCommune = entetes.get(PARAMETRES.communeEtablissement);
  const avecCommunes = cleTexte(enteteCommune) === cleTexte(PARAMETRES.enteteCommune);
  if (!avecCommunes) {
    ctx.absents.communes = true;
    ctx.avertissements.push(cleTexte(enteteCommune) === ''
      ? `09 Paramètres : pas de colonne « ${PARAMETRES.enteteCommune} » (classeur d’avant la version 1.7 de l’app) : les communes notées dans l’app sont gardées.`
      : `09 Paramètres : en colonne ${PARAMETRES.communeEtablissement}, l’en-tête « ${PARAMETRES.enteteCommune} » est attendu (trouvé : « ${afficherBrut(enteteCommune)} ») : cette colonne n’est pas lue, les communes de l’app sont gardées.`);
  }
  for (const nom of NOMS_LISTES) {
    const def = LISTES[nom];
    // Liste ajoutée depuis (version 1.5) : un ancien classeur ne l'a pas, l'app garde alors la sienne.
    if (def.ajoutee && cleTexte(entetes.get(def.colonne)) !== cleTexte(def.titre)) {
      ctx.absents.listes.push(nom);
      const trouve = entetes.get(def.colonne);
      if (cleTexte(trouve) === '') manquantes.push(`« ${def.titre} »`);
      else ctx.avertissements.push(`09 Paramètres : en colonne ${def.colonne}, l’en-tête « ${def.titre} » est attendu (trouvé : « ${afficherBrut(trouve)} ») : cette colonne n’est pas lue, la liste de l’app est gardée.`);
      continue;
    }
    const vus = new Set();
    let ordre = 0;
    for (const { n, v } of colonne(def.colonne)) {
      const valeur = valeurTexte(v);
      if (!valeur) continue;
      if (vus.has(valeur)) {
        ctx.avertissements.push(`09 Paramètres, ligne ${n} : « ${valeur} » apparaît deux fois dans la liste « ${def.titre} » (gardé une seule fois).`);
        continue;
      }
      vus.add(valeur);
      const el = { valeur };
      const cellules = feuille.lignes.get(n);
      if (def.avecSpecialite) el.specialite = valeurTexte(cellules.get(PARAMETRES.specialiteIntervention));
      if (def.avecObjectif) {
        el.objectif = valeurNombre(ctx, cellules.get(PARAMETRES.objectifIntervention), `09 Paramètres, ligne ${n}`, 'objectif', true);
      }
      if (def.avecCategorie) el.categorie = valeurTexte(cellules.get(PARAMETRES.categorieCompetence));
      if (def.avecCommune && avecCommunes) el.commune = valeurTexte(cellules.get(PARAMETRES.communeEtablissement));
      listes.push(nouvelEnregistrement(elementListe(nom, el, ordre), ctx.maintenant));
      ordre += 1;
    }
  }

  if (manquantes.length) {
    ctx.avertissements.push(`09 Paramètres : pas de colonne ${manquantes.join(' ni ')} (classeur d’avant la version 1.5 de l’app) : les listes de l’app sont gardées.`);
  }

  // Listes fixes : les calculs dépendent de leur ordre, l'app garde les siennes.
  for (const [col, attendu, titre] of [
    [PARAMETRES.niveauxParticipation, NIVEAUX_PARTICIPATION, 'Niveaux de participation'],
    [PARAMETRES.niveauxCompetence, NIVEAUX_COMPETENCE, 'Niveaux de compétence'],
  ]) {
    const lu = colonne(col).map(({ v }) => valeurTexte(v)).filter(Boolean);
    if (lu.length && JSON.stringify(lu) !== JSON.stringify([...attendu])) {
      ctx.avertissements.push(`09 Paramètres : la liste « ${titre} » a été modifiée dans le classeur. L’app garde la liste d’origine, car les calculs dépendent de son ordre.`);
    }
  }

  const dateDebut = valeurDate(ctx, feuille.cellules.get(PARAMETRES.dateDebut) ?? null, '09 Paramètres', 'date de début de formation (U2)');
  return { listes, dateDebut };
}
