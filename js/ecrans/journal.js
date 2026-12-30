// Journal : toutes les opérations par date, avec recherche et filtres.
// Un appui sur une opération ouvre sa modification (et sa suppression, avec confirmation).
// « Exporter en CSV » enregistre les interventions affichées (recherche et filtres appliqués).

import { surChangement } from '../donnees/depot.js';
import { NIVEAUX_PARTICIPATION, MOIS } from '../donnees/modele.js';
import { passeFiltres, pointsACorriger } from '../calculs/calculs.js';
import { stagesDates, nomStage, datesStage, HORS_STAGE } from '../calculs/stages.js';
import { aujourdhui, libelleMois, iso, finDeMois, versFr } from '../calculs/dates.js';
import { comparerFr } from '../calculs/texte.js';
import { csvJournal, nomFichierCsv } from '../calculs/csv.js';
import { AVERTISSEMENT_SAUVEGARDE } from '../donnees/sauvegarde.js';
import { h, remplacer, idUnique, pluriel } from '../ui/dom.js';
import { dialogue, message, toast } from '../ui/composants.js';
import { telecharger } from '../ui/fichiers.js';
import { vueActuelle, operationsDepuisLignes, carteOperation, valeursListe, titre, nomEtablissement } from './commun.js';

const PAR_PAGE = 40;

// Les filtres sont gardés tant que l'app est ouverte : on les retrouve en revenant d'une modification.
// « mois » (un mois de toutes les années) n'arrive que depuis l'inventaire.
// « stage » : identifiant d'un stage, ou « hors » pour les interventions hors stage.
// « commune » (version 1.7) : commune de l'établissement, notée dans la liste des établissements.
const filtres = { recherche: '', debut: '', fin: '', specialite: '', intervention: '', niveau: '', etablissement: '', commune: '', service: '', stage: '', mois: '' };
const CLES_FILTRES = ['debut', 'fin', 'specialite', 'intervention', 'niveau', 'etablissement', 'commune', 'service', 'stage', 'mois'];
let pages = 1;

/**
 * Filtres reçus dans l'adresse (#/journal?intervention=…&annee=2026&mois=12…), depuis l'inventaire
 * ou les stages (#/journal?stage=…) :
 * ils remplacent les filtres en cours. Une année (et un mois) devient des dates Du / Au.
 * Renvoie vrai si l'adresse contenait des filtres.
 */
function filtresDepuisAdresse(requete) {
  if (!requete) return false;
  const cles = ['intervention', 'specialite', 'niveau', 'etablissement', 'commune', 'service', 'stage', 'annee', 'mois'];
  if (!cles.some((k) => requete.get(k))) return false;
  for (const k of [...CLES_FILTRES, 'recherche']) filtres[k] = '';
  for (const k of ['intervention', 'specialite', 'niveau', 'etablissement', 'commune', 'service', 'stage']) filtres[k] = requete.get(k) || '';
  const annee = Number(requete.get('annee'));
  const mois = Number(requete.get('mois'));
  const moisValide = Number.isInteger(mois) && mois >= 1 && mois <= 12;
  if (Number.isInteger(annee) && annee >= 1900 && annee <= 2999) {
    filtres.debut = iso(annee, moisValide ? mois : 1, 1);
    filtres.fin = moisValide ? finDeMois(filtres.debut) : iso(annee, 12, 31);
  } else if (moisValide) {
    filtres.mois = String(mois);
  }
  pages = 1;
  return true;
}

/** Menu de filtre. options : valeurs, ou paires [valeur, libellé]. */
function menu(etiquette, cle, options) {
  const id = idUnique('filtre');
  const paires = options.map((o) => (Array.isArray(o) ? o : [o, o]));
  const select = h('select', { id },
    h('option', { value: '' }, 'Tous'),
    paires.map(([v, l]) => h('option', { value: v, selected: filtres[cle] === v }, l)));
  select.addEventListener('change', () => { filtres[cle] = select.value; pages = 1; select.dispatchEvent(new CustomEvent('filtre', { bubbles: true })); });
  return h('div', { class: 'champ' }, h('label', { for: id }, etiquette), select);
}

function champDate(etiquette, cle) {
  const id = idUnique('filtre');
  const input = h('input', { type: 'date', id, value: filtres[cle] });
  input.addEventListener('change', () => { filtres[cle] = input.value; pages = 1; input.dispatchEvent(new CustomEvent('filtre', { bubbles: true })); });
  return h('div', { class: 'champ' }, h('label', { for: id }, etiquette), input);
}

/** Filtres en cours, en clair : « du 01/12/2026 au 31/12/2026 », « Appendicectomie », « stage STG-001 · … ». */
function descriptionFiltres(vue) {
  const parties = [];
  if (filtres.debut && filtres.fin) parties.push(`du ${versFr(filtres.debut)} au ${versFr(filtres.fin)}`);
  else if (filtres.debut) parties.push(`depuis le ${versFr(filtres.debut)}`);
  else if (filtres.fin) parties.push(`jusqu’au ${versFr(filtres.fin)}`);
  if (filtres.mois) parties.push(`${MOIS[Number(filtres.mois) - 1].toLowerCase()}, toutes les années`);
  for (const k of ['specialite', 'intervention', 'niveau', 'etablissement', 'service']) if (filtres[k]) parties.push(filtres[k]);
  if (filtres.commune) parties.push(`commune ${filtres.commune}`);
  if (filtres.stage === 'hors') parties.push(HORS_STAGE);
  else if (filtres.stage) {
    const st = vue.stages.find((x) => x.id === filtres.stage);
    parties.push(st ? `stage ${nomStage(st)}` : 'stage supprimé');
  }
  return parties;
}

/**
 * Télécharge les interventions affichées en CSV, après l'avertissement « données médicales »
 * (le même que pour la sauvegarde). Ordre du classeur : la plus ancienne d'abord.
 */
async function exporterCsv(lignes, description) {
  const nom = nomFichierCsv(aujourdhui());
  const ok = await dialogue({
    titre: 'Exporter en CSV',
    contenu: [
      h('p', {}, `${pluriel(lignes.length, 'intervention')}${description.length ? ` (${description.join(' · ')})` : ', tout le journal'}, à ouvrir dans Excel ou Google Sheets.`),
      message('alerte', 'Données médicales', [AVERTISSEMENT_SAUVEGARDE]),
      h('p', { class: 'aide' }, `Le fichier s’appelle ${nom}. Sur Android, il arrive dans « Téléchargements ».`),
    ],
    boutons: [
      { libelle: 'Annuler', valeur: false },
      { libelle: 'Télécharger', valeur: true, classe: 'bouton-principal' },
    ],
  });
  if (ok !== true) return;
  telecharger(nom, csvJournal([...lignes].reverse(), vueActuelle()), 'text/csv;charset=utf-8');
  toast('Fichier CSV enregistré.');
}

export function afficher(conteneur, { requete } = {}) {
  titre('Journal');
  const depuisAdresse = filtresDepuisAdresse(requete);
  if (depuisAdresse) {
    // L'adresse redevient #/journal : en revenant d'une opération, on retrouve les filtres choisis ensuite.
    history.replaceState(null, '', '#/journal');
  }
  const zoneResultats = h('div', { 'aria-live': 'polite' });
  const idRecherche = idUnique('recherche');
  const recherche = h('input', {
    type: 'search', id: idRecherche, value: filtres.recherche, autocomplete: 'off', enterKeyHint: 'search',
    placeholder: 'Intervention, diagnostic, lieu, INT-…',
  });
  let minuteur = null;
  recherche.addEventListener('input', () => {
    clearTimeout(minuteur);
    minuteur = setTimeout(() => { filtres.recherche = recherche.value; pages = 1; rendreResultats(); }, 200);
  });

  function filtresActifs() {
    return CLES_FILTRES.filter((k) => filtres[k]).length;
  }
  const resumeFiltres = h('span', { class: 'facultatif' });
  const zoneFiltres = h('div', { class: 'repli-contenu' });
  // Venant de l'inventaire ou d'un stage, le bloc reste fermé pour montrer tout de suite les résultats.
  const details = h('details', { class: 'repli', open: filtresActifs() > 0 && !depuisAdresse },
    h('summary', {}, 'Filtres', resumeFiltres), zoneFiltres);
  details.addEventListener('filtre', () => rendreResultats());

  function rendreFiltres() {
    const vue = vueActuelle();
    const etablissements = [...new Set([...valeursListe('etablissements'), ...vue.lignes.map((l) => l.etablissement).filter(Boolean)])]
      .map((e) => [e, nomEtablissement(e)]);
    const communes = [...new Set([...vue.communes.values(), filtres.commune].filter(Boolean))].sort(comparerFr);
    const services = [...new Set([...valeursListe('services'), ...vue.lignes.map((l) => l.service).filter(Boolean)])];
    const specialites = [...new Set([...valeursListe('specialites'), ...vue.lignes.map((l) => l.specialite).filter(Boolean)])];
    const interventions = [...new Set([...vue.lignes.map((l) => l.nom).filter(Boolean), filtres.intervention].filter(Boolean))].sort(comparerFr);
    // Stages, le plus récent d'abord, puis « Hors stage ».
    const stages = stagesDates(vue.stages).reverse().map((st) => [st.id, `${nomStage(st)} (${datesStage(st)})`]);
    remplacer(zoneFiltres,
      h('div', { class: 'ligne-champs' }, champDate('Du', 'debut'), champDate('Au', 'fin')),
      filtres.mois ? h('p', { class: 'message message-info' }, `Mois de ${MOIS[Number(filtres.mois) - 1].toLowerCase()}, toutes les années (choisi dans l’inventaire).`) : null,
      menu('Spécialité', 'specialite', specialites),
      menu('Intervention', 'intervention', interventions),
      menu('Niveau de participation', 'niveau', NIVEAUX_PARTICIPATION),
      menu('Établissement', 'etablissement', etablissements),
      communes.length ? menu('Commune', 'commune', communes) : null,
      menu('Service', 'service', services),
      stages.length || filtres.stage ? menu('Stage', 'stage', [...stages, ['hors', HORS_STAGE]]) : null,
      h('button', {
        type: 'button', class: 'bouton',
        onclick: effacerFiltres,
      }, 'Effacer les filtres'));
  }

  function effacerFiltres() {
    for (const k of CLES_FILTRES) filtres[k] = '';
    pages = 1;
    rendreFiltres();
    rendreResultats();
  }

  function rendreResultats() {
    const n = filtresActifs();
    resumeFiltres.textContent = n ? ` · ${n} actif${n > 1 ? 's' : ''}` : '';
    const vue = vueActuelle();
    const { statuts } = pointsACorriger(vue, aujourdhui());
    const f = { ...filtres };
    const lignes = vue.lignes.filter((l) => passeFiltres(l, f));
    const idsOps = new Set(lignes.map((l) => l.operation.id));
    // Une opération qui correspond est montrée en entier (toutes ses interventions).
    const ops = operationsDepuisLignes(vue.lignes.filter((l) => idsOps.has(l.operation.id)));
    if (!vue.lignes.length) {
      remplacer(zoneResultats, h('div', { class: 'carte vide' },
        h('p', {}, 'Ton journal est vide.'),
        h('a', { class: 'bouton bouton-principal', href: '#/nouvelle' }, '＋ Nouvelle opération')));
      return;
    }
    const visibles = ops.slice(0, pages * PAR_PAGE);
    const blocs = [];
    let moisCourant = null;
    let liste = null;
    for (const o of visibles) {
      const cle = o.operation.date ? o.operation.date.slice(0, 7) : 'sans-date';
      if (cle !== moisCourant) {
        moisCourant = cle;
        liste = h('ul', { class: 'liste-simple' });
        blocs.push(h('h2', { class: 'titre-mois' }, cle === 'sans-date' ? 'Sans date' : libelleMois(cle, MOIS)), h('section', { class: 'carte' }, liste));
      }
      liste.append(h('li', {}, carteOperation(o, statuts)));
    }
    const description = n ? descriptionFiltres(vue) : [];
    const pourCsv = filtres.recherche.trim() ? [`recherche « ${filtres.recherche.trim()} »`, ...description] : description;
    remplacer(zoneResultats,
      description.length ? h('div', { class: 'filtres-resume' },
        h('p', {}, h('strong', {}, 'Filtres : '), description.join(' · ')),
        h('button', { type: 'button', class: 'bouton-lien', onclick: effacerFiltres }, 'Effacer')) : null,
      h('div', { class: 'journal-compte' },
        h('p', { class: 'discret' }, lignes.length
          ? `${pluriel(lignes.length, 'intervention')} dans ${pluriel(ops.length, 'opération')}`
          : 'Aucune intervention ne correspond à ta recherche.'),
        lignes.length ? h('button', {
          type: 'button', class: 'bouton-lien',
          onclick: () => exporterCsv(lignes, pourCsv),
        }, 'Exporter en CSV') : null),
      blocs,
      ops.length > visibles.length ? h('button', {
        type: 'button', class: 'bouton bouton-plein',
        onclick: () => { pages += 1; rendreResultats(); },
      }, `Afficher plus (${pluriel(ops.length - visibles.length, 'opération')} restante${ops.length - visibles.length > 1 ? 's' : ''})`) : null);
  }

  rendreFiltres();
  rendreResultats();
  remplacer(conteneur,
    h('h1', {}, 'Journal'),
    h('div', { class: 'champ' }, h('label', { for: idRecherche }, 'Rechercher'), recherche),
    details,
    zoneResultats);
  const desabonner = surChangement(() => { rendreFiltres(); rendreResultats(); });
  return { detruire: () => { desabonner(); clearTimeout(minuteur); } };
}
