// Inventaire et objectifs (comme « 07 Inventaire chirurgical ») : pour chaque intervention, combien
// de fois elle a été faite, à quel niveau, et la progression vers son objectif.
// Filtres : spécialité, intervention, année, mois, établissement, service.
// Un appui sur une intervention ouvre le journal filtré sur elle.

import { surChangement } from '../donnees/depot.js';
import { NIVEAUX_PARTICIPATION, NIVEAUX_COURTS, MOIS, NON_CLASSEE } from '../donnees/modele.js';
import { inventaireFiltre, anneesConnues } from '../calculs/calculs.js';
import { aujourdhui } from '../calculs/dates.js';
import { comparerFr } from '../calculs/texte.js';
import { h, s, remplacer, idUnique, nombre, pourcentage, pluriel } from '../ui/dom.js';
import { vueActuelle, valeursListe, titre, nomEtablissement } from './commun.js';
import { COULEURS_NIVEAUX } from './rapport.js';

const CLES = ['specialite', 'intervention', 'annee', 'mois', 'etablissement', 'commune', 'service'];
const TRIS = [
  ['frequence', 'Les plus fréquentes d’abord'],
  ['specialite', 'Par spécialité'],
  ['objectifs', 'Objectifs les moins avancés d’abord'],
];

// Les filtres sont gardés tant que l'app est ouverte : on les retrouve en revenant du journal.
const filtres = Object.fromEntries(CLES.map((k) => [k, '']));
let tri = 'frequence';
let avecObjectifs = true;

const unique = (valeurs) => [...new Set(valeurs.filter(Boolean))];

function menu(etiquette, valeur, options, surChange, { tous = 'Tous' } = {}) {
  const id = idUnique('inventaire');
  const select = h('select', { id },
    tous ? h('option', { value: '' }, tous) : null,
    options.map(([v, l]) => h('option', { value: v, selected: String(valeur) === String(v) }, l)));
  select.addEventListener('change', () => surChange(select.value));
  return h('div', { class: 'champ' }, h('label', { for: id }, etiquette), select);
}

/** Barre empilée des niveaux de participation d'une intervention (SVG : pas d'attribut style). */
function barreNiveaux(g) {
  const total = g.parNiveau.reduce((t, n) => t + n, 0) + g.sansNiveau;
  if (!total) return null;
  let x = 0;
  const morceaux = [];
  // Chaque morceau a un contour : les niveaux les plus clairs restent visibles sur fond blanc.
  const contour = { stroke: '#5E9384', 'stroke-width': 1, 'vector-effect': 'non-scaling-stroke' };
  g.parNiveau.forEach((n, i) => {
    if (!n) return;
    const l = (n / total) * 100;
    morceaux.push(s('rect', { x, y: 0, width: l, height: 10, fill: COULEURS_NIVEAUX[i], ...contour }));
    x += l;
  });
  if (g.sansNiveau) morceaux.push(s('rect', { x, y: 0, width: (g.sansNiveau / total) * 100, height: 10, fill: '#FDE7D3', ...contour }));
  return s('svg', { class: 'barre-niveaux', viewBox: '0 0 100 10', preserveAspectRatio: 'none', 'aria-hidden': 'true' }, morceaux);
}

/** « Assistance 3 · Supervision directe 2 · sans niveau 1 ». */
function detailNiveaux(g) {
  const parties = [];
  g.parNiveau.forEach((n, i) => { if (n) parties.push(`${NIVEAUX_COURTS[NIVEAUX_PARTICIPATION[i]]} ${nombre(n)}`); });
  if (g.sansNiveau) parties.push(`sans niveau ${nombre(g.sansNiveau)}`);
  return parties.join(' · ');
}

/** Progression vers l'objectif : barre (SVG) et texte. */
function objectif(g) {
  if (!g.objectif) return null;
  const p = Math.min(1, g.realisees / g.objectif);
  const atteint = g.realisees >= g.objectif;
  return h('div', { class: 'inventaire-objectif' },
    s('svg', { class: 'barre-objectif', viewBox: '0 0 100 8', preserveAspectRatio: 'none', 'aria-hidden': 'true' },
      s('rect', { x: 0, y: 0, width: 100, height: 8, rx: 2, fill: '#E2EEEA' }),
      s('rect', { x: 0, y: 0, width: Math.round(100 * p), height: 8, rx: 2, fill: atteint ? '#1E6B34' : '#1D7A67' })),
    h('span', {}, `Objectif : ${nombre(g.realisees)} réalisée${g.realisees > 1 ? 's' : ''} sur ${nombre(g.objectif)} (${pourcentage(g.realisees / g.objectif)})`),
    atteint ? h('span', { class: 'badge badge-succes' }, 'Objectif atteint') : null);
}

/** Adresse du journal filtré sur une intervention, avec les filtres de l'inventaire. */
function lienJournal(g) {
  const p = new URLSearchParams({ intervention: g.nom });
  for (const k of ['annee', 'mois', 'etablissement', 'commune', 'service']) if (filtres[k]) p.set(k, filtres[k]);
  return `#/journal?${p.toString()}`;
}

function ligneInventaire(g) {
  const contenu = [
    h('div', { class: 'inventaire-entete' },
      h('span', { class: 'inventaire-nom' }, g.nom),
      h('span', { class: 'inventaire-total' }, g.total ? pluriel(g.total, 'fois', 'fois') : h('span', { class: 'badge' }, 'Pas encore faite'))),
    h('div', { class: 'discret' }, g.specialite === NON_CLASSEE ? `${NON_CLASSEE} (pas dans la liste des interventions)` : g.specialite),
    g.total ? barreNiveaux(g) : null,
    g.total ? h('div', { class: 'inventaire-detail' }, `${detailNiveaux(g)} — réalisées : ${nombre(g.realisees)}`) : null,
    objectif(g),
  ];
  if (!g.total) return h('li', {}, h('div', { class: 'inventaire-ligne' }, contenu));
  return h('li', {}, h('a', { class: 'inventaire-ligne', href: lienJournal(g), 'aria-label': `${g.nom} : ${pluriel(g.total, 'fois', 'fois')}, voir dans le journal` }, contenu));
}

function trier(groupes) {
  const liste = [...groupes];
  if (tri === 'specialite') {
    liste.sort((a, b) => {
      const na = a.specialite === NON_CLASSEE;
      const nb = b.specialite === NON_CLASSEE;
      if (na !== nb) return na ? 1 : -1;
      return comparerFr(a.specialite, b.specialite) || b.total - a.total || comparerFr(a.nom, b.nom);
    });
  } else if (tri === 'objectifs') {
    // Interventions avec objectif, de la moins avancée à la plus avancée ; les autres ensuite.
    const p = (g) => (g.objectif ? g.realisees / g.objectif : Infinity);
    liste.sort((a, b) => p(a) - p(b) || b.total - a.total || comparerFr(a.nom, b.nom));
  }
  return liste;
}

function legende() {
  return h('p', { class: 'legende legende-niveaux' },
    NIVEAUX_PARTICIPATION.map((n, i) => h('span', { class: 'legende-niveau' },
      h('span', { class: 'pastille', dataset: { n: String(i + 1) } }), NIVEAUX_COURTS[n])));
}

export function afficher(conteneur) {
  titre('Inventaire');
  const zoneFiltres = h('div', { class: 'repli-contenu' });
  const resumeFiltres = h('span', { class: 'facultatif' });
  const actifs = () => CLES.filter((k) => filtres[k]).length;
  const details = h('details', { class: 'repli', open: actifs() > 0 }, h('summary', {}, 'Filtres', resumeFiltres), zoneFiltres);
  const zoneResultats = h('div', { 'aria-live': 'polite' });

  function changer(cle, valeur) {
    filtres[cle] = valeur;
    rendre();
  }

  function rendreFiltres() {
    const vue = vueActuelle();
    const jour = aujourdhui();
    const specialites = unique([...valeursListe('specialites'), ...vue.lignes.map((l) => l.specialite)]);
    const interventions = unique([...vue.lignes.map((l) => l.nom), ...valeursListe('interventions')]).sort(comparerFr);
    const etablissements = unique([...valeursListe('etablissements'), ...vue.lignes.map((l) => l.etablissement)]);
    const services = unique([...valeursListe('services'), ...vue.lignes.map((l) => l.service)]);
    const communes = unique([...vue.communes.values(), filtres.commune]).sort(comparerFr);
    const annees = anneesConnues(vue.lignes, jour).reverse();
    const paires = (liste) => liste.map((v) => [v, v]);
    remplacer(zoneFiltres,
      menu('Spécialité', filtres.specialite, paires(specialites), (v) => changer('specialite', v), { tous: 'Toutes' }),
      menu('Intervention', filtres.intervention, paires(interventions), (v) => changer('intervention', v), { tous: 'Toutes' }),
      h('div', { class: 'ligne-champs' },
        menu('Année', filtres.annee, annees.map((a) => [a, String(a)]), (v) => changer('annee', v), { tous: 'Toutes' }),
        menu('Mois', filtres.mois, MOIS.map((m, i) => [i + 1, m]), (v) => changer('mois', v))),
      menu('Établissement', filtres.etablissement, etablissements.map((e) => [e, nomEtablissement(e)]), (v) => changer('etablissement', v)),
      communes.length ? menu('Commune', filtres.commune, paires(communes), (v) => changer('commune', v), { tous: 'Toutes' }) : null,
      menu('Service', filtres.service, paires(services), (v) => changer('service', v)),
      h('button', {
        type: 'button', class: 'bouton',
        onclick: () => { for (const k of CLES) filtres[k] = ''; rendre(); },
      }, 'Effacer les filtres'));
  }

  function rendreResultats() {
    const n = actifs();
    resumeFiltres.textContent = n ? ` · ${n} actif${n > 1 ? 's' : ''}` : '';
    const vue = vueActuelle();
    const inv = inventaireFiltre(vue, filtres, { avecObjectifs });
    const groupes = trier(inv.groupes);

    const resume = h('div', { class: 'tuiles tuiles-inventaire' },
      h('div', { class: 'tuile' }, h('span', { class: 'tuile-valeur' }, nombre(inv.interventions)),
        h('span', { class: 'tuile-libelle' }, inv.interventions > 1 ? 'interventions retenues' : 'intervention retenue')),
      h('div', { class: 'tuile' }, h('span', { class: 'tuile-valeur' }, nombre(inv.realisees)),
        h('span', { class: 'tuile-libelle' }, inv.realisees > 1 ? 'réalisées' : 'réalisée'),
        inv.interventions ? h('span', { class: 'tuile-detail' }, pourcentage(inv.realisees / inv.interventions)) : null),
      inv.objectifs.total ? h('div', { class: 'tuile' }, h('span', { class: 'tuile-valeur' }, `${nombre(inv.objectifs.atteints)}/${nombre(inv.objectifs.total)}`),
        h('span', { class: 'tuile-libelle' }, 'objectifs atteints')) : null);

    const options = h('div', { class: 'carte' },
      menu('Trier', tri, TRIS, (v) => { tri = v; rendreResultats(); }, { tous: null }),
      h('label', { class: 'case' },
        h('input', {
          type: 'checkbox', checked: avecObjectifs,
          onchange: (e) => { avecObjectifs = e.target.checked; rendreResultats(); },
        }),
        ' Montrer aussi les interventions pas encore faites qui ont un objectif'),
      h('p', { class: 'aide' }, 'Les objectifs se règlent dans Réglages → Listes → Interventions.'));

    let liste;
    if (!groupes.length) {
      liste = h('div', { class: 'carte vide' },
        h('p', {}, vue.lignes.length ? 'Aucune intervention ne correspond à ces filtres.' : 'Ton inventaire est vide pour l’instant.'),
        vue.lignes.length ? null : h('a', { class: 'bouton bouton-principal', href: '#/nouvelle' }, '＋ Nouvelle opération'));
    } else if (tri === 'specialite') {
      const blocs = [];
      let courante = null;
      let ul = null;
      for (const g of groupes) {
        if (g.specialite !== courante) {
          courante = g.specialite;
          ul = h('ul', { class: 'liste-simple' });
          blocs.push(h('h2', { class: 'titre-mois' }, courante), h('section', { class: 'carte' }, ul));
        }
        ul.append(ligneInventaire(g));
      }
      liste = blocs;
    } else {
      liste = h('section', { class: 'carte' }, h('ul', { class: 'liste-simple' }, groupes.map(ligneInventaire)));
    }

    remplacer(zoneResultats, resume, legende(), options, liste);
  }

  function rendre() {
    rendreFiltres();
    rendreResultats();
  }

  rendre();
  remplacer(conteneur,
    h('h1', {}, 'Inventaire et objectifs'),
    h('p', { class: 'discret' }, 'Chaque intervention compte une fois, quel que soit le nombre de gestes. « Réalisées » : supervision directe, supervision indirecte ou autonomie validée.'),
    details,
    zoneResultats);
  const desabonner = surChangement(rendre);
  return { detruire: desabonner };
}
