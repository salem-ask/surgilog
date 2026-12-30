// Fusion d'un classeur importé avec le carnet de l'app (choix validé le 19/12/2026) :
// pour un numéro déjà présent (INT, GES, FIC, NOT, EVA, STG, FIN), la version du classeur remplace
// celle de l'app ; les nouveaux numéros sont ajoutés ; rien n'est supprimé.
// Les identifiants internes des enregistrements remplacés sont gardés.
// Module sans dépendance au navigateur (testé dans Node).

import { CHAMPS, LISTES } from './modele.js';
import {
  TABLES, nouvelEnregistrement, compteursAJour, compteursMax, memeContenu, garderAbsents,
} from './enregistrements.js';
import { horodatage } from '../outils/uuid.js';

const actif = (r) => r && !r.supprimeLe;

function compteurVide() {
  return { ajoutes: 0, remplaces: 0, identiques: 0, repris: 0, numerosRemplaces: [] };
}

/** Remplace le contenu d'un enregistrement existant (id, création gardés). */
function remplacer(table, existant, champs, maintenant, compte) {
  const nouveau = { ...existant, ...champs, supprimeLe: null };
  if (actif(existant) && memeContenu(table, existant, nouveau)) {
    compte.identiques += 1;
    return existant;
  }
  if (existant.supprimeLe) compte.repris += 1;
  else compte.remplaces += 1;
  if (existant.numero) compte.numerosRemplaces.push(existant.numero);
  return { ...nouveau, modifieLe: maintenant };
}

function champsDe(table, r) {
  const c = {};
  for (const champ of CHAMPS[table]) c[champ] = r[champ] ?? null;
  return c;
}

/**
 * actuel, importe : jeux de données (tableaux d'enregistrements).
 * options.dateDebut : date de début lue dans le classeur (null si absente : on garde celle de l'app).
 * options.champsAbsents : { table: [champs] } que le classeur n'a pas (colonnes ajoutées depuis) : gardés.
 * Renvoie { jeu, resume } ; jeu est le carnet complet après fusion, à écrire d'un bloc.
 */
export function preparerFusion(actuel, importe, { dateDebut = null, champsAbsents = {}, maintenant = horodatage() } = {}) {
  // Colonnes absentes du classeur (ancien modèle) : l'app garde ce qu'elle a dans ces champs.
  const garder = (table, champs, existant) => {
    for (const champ of champsAbsents[table] || []) champs[champ] = existant?.[champ] ?? null;
    return champs;
  };
  const resume = Object.fromEntries(TABLES.filter((t) => t !== 'listes').map((t) => [t, compteurVide()]));
  resume.listes = { ajoutes: 0, modifies: 0 };
  resume.operationsVides = 0;
  resume.avertissements = [];

  const resultat = Object.fromEntries(TABLES.map((t) => [t, new Map((actuel[t] || []).map((r) => [r.id, r]))]));

  // ---------------------------------------------- opérations et interventions
  const itvParNumero = new Map((actuel.interventions || []).map((i) => [i.numero, i]));
  const actifsParOp = new Map();
  for (const i of actuel.interventions || []) {
    if (!actif(i)) continue;
    if (!actifsParOp.has(i.operationId)) actifsParOp.set(i.operationId, []);
    actifsParOp.get(i.operationId).push(i);
  }
  const importParOp = new Map();
  for (const i of importe.interventions || []) {
    if (!importParOp.has(i.operationId)) importParOp.set(i.operationId, []);
    importParOp.get(i.operationId).push(i);
  }
  const idsFinaux = new Map();
  const opsReprises = new Set();
  for (const op of importe.operations || []) {
    const membres = (importParOp.get(op.id) || []).sort((a, b) => a.ordre - b.ordre);
    const numeros = new Set(membres.map((m) => m.numero));
    // On garde l'opération de l'app si toutes ses interventions actives sont dans ce groupe.
    let reprise = null;
    for (const m of membres) {
      const ex = itvParNumero.get(m.numero);
      if (!actif(ex) || opsReprises.has(ex.operationId)) continue;
      const opApp = resultat.operations.get(ex.operationId);
      if (!actif(opApp)) continue;
      if ((actifsParOp.get(opApp.id) || []).every((i) => numeros.has(i.numero))) { reprise = opApp; break; }
    }
    let opId;
    const champsOp = champsDe('operations', op);
    if (reprise) {
      opsReprises.add(reprise.id);
      opId = reprise.id;
      const nouvelle = { ...reprise, ...champsOp };
      if (!memeContenu('operations', reprise, nouvelle)) resultat.operations.set(opId, { ...nouvelle, modifieLe: maintenant });
    } else {
      const nouvelle = nouvelEnregistrement(champsOp, maintenant);
      opId = nouvelle.id;
      resultat.operations.set(opId, nouvelle);
    }
    for (const m of membres) {
      const champs = { ...champsDe('interventions', m), operationId: opId };
      const ex = itvParNumero.get(m.numero);
      if (ex) {
        garder('interventions', champs, ex);
        resultat.interventions.set(ex.id, remplacer('interventions', resultat.interventions.get(ex.id), champs, maintenant, resume.interventions));
        idsFinaux.set(m.id, ex.id);
      } else {
        const n = nouvelEnregistrement(champs, maintenant);
        resultat.interventions.set(n.id, n);
        idsFinaux.set(m.id, n.id);
        resume.interventions.ajoutes += 1;
      }
    }
  }
  // Opérations de l'app vidées par la fusion (toutes leurs interventions sont parties ailleurs).
  const encoreUtilisees = new Set([...resultat.interventions.values()].filter(actif).map((i) => i.operationId));
  for (const [id, op] of resultat.operations) {
    if (actif(op) && actifsParOp.has(id) && !encoreUtilisees.has(id)) {
      resultat.operations.set(id, { ...op, supprimeLe: maintenant, modifieLe: maintenant });
      resume.operationsVides += 1;
    }
  }
  resume.operations.ajoutes = [...resultat.operations.values()].filter((o) => !(actuel.operations || []).some((a) => a.id === o.id)).length;

  // ---------------------------------------------- tables à numéro simple
  const lien = (id) => (id ? idsFinaux.get(id) ?? null : null);
  for (const table of ['gestes', 'fiches', 'notes', 'evaluations', 'stages', 'finances']) {
    const parNumero = new Map((actuel[table] || []).map((r) => [r.numero, r]));
    for (const r of importe[table] || []) {
      const champs = champsDe(table, r);
      if ('interventionId' in champs) champs.interventionId = lien(r.interventionId);
      if (Array.isArray(champs.autresInterventionIds)) {
        const autres = champs.autresInterventionIds.map(lien).filter(Boolean);
        champs.autresInterventionIds = autres.length ? autres : null;
      }
      const ex = parNumero.get(r.numero);
      if (ex) {
        garder(table, champs, ex);
        resultat[table].set(ex.id, remplacer(table, resultat[table].get(ex.id), champs, maintenant, resume[table]));
      } else {
        const n = nouvelEnregistrement(champs, maintenant);
        resultat[table].set(n.id, n);
        resume[table].ajoutes += 1;
      }
    }
  }

  // ---------------------------------------------- listes : on ajoute ce qui manque
  const parListe = new Map();
  for (const e of resultat.listes.values()) {
    if (!parListe.has(e.liste)) parListe.set(e.liste, []);
    parListe.get(e.liste).push(e);
  }
  for (const e of importe.listes || []) {
    const elements = parListe.get(e.liste) || [];
    const ex = elements.find((x) => x.valeur === e.valeur);
    if (ex && actif(ex)) {
      const maj = {};
      for (const attr of ['specialite', 'objectif', 'categorie', 'commune']) {
        if (e[attr] !== null && e[attr] !== undefined && e[attr] !== ex[attr]) maj[attr] = e[attr];
      }
      if (Object.keys(maj).length) {
        resultat.listes.set(ex.id, { ...ex, ...maj, modifieLe: maintenant });
        resume.listes.modifies += 1;
      }
      continue;
    }
    const ordre = Math.max(-1, ...elements.filter(actif).map((x) => x.ordre)) + 1;
    let nouvel;
    if (ex) {
      nouvel = {
        ...ex, specialite: e.specialite ?? ex.specialite, objectif: e.objectif ?? ex.objectif, categorie: e.categorie ?? ex.categorie,
        commune: e.commune ?? ex.commune ?? null, ordre, supprimeLe: null, modifieLe: maintenant,
      };
    }
    else nouvel = nouvelEnregistrement({ ...champsDe('listes', e), ordre }, maintenant);
    resultat.listes.set(nouvel.id, nouvel);
    if (!ex) elements.push(nouvel);
    else elements[elements.indexOf(ex)] = nouvel;
    parListe.set(e.liste, elements);
    resume.listes.ajoutes += 1;
  }
  for (const [liste, elements] of parListe) {
    const n = elements.filter(actif).length;
    if (LISTES[liste] && n > LISTES[liste].capacite) {
      resume.avertissements.push(`La liste « ${LISTES[liste].titre} » aura ${n} éléments : c’est plus que les ${LISTES[liste].capacite} du classeur, l’export sera refusé tant qu’elle n’est pas réduite.`);
    }
  }

  // ---------------------------------------------- résultat
  const jeu = {};
  for (const t of TABLES) jeu[t] = [...resultat[t].values()];
  const ancienne = actuel.reglages?.dateDebut ?? null;
  jeu.reglages = { ...actuel.reglages };
  if (dateDebut && dateDebut !== ancienne) {
    jeu.reglages = { ...jeu.reglages, dateDebut, modifieLe: maintenant };
    resume.dateDebut = { avant: ancienne, apres: dateDebut };
  }
  jeu.compteurs = compteursAJour(jeu, compteursMax(actuel.compteurs, importe.compteurs));
  for (const t of Object.keys(resume)) if (resume[t]?.numerosRemplaces) resume[t].numerosRemplaces.sort((a, b) => a - b);
  return { jeu, resume };
}

/**
 * Pour « Remplacer » : le carnet devient celui du classeur ; le nom de l'interne (absent du classeur) est gardé.
 * absents : { tables, listes } que le classeur n'a pas du tout (classeur d'avant la version 1.5 :
 * finances et leurs catégories) ; l'app garde les siens.
 */
export function preparerRemplacement(actuel, importe, absents = {}) {
  return {
    ...garderAbsents(actuel, importe, absents),
    reglages: { ...importe.reglages, nomInterne: actuel.reglages?.nomInterne ?? null },
  };
}
