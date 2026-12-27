// Démarrage de SURGILOG : ouverture de la base, stockage protégé, navigation entre les écrans.

import { demarrer, etat } from './donnees/depot.js';
import { h, remplacer } from './ui/dom.js';
import * as accueil from './ecrans/accueil.js';
import * as operation from './ecrans/operation.js';
import * as journal from './ecrans/journal.js';
import * as corriger from './ecrans/corriger.js';
import * as reglages from './ecrans/reglages.js';
import { ecranListes, ecranListe } from './ecrans/listes.js';
import * as sauvegarde from './ecrans/sauvegarde.js';
import * as classeur from './ecrans/classeur.js';
import * as rapport from './ecrans/rapport.js';
import * as suivi from './ecrans/suivi.js';
import * as inventaire from './ecrans/inventaire.js';
import { ecranCompetences, ecranCompetence } from './ecrans/competences.js';
import * as evaluation from './ecrans/evaluation.js';
import { ecranStages, ecranStage } from './ecrans/stages.js';
import { ecranNotes, ecranNote } from './ecrans/notes.js';
import { ecranFiches, ecranFiche } from './ecrans/fiches.js';
import { ecranFinances, ecranFinance } from './ecrans/finances.js';
import { preparerInstallation } from './installation.js';

/** Écrans de l'application : motif de l'adresse (#/…), module, entrée de menu active. */
const ROUTES = [
  { motif: /^\/?$/, ecran: accueil, nav: 'accueil' },
  { motif: /^\/nouvelle$/, ecran: operation, nav: 'nouvelle' },
  { motif: /^\/operation\/([\w-]+)$/, ecran: operation, nav: 'journal' },
  { motif: /^\/journal$/, ecran: journal, nav: 'journal' },
  { motif: /^\/corriger$/, ecran: corriger, nav: 'accueil' },
  { motif: /^\/suivi$/, ecran: suivi, nav: 'suivi' },
  { motif: /^\/inventaire$/, ecran: inventaire, nav: 'suivi' },
  { motif: /^\/rapport$/, ecran: rapport, nav: 'suivi' },
  { motif: /^\/competences$/, ecran: ecranCompetences, nav: 'suivi' },
  { motif: /^\/competence$/, ecran: ecranCompetence, nav: 'suivi' },
  { motif: /^\/evaluation$/, ecran: evaluation, nav: 'suivi' },
  { motif: /^\/evaluation\/([\w-]+)$/, ecran: evaluation, nav: 'suivi' },
  { motif: /^\/stages$/, ecran: ecranStages, nav: 'suivi' },
  { motif: /^\/stage$/, ecran: ecranStage, nav: 'suivi' },
  { motif: /^\/stage\/([\w-]+)$/, ecran: ecranStage, nav: 'suivi' },
  { motif: /^\/notes$/, ecran: ecranNotes, nav: 'suivi' },
  { motif: /^\/note$/, ecran: ecranNote, nav: 'suivi' },
  { motif: /^\/note\/([\w-]+)$/, ecran: ecranNote, nav: 'suivi' },
  { motif: /^\/fiches$/, ecran: ecranFiches, nav: 'suivi' },
  { motif: /^\/fiche$/, ecran: ecranFiche, nav: 'suivi' },
  { motif: /^\/fiche\/([\w-]+)$/, ecran: ecranFiche, nav: 'suivi' },
  { motif: /^\/finances$/, ecran: ecranFinances, nav: 'suivi' },
  { motif: /^\/finance$/, ecran: ecranFinance, nav: 'suivi' },
  { motif: /^\/finance\/([\w-]+)$/, ecran: ecranFinance, nav: 'suivi' },
  { motif: /^\/reglages$/, ecran: reglages, nav: 'reglages' },
  { motif: /^\/reglages\/listes$/, ecran: ecranListes, nav: 'reglages' },
  { motif: /^\/reglages\/liste\/(\w+)$/, ecran: ecranListe, nav: 'reglages' },
  { motif: /^\/reglages\/sauvegarde$/, ecran: sauvegarde, nav: 'reglages' },
  { motif: /^\/reglages\/classeur$/, ecran: classeur, nav: 'reglages' },
];

const conteneur = () => document.getElementById('contenu');
let courant = null;
let adresseCourante = null;
let ignorerProchain = false;
// Mise à jour acceptée : on recharge sans redemander confirmation au navigateur.
let departAutorise = false;

/**
 * Chemin et paramètres de l'adresse (#/chemin?cle=valeur). Seul le chemin est décodé ici :
 * les paramètres sont lus par URLSearchParams, pour qu'un nom contenant « & » ou « + » reste entier.
 */
function lireAdresse() {
  const brute = location.hash.replace(/^#/, '') || '/';
  const i = brute.indexOf('?');
  const cheminBrut = i >= 0 ? brute.slice(0, i) : brute;
  let chemin;
  try { chemin = decodeURIComponent(cheminBrut); } catch { chemin = cheminBrut; }
  return { chemin: chemin || '/', requete: new URLSearchParams(i >= 0 ? brute.slice(i + 1) : ''), brute };
}

async function naviguer() {
  if (ignorerProchain) { ignorerProchain = false; return; }
  const adresse = lireAdresse();
  if (courant && courant.quitter) {
    const ok = await courant.quitter();
    if (!ok) {
      // On reste sur l'écran actuel : on remet l'adresse précédente sans recharger l'écran.
      ignorerProchain = true;
      location.hash = adresseCourante;
      return;
    }
  }
  afficherAdresse(adresse);
}

function afficherAdresse(adresse) {
  if (courant && courant.detruire) courant.detruire();
  courant = null;
  let route = null;
  let params = [];
  for (const r of ROUTES) {
    const m = adresse.chemin.match(r.motif);
    if (m) { route = r; params = m.slice(1); break; }
  }
  if (!route) { location.replace('#/'); return; }
  adresseCourante = `#${adresse.brute}`;
  for (const a of document.querySelectorAll('.navigation a')) {
    if (a.dataset.nav === route.nav) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
  const zone = conteneur();
  window.scrollTo(0, 0);
  try {
    courant = route.ecran.afficher(zone, { params, requete: adresse.requete }) || {};
  } catch (e) {
    console.error(e);
    remplacer(zone, h('div', { class: 'message message-erreur', role: 'alert' },
      h('strong', {}, 'Un problème est survenu à l’affichage de cet écran.'), h('p', {}, String(e.message || e))));
    courant = {};
  }
  zone.focus({ preventScroll: true });
}

function erreurDemarrage(e) {
  console.error(e);
  remplacer(conteneur(), h('div', { class: 'message message-erreur', role: 'alert' },
    h('strong', {}, 'SURGILOG ne peut pas ouvrir ses données sur cet appareil.'),
    h('p', {}, String(e && e.message ? e.message : e)),
    h('p', {}, 'Vérifie que tu n’es pas en navigation privée, puis recharge la page.')));
}

/** Demande au navigateur de ne pas effacer les données en cas de manque de place. */
async function protegerStockage() {
  try {
    if (!navigator.storage || !navigator.storage.persist) { etat.stockageProtege = null; return; }
    etat.stockageProtege = (await navigator.storage.persisted()) || (await navigator.storage.persist());
  } catch {
    etat.stockageProtege = null;
  }
}

/**
 * Avant d'installer une nouvelle version (la page va être rechargée) : on quitte l'écran
 * comme pour en changer. Une nouvelle opération est gardée en brouillon ; une modification
 * non enregistrée demande confirmation.
 */
async function avantMiseAJour() {
  if (courant && courant.quitter && !(await courant.quitter())) return false;
  departAutorise = true;
  return true;
}

async function lancer() {
  // Le service worker est mis en place même si la base ne s'ouvre pas : une nouvelle version
  // pourra ainsi toujours être installée.
  preparerInstallation({ avantMiseAJour });
  try {
    await demarrer();
  } catch (e) {
    erreurDemarrage(e);
    return;
  }
  protegerStockage();
  window.addEventListener('hashchange', naviguer);
  window.addEventListener('surgilog:rafraichir', () => afficherAdresse(lireAdresse()));
  window.addEventListener('surgilog:base-fermee', () => {
    remplacer(conteneur(), h('div', { class: 'message message-alerte', role: 'alert' },
      h('strong', {}, 'Une nouvelle version de SURGILOG a été ouverte dans un autre onglet.'),
      h('p', {}, 'Recharge cette page pour continuer.'),
      h('button', { type: 'button', class: 'bouton', onclick: () => location.reload() }, 'Recharger')));
  });
  // Quitter la page avec une saisie en cours : le navigateur demande confirmation.
  window.addEventListener('beforeunload', (e) => {
    if (!departAutorise && courant && courant.nonEnregistre && courant.nonEnregistre()) e.preventDefault();
  });
  afficherAdresse(lireAdresse());
}

lancer();
