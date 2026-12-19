// Journal : toutes les opérations par date, avec recherche et filtres.
// Un appui sur une opération ouvre sa modification (et sa suppression, avec confirmation).

import { surChangement } from '../donnees/depot.js';
import { NIVEAUX_PARTICIPATION, MOIS } from '../donnees/modele.js';
import { passeFiltres, pointsACorriger } from '../calculs/calculs.js';
import { aujourdhui, libelleMois } from '../calculs/dates.js';
import { h, remplacer, idUnique, pluriel } from '../ui/dom.js';
import { vueActuelle, operationsDepuisLignes, carteOperation, valeursListe, titre } from './commun.js';

const PAR_PAGE = 40;

// Les filtres sont gardés tant que l'app est ouverte : on les retrouve en revenant d'une modification.
const filtres = { recherche: '', debut: '', fin: '', specialite: '', niveau: '', etablissement: '', service: '' };
let pages = 1;

function menu(etiquette, cle, options) {
  const id = idUnique('filtre');
  const select = h('select', { id },
    h('option', { value: '' }, 'Tous'),
    options.map((o) => h('option', { value: o, selected: filtres[cle] === o }, o)));
  select.addEventListener('change', () => { filtres[cle] = select.value; pages = 1; select.dispatchEvent(new CustomEvent('filtre', { bubbles: true })); });
  return h('div', { class: 'champ' }, h('label', { for: id }, etiquette), select);
}

function champDate(etiquette, cle) {
  const id = idUnique('filtre');
  const input = h('input', { type: 'date', id, value: filtres[cle] });
  input.addEventListener('change', () => { filtres[cle] = input.value; pages = 1; input.dispatchEvent(new CustomEvent('filtre', { bubbles: true })); });
  return h('div', { class: 'champ' }, h('label', { for: id }, etiquette), input);
}

export function afficher(conteneur) {
  titre('Journal');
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
    return ['debut', 'fin', 'specialite', 'niveau', 'etablissement', 'service'].filter((k) => filtres[k]).length;
  }
  const resumeFiltres = h('span', { class: 'facultatif' });
  const zoneFiltres = h('div', { class: 'repli-contenu' });
  const details = h('details', { class: 'repli', open: filtresActifs() > 0 },
    h('summary', {}, 'Filtres', resumeFiltres), zoneFiltres);
  details.addEventListener('filtre', () => rendreResultats());

  function rendreFiltres() {
    const vue = vueActuelle();
    const etablissements = [...new Set([...valeursListe('etablissements'), ...vue.lignes.map((l) => l.etablissement).filter(Boolean)])];
    const services = [...new Set([...valeursListe('services'), ...vue.lignes.map((l) => l.service).filter(Boolean)])];
    const specialites = [...new Set([...valeursListe('specialites'), ...vue.lignes.map((l) => l.specialite).filter(Boolean)])];
    remplacer(zoneFiltres,
      h('div', { class: 'ligne-champs' }, champDate('Du', 'debut'), champDate('Au', 'fin')),
      menu('Spécialité', 'specialite', specialites),
      menu('Niveau de participation', 'niveau', NIVEAUX_PARTICIPATION),
      menu('Établissement', 'etablissement', etablissements),
      menu('Service', 'service', services),
      h('button', {
        type: 'button', class: 'bouton',
        onclick: () => {
          for (const k of Object.keys(filtres)) if (k !== 'recherche') filtres[k] = '';
          pages = 1;
          rendreFiltres();
          rendreResultats();
        },
      }, 'Effacer les filtres'));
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
    remplacer(zoneResultats,
      h('p', { class: 'discret' }, lignes.length
        ? `${pluriel(lignes.length, 'intervention')} dans ${pluriel(ops.length, 'opération')}`
        : 'Aucune intervention ne correspond à ta recherche.'),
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
