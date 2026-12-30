// Export vers le classeur SURGILOG : une copie du modèle (outils/sheet/surgilog-modele.xlsx)
// dont on remplit seulement les colonnes de saisie.
// Tout le reste (formules, menus, couleurs, graphiques) est gardé : les fichiers de l'archive
// qui ne changent pas sont recopiés octet pour octet, et dans un onglet modifié seules les
// cellules de saisie changent (le reste du XML est recopié tel quel).
// Module sans dépendance au navigateur (testé dans Node).

import { ouvrirClasseur, ErreurClasseur, numeroColonne } from './classeur.js';
import { extraireTexte, ecrireZip } from './zip.js';
import { echapperXml } from './xml.js';
import { ONGLETS, PARAMETRES, TABLE_ONGLET, SEPARATEUR_ETIQUETTE, trouverOnglet } from './format.js';
import { NUMEROS, LISTES, NOMS_LISTES, formaterNumero } from '../donnees/modele.js';
import { estDateIso, versFr, versSerie } from '../calculs/dates.js';

export const TYPE_XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** Chemin du modèle, relatif à index.html (servi avec l'app et gardé hors connexion). */
export const CHEMIN_MODELE = 'outils/sheet/surgilog-modele.xlsx';

/** Une cellule d'Excel ou de Google Sheets ne peut pas contenir plus de caractères. */
const TEXTE_MAX = 32767;

/** Nombre au format français : « 5 000 ». */
const nombre = (n) => Number(n).toLocaleString('fr-FR');
const ERREURS_MAX = 10;

export function nomFichierClasseur(jour) {
  return `surgilog-classeur-${jour}.xlsx`;
}

/**
 * Étiquette d'une intervention, comme la colonne X de « 09 Paramètres » :
 * numéro · date jj/mm/aaaa · nom (la date ou le nom peuvent être vides).
 */
export function etiquetteIntervention(numero, dateIso, nom) {
  return [formaterNumero('INT', numero), versFr(dateIso), nom || ''].join(SEPARATEUR_ETIQUETTE);
}

// ------------------------------------------------------------ valeurs des cellules

const texte = (v) => (typeof v === 'string' && v.trim() !== '' ? { type: 'texte', valeur: v } : null);
const nombreCellule = (v) => (typeof v === 'number' && Number.isFinite(v) ? { type: 'nombre', valeur: v } : null);
const dateCellule = (v) => (estDateIso(v) ? { type: 'nombre', valeur: versSerie(v) } : null);

function valeurCellule(colonne, v) {
  if (colonne.type === 'date') return dateCellule(v);
  if (colonne.type === 'oui') return v === true ? { type: 'texte', valeur: 'Oui' } : null;
  if (colonne.type === 'nombre' || colonne.type === 'entier') return nombreCellule(v);
  return texte(v);
}

/** Caractères interdits dans un fichier XML (sauf tabulation et retour à la ligne). */
const RE_INTERDITS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g;

function celluleXml(ref, style, cellule) {
  const s = style !== null ? ` s="${style}"` : '';
  if (cellule.type === 'texte') {
    const t = cellule.valeur.replace(/\r\n?/g, '\n').replace(RE_INTERDITS, '');
    const espace = /^\s|\s$|[\n\t]/.test(t) ? ' xml:space="preserve"' : '';
    return `<c r="${ref}"${s} t="inlineStr"><is><t${espace}>${echapperXml(t)}</t></is></c>`;
  }
  return `<c r="${ref}"${s}><v>${String(cellule.valeur)}</v></c>`;
}

// ------------------------------------------------------------ du jeu de données aux lignes

const actifs = (t) => (t || []).filter((r) => !r.supprimeLe);
const parOrdre = (a, b) => (a.ordre ?? 0) - (b.ordre ?? 0) || (a.numero ?? 0) - (b.numero ?? 0);

/**
 * Prépare le contenu de chaque onglet : Map(clé d'onglet → Map(ligne → Map(colonne → cellule))).
 * Une cellule vaut { type: 'texte' | 'nombre', valeur } ou null (laisser vide).
 */
/** Étiquette de chaque intervention (même supprimée : un geste peut encore la citer) : Map(id → texte). */
function etiquettesInterventions(jeu) {
  const operations = new Map((jeu.operations || []).map((o) => [o.id, o]));
  const etiquettes = new Map();
  for (const i of jeu.interventions || []) {
    if (Number.isInteger(i.numero)) etiquettes.set(i.id, etiquetteIntervention(i.numero, operations.get(i.operationId)?.date, i.nom));
  }
  return etiquettes;
}

/** Case « Autres interventions liées » (version 1.6) : une étiquette par ligne, puis les liens introuvables. */
function texteAutresLiens(r, etiquettes) {
  const textes = [
    ...(Array.isArray(r.autresInterventionIds) ? r.autresInterventionIds : []).map((id) => etiquettes.get(id)).filter(Boolean),
    ...(Array.isArray(r.autresLiensTexte) ? r.autresLiensTexte : []),
  ];
  return textes.length ? textes.join('\n') : null;
}

/**
 * Case « Centres choisis » (version 1.7) : un centre par ligne, suivi de « : montant » si les montants
 * par centre sont notés (« TEST Hôpital A : 30000 »). Vide : le centre suit le registre.
 */
function texteCentresChoisis(r) {
  if (!Array.isArray(r.centres) || !r.centres.length) return null;
  const parts = Array.isArray(r.partsCentres) && r.partsCentres.length === r.centres.length ? r.partsCentres : null;
  return r.centres.map((c, i) => (parts ? `${c} : ${String(parts[i]).replace('.', ',')}` : c)).join('\n');
}

function preparerOnglets(jeu) {
  const operations = new Map((jeu.operations || []).map((o) => [o.id, o]));
  const interventions = actifs(jeu.interventions);
  const etiquettes = etiquettesInterventions(jeu);
  const lien = (interventionId, lienTexte) => texte(etiquettes.get(interventionId) ?? lienTexte ?? null);

  // Interventions groupées par opération ; la 1re (ordre 0) porte la durée, les suivantes le lien.
  const groupes = new Map();
  for (const i of interventions) {
    const cle = operations.has(i.operationId) ? i.operationId : `seule:${i.id}`;
    if (!groupes.has(cle)) groupes.set(cle, []);
    groupes.get(cle).push(i);
  }
  const registre = new Map();
  for (const [cle, membres] of groupes) {
    const op = operations.get(cle) || {};
    membres.sort(parOrdre);
    const premiere = membres[0];
    membres.forEach((i, rang) => {
      const valeurs = new Map();
      for (const c of ONGLETS.registre.colonnes) {
        let cellule;
        if (c.champ === 'lien') cellule = rang === 0 ? null : texte(etiquettes.get(premiere.id));
        else if (c.champ === 'duree') cellule = rang === 0 ? nombreCellule(op.duree) : null;
        else cellule = valeurCellule(c, c.niveau === 'operation' ? op[c.champ] : i[c.champ]);
        valeurs.set(c.col, cellule);
      }
      registre.set(i.numero + 1, valeurs);
    });
  }

  const onglets = new Map([['registre', registre]]);
  for (const cle of ['gestes', 'fiches', 'notes', 'evaluations', 'stages', 'finances']) {
    const lignes = new Map();
    for (const r of actifs(jeu[TABLE_ONGLET[cle]])) {
      const valeurs = new Map();
      for (const c of ONGLETS[cle].colonnes) {
        let cellule;
        if (c.champ === 'lien') cellule = lien(r.interventionId, r.lienTexte);
        else if (c.champ === 'autresLiens') cellule = texte(texteAutresLiens(r, etiquettes));
        else if (c.champ === 'centresChoisis') cellule = texte(texteCentresChoisis(r));
        else if (c.champ === 'rubriques') cellule = texte(Array.isArray(r.rubriques) ? r.rubriques[c.rang] : null);
        else cellule = valeurCellule(c, r[c.champ]);
        valeurs.set(c.col, cellule);
      }
      lignes.set(r.numero + 1, valeurs);
    }
    onglets.set(cle, lignes);
  }
  return onglets;
}

/** Listes et date de début : Map(ligne → Map(colonne → cellule ou null)) pour « 09 Paramètres ». */
function preparerParametres(jeu) {
  const lignes = new Map();
  const mettre = (ligne, col, cellule) => {
    if (!lignes.has(ligne)) lignes.set(ligne, new Map());
    lignes.get(ligne).set(col, cellule);
  };
  const elements = actifs(jeu.listes);
  for (const nom of NOMS_LISTES) {
    const def = LISTES[nom];
    const liste = elements.filter((e) => e.liste === nom).sort(parOrdre);
    // Toute la hauteur de la liste est réécrite : les cases en trop du modèle sont vidées.
    for (let k = 0; k < def.capacite; k++) {
      const e = liste[k];
      const ligne = k + 2;
      mettre(ligne, def.colonne, e ? texte(e.valeur) : null);
      if (def.avecSpecialite) mettre(ligne, PARAMETRES.specialiteIntervention, e ? texte(e.specialite) : null);
      if (def.avecObjectif) mettre(ligne, PARAMETRES.objectifIntervention, e ? nombreCellule(e.objectif) : null);
      if (def.avecCategorie) mettre(ligne, PARAMETRES.categorieCompetence, e ? texte(e.categorie) : null);
      if (def.avecCommune) mettre(ligne, PARAMETRES.communeEtablissement, e ? texte(e.commune) : null);
    }
  }
  const u = /^([A-Z]+)(\d+)$/.exec(PARAMETRES.dateDebut);
  mettre(Number(u[2]), u[1], dateCellule(jeu.reglages?.dateDebut));
  return lignes;
}

// ------------------------------------------------------------ contrôles avant l'export

/** Ce qui empêche l'export (le modèle n'a pas assez de lignes, texte trop long…). */
export function verifierExport(jeu) {
  const erreurs = [];
  for (const [cle, def] of Object.entries(ONGLETS)) {
    const capacite = NUMEROS[def.numero];
    const enregistrements = actifs(jeu[TABLE_ONGLET[cle]]);
    const vus = new Set();
    let plusGrand = 0;
    for (const r of enregistrements) {
      if (!Number.isInteger(r.numero) || r.numero < 1) {
        erreurs.push(`Un enregistrement de « ${def.nom} » n’a pas de numéro.`);
        continue;
      }
      if (vus.has(r.numero)) erreurs.push(`Le numéro ${formaterNumero(def.numero, r.numero)} est utilisé deux fois.`);
      vus.add(r.numero);
      plusGrand = Math.max(plusGrand, r.numero);
    }
    if (plusGrand > capacite.capacite) {
      erreurs.push(`Le classeur a de la place pour ${nombre(capacite.capacite)} ${capacite.libelle} (jusqu’à ${formaterNumero(def.numero, capacite.capacite)}). Ton carnet va jusqu’à ${formaterNumero(def.numero, plusGrand)} : il ne tient pas dans le classeur.`);
    }
  }
  const elements = actifs(jeu.listes);
  for (const nom of NOMS_LISTES) {
    const def = LISTES[nom];
    const n = elements.filter((e) => e.liste === nom).length;
    if (n > def.capacite) {
      erreurs.push(`La liste « ${def.titre} » a ${nombre(n)} éléments ; le classeur en accepte ${nombre(def.capacite)}. Retire ceux qui ne servent plus (Réglages → Listes).`);
    }
  }
  const verifierTexte = (valeur, lieu) => {
    if (typeof valeur === 'string' && valeur.length > TEXTE_MAX) {
      erreurs.push(`${lieu} : texte trop long pour une case du classeur (${nombre(valeur.length)} caractères, ${nombre(TEXTE_MAX)} au plus). Raccourcis-le.`);
    }
  };
  const etiquettes = etiquettesInterventions(jeu);
  for (const [cle, def] of Object.entries(ONGLETS)) {
    for (const r of actifs(jeu[TABLE_ONGLET[cle]])) {
      const lieu = formaterNumero(def.numero, r.numero) || def.nom;
      for (const [k, v] of Object.entries(r)) {
        if (k === 'rubriques' && Array.isArray(v)) v.forEach((x) => verifierTexte(x, lieu));
        else if (['autresLiensTexte', 'autresInterventionIds', 'centres', 'partsCentres'].includes(k)) continue;
        else verifierTexte(v, lieu);
      }
      if (cle === 'finances') {
        verifierTexte(texteAutresLiens(r, etiquettes), `${lieu} (autres interventions liées)`);
        verifierTexte(texteCentresChoisis(r), `${lieu} (centres choisis)`);
      }
    }
  }
  if (erreurs.length > ERREURS_MAX) {
    const reste = erreurs.length - ERREURS_MAX;
    erreurs.splice(ERREURS_MAX, reste, `… et ${reste} autre${reste > 1 ? 's' : ''} problème${reste > 1 ? 's' : ''}.`);
  }
  return erreurs;
}

// ------------------------------------------------------------ modification du XML d'un onglet

/** Cellules d'une ligne, dans l'ordre : [{ col, num, style, xml }]. */
function lireCellulesLigne(contenu, ligne, nomOnglet) {
  const cellules = [];
  const reste = contenu.replace(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g, (tout, attrs) => {
    const r = /\br="([A-Z]+)(\d+)"/.exec(attrs);
    if (!r || Number(r[2]) !== ligne) throw new ErreurClasseur(`Modèle inattendu (onglet « ${nomOnglet} », ligne ${ligne}).`);
    const s = /\bs="(\d+)"/.exec(attrs);
    cellules.push({ col: r[1], num: numeroColonne(r[1]), style: s ? s[1] : null, xml: tout });
    return '';
  });
  if (reste.trim() !== '') throw new ErreurClasseur(`Modèle inattendu (onglet « ${nomOnglet} », ligne ${ligne}).`);
  return cellules;
}

function modifierLigne(contenu, ligne, changements, nomOnglet) {
  const cellules = lireCellulesLigne(contenu, ligne, nomOnglet);
  for (const [col, cellule] of changements) {
    const i = cellules.findIndex((c) => c.col === col);
    const style = i >= 0 ? cellules[i].style : null;
    let xml;
    if (cellule) xml = celluleXml(col + ligne, style, cellule);
    else if (i >= 0 && style !== null) xml = `<c r="${col}${ligne}" s="${style}" t="n"></c>`; // vide, comme dans le modèle
    else xml = null;
    if (i >= 0) {
      if (xml === null) cellules.splice(i, 1);
      else cellules[i].xml = xml;
    } else if (xml !== null) {
      cellules.push({ col, num: numeroColonne(col), style, xml });
    }
  }
  cellules.sort((a, b) => a.num - b.num);
  return cellules.map((c) => c.xml).join('');
}

/**
 * Applique les changements (Map(ligne → Map(colonne → cellule ou null))) au XML d'un onglet.
 * Les lignes sans changement sont recopiées telles quelles.
 */
export function modifierOnglet(xml, changements, nomOnglet) {
  const debut = xml.indexOf('<sheetData');
  const fin = xml.indexOf('</sheetData>');
  if (debut < 0 || fin < 0) throw new ErreurClasseur(`Modèle inattendu (onglet « ${nomOnglet} »).`);
  const restantes = new Set(changements.keys());
  const donnees = xml.slice(debut, fin).replace(/<row\b([^>]*?)(\/>|>([\s\S]*?)<\/row>)/g, (tout, attrs, _fermeture, contenu) => {
    const m = /\br="(\d+)"/.exec(attrs);
    const ligne = m ? Number(m[1]) : NaN;
    const ch = changements.get(ligne);
    if (!ch) return tout;
    restantes.delete(ligne);
    return `<row${attrs}>${modifierLigne(contenu || '', ligne, ch, nomOnglet)}</row>`;
  });
  if (restantes.size) {
    throw new ErreurClasseur(`Le modèle n’a pas de ligne ${Math.min(...restantes)} dans l’onglet « ${nomOnglet} ».`);
  }
  return xml.slice(0, debut) + donnees + xml.slice(fin);
}

// ------------------------------------------------------------ export

/**
 * Fabrique le classeur rempli à partir des octets du modèle et du jeu de données.
 * Renvoie { erreurs, octets, resume } ; si erreurs n'est pas vide, rien n'est fabriqué.
 */
export async function exporterClasseur(modele, jeu, { maintenant = new Date() } = {}) {
  const erreurs = verifierExport(jeu);
  if (erreurs.length) return { erreurs, octets: null, resume: null };

  const classeur = await ouvrirClasseur(modele);
  const remplacements = new Map(); // chemin dans l'archive → nouveau XML
  const aEcrire = [...preparerOnglets(jeu)].map(([cle, lignes]) => [ONGLETS[cle].nom, lignes]);
  aEcrire.push([PARAMETRES.nom, preparerParametres(jeu)]);

  for (const [nomAttendu, lignes] of aEcrire) {
    if (!lignes.size) continue;
    const nom = trouverOnglet(classeur.onglets, nomAttendu);
    const chemin = nom && classeur.cheminOnglet(nom);
    const entree = chemin && classeur.entrees.find((e) => e.nom === chemin);
    if (!entree) throw new ErreurClasseur(`Le modèle n’a pas d’onglet « ${nomAttendu} ».`);
    remplacements.set(chemin, modifierOnglet(await extraireTexte(entree), lignes, nom));
  }

  const octets = await ecrireZip(classeur.entrees.map((e) => (
    remplacements.has(e.nom) ? { nom: e.nom, donnees: remplacements.get(e.nom), modele: e } : { entree: e }
  )), maintenant);

  const resume = {};
  for (const [cle, table] of Object.entries(TABLE_ONGLET)) resume[table] = actifs(jeu[table]).length;
  resume.listes = actifs(jeu.listes).length;
  return { erreurs: [], octets, resume };
}
