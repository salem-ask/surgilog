// Bilans et rapport PDF : le bilan d'une période, à imprimer ou à enregistrer en PDF (Imprimer →
// Enregistrer au format PDF), sur Android comme sur ordinateur. Sans bibliothèque : une page avec un
// style d'impression A4 (css/app.css, @media print). Textes libres : seulement ceux des interventions,
// dans « Détail des interventions » (case cochée d'office, voir js/calculs/rapport.js). Jamais :
// commentaires, contenu des notes et des fiches, règles d'or, objectifs et bilans de stage.

import { etat } from '../donnees/depot.js';
import { NIVEAUX_PARTICIPATION, MOIS, NON_CLASSEE, formaterNumero } from '../donnees/modele.js';
import { TYPES_PERIODE, anneesConnues, anneeFormation } from '../calculs/calculs.js';
import { contenuRapport, choixParDefaut, lireChoix, parametresChoix } from '../calculs/rapport.js';
import { STATUTS_EVALUATION } from '../calculs/competences.js';
import { nomStage, datesStage } from '../calculs/stages.js';
import { aujourdhui, versFr, libelleMois } from '../calculs/dates.js';
import { h, s, remplacer, idUnique, nombre, pourcentage } from '../ui/dom.js';
import { vueActuelle, titre } from './commun.js';

/** Couleurs des niveaux de participation, du plus clair au plus foncé (comme le classeur). */
export const COULEURS_NIVEAUX = ['#EEF6F3', '#D3EEE7', '#AEDDD0', '#7CC4B1', '#1F7D6A', '#0E5F52'];
const COULEUR = '#1D7A67';
const COULEUR_CLAIRE = '#7CC4B1';
const COULEUR_FONCEE = '#0E5F52';
const TEXTE = '#1F2933';
const GRIS = '#5F6B7A';
const MOIS_COURTS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
const BARRES_MAX = 8;
/** Un tableau d'au plus ce nombre de lignes n'est jamais coupé entre deux pages. */
const LIGNES_INSECABLES = 14;

// Le dernier choix de période est gardé tant que l'app est ouverte.
let dernierChoix = null;

// ------------------------------------------------------------ graphiques SVG

/** Barres horizontales, l'étiquette au-dessus de chaque barre (lisible sur téléphone comme sur papier). */
function barresHorizontales(elements, { titre: titreGraphique }) {
  const largeur = 360;
  const hauteurLigne = 34;
  const max = Math.max(1, ...elements.map((e) => e.valeur));
  const zone = 300;
  const enfants = [];
  elements.forEach((e, i) => {
    const y = i * hauteurLigne;
    const l = Math.max(e.valeur > 0 ? 2 : 0, Math.round((e.valeur / max) * zone));
    enfants.push(
      s('text', { x: 0, y: y + 12, 'font-size': 12, fill: TEXTE }, e.libelle.length > 52 ? `${e.libelle.slice(0, 51)}…` : e.libelle),
      s('rect', { x: 0, y: y + 17, width: zone, height: 11, rx: 2, fill: '#EEF6F3' }),
      s('rect', { x: 0, y: y + 17, width: l, height: 11, rx: 2, fill: e.couleur || COULEUR, stroke: e.couleur ? '#5E9384' : null, 'stroke-width': e.couleur ? 0.6 : null }),
      s('text', { x: Math.min(l + 6, zone + 6), y: y + 27, 'font-size': 12, 'font-weight': 700, fill: TEXTE }, e.texteValeur ?? String(e.valeur)),
    );
  });
  return s('svg', {
    class: 'graphique', viewBox: `0 0 ${largeur} ${elements.length * hauteurLigne}`, role: 'img', 'aria-label': titreGraphique,
  }, enfants);
}

/** Colonnes : interventions (clair) et réalisées (foncé) par mois ou par année. */
function colonnes(evolution, { parAnnee, titre: titreGraphique }) {
  const largeur = 360;
  const hauteur = 170;
  const gauche = 26;
  const haut = 14;
  const bas = 146;
  const n = evolution.length;
  const pas = (largeur - gauche) / Math.max(1, n);
  const barre = Math.max(3, Math.min(28, pas * 0.68));
  const max = Math.max(1, ...evolution.map((e) => e.interventions));
  const y = (v) => bas - (v / max) * (bas - haut);
  const etiquetteTous = Math.ceil(n / 12);
  const enfants = [
    s('line', { x1: gauche, y1: bas, x2: largeur, y2: bas, stroke: '#C2D8D1', 'stroke-width': 1 }),
    s('line', { x1: gauche, y1: haut, x2: largeur, y2: haut, stroke: '#E2EEEA', 'stroke-width': 1, 'stroke-dasharray': '3 3' }),
    s('text', { x: gauche - 4, y: haut + 4, 'font-size': 10, fill: GRIS, 'text-anchor': 'end' }, String(max)),
    s('text', { x: gauche - 4, y: bas + 3, 'font-size': 10, fill: GRIS, 'text-anchor': 'end' }, '0'),
  ];
  evolution.forEach((e, i) => {
    const x = gauche + i * pas + (pas - barre) / 2;
    if (e.interventions > 0) {
      enfants.push(s('rect', { x, y: y(e.interventions), width: barre, height: bas - y(e.interventions), fill: COULEUR_CLAIRE }));
    }
    if (e.realisees > 0) {
      enfants.push(s('rect', { x, y: y(e.realisees), width: barre, height: bas - y(e.realisees), fill: COULEUR_FONCEE }));
    }
    if (n <= 12 && e.interventions > 0) {
      enfants.push(s('text', { x: x + barre / 2, y: y(e.interventions) - 3, 'font-size': 10, fill: TEXTE, 'text-anchor': 'middle' }, String(e.interventions)));
    }
    if (i % etiquetteTous === 0) {
      let etiquette = e.cle;
      if (!parAnnee) {
        const [a, m] = e.cle.split('-');
        etiquette = n <= 12 ? MOIS_COURTS[Number(m) - 1] : `${m}/${a.slice(2)}`;
      }
      enfants.push(s('text', { x: x + barre / 2, y: bas + 14, 'font-size': 10, fill: GRIS, 'text-anchor': 'middle' }, etiquette));
    }
  });
  return s('svg', { class: 'graphique', viewBox: `0 0 ${largeur} ${hauteur}`, role: 'img', 'aria-label': titreGraphique }, enfants);
}

// ------------------------------------------------------------ tableaux

/** Tableau du rapport. colonnes : [{ titre, nombre? }] ; lignes : tableaux de cellules ; total : ligne en pied. */
function tableau(colonnesTableau, lignes, { total = null, classe = '' } = {}) {
  const cellule = (tag, c, v) => h(tag, { class: c.nombre ? 'nombre' : null, scope: tag === 'th' ? 'col' : null }, v);
  return h('div', { class: lignes.length <= LIGNES_INSECABLES ? 'tableau-defile insecable' : 'tableau-defile' },
    h('table', { class: `tableau-rapport ${classe}`.trim() },
      h('thead', {}, h('tr', {}, colonnesTableau.map((c) => cellule('th', c, c.titre)))),
      h('tbody', {}, lignes.map((l) => h('tr', {}, l.map((v, i) => cellule('td', colonnesTableau[i], v))))),
      total ? h('tfoot', {}, h('tr', {}, total.map((v, i) => cellule('td', colonnesTableau[i], v)))) : null));
}

/**
 * Section du rapport. tete (graphique ou tableau court) reste sur la même page que le titre ;
 * insecable : toute la section reste sur une page. Un long tableau peut continuer sur la page suivante.
 */
function section(numero, titreSection, { tete = null, insecable = false } = {}, ...suite) {
  return h('section', { class: insecable ? 'rapport-section insecable' : 'rapport-section' },
    h('div', { class: 'rapport-tete' }, h('h3', {}, `${numero}. ${titreSection}`), tete),
    suite);
}


function repartitionTableau(premiere, groupes, libelle = (g) => g.cle) {
  return tableau(
    [{ titre: premiere }, { titre: 'Interventions', nombre: true }, { titre: 'Réalisées', nombre: true }, { titre: 'Part', nombre: true }],
    groupes.map((g) => [libelle(g), nombre(g.interventions), nombre(g.realisees), pourcentage(g.part)]),
  );
}

/** Petite barre de progression vers l'objectif (dessinée en SVG pour s'imprimer avec ses couleurs). */
function barreProgression(progression) {
  if (progression === null) return '';
  const p = Math.min(1, progression);
  return h('span', { class: 'progression' },
    s('svg', { class: 'barre-progression', viewBox: '0 0 60 8', 'aria-hidden': 'true' },
      s('rect', { x: 0, y: 0, width: 60, height: 8, rx: 2, fill: '#E2EEEA' }),
      s('rect', { x: 0, y: 0, width: Math.round(60 * p), height: 8, rx: 2, fill: progression >= 1 ? '#1E6B34' : COULEUR })),
    ` ${pourcentage(progression)}`);
}

// ------------------------------------------------------------ le rapport

function rapport(contenu, { jour, nomInterne }) {
  const { periode, stats, evolution, parAnnee, inventaire, objectifs, evaluations, competences, notes, fiches, stages, horsStage, detail } = contenu;
  const entete = h('header', { class: 'rapport-entete' },
    h('p', { class: 'rapport-marque' }, 'SURGILOG'),
    h('h2', { class: 'rapport-titre' }, 'Bilan de formation chirurgicale'),
    h('dl', { class: 'rapport-infos' },
      nomInterne ? [h('dt', {}, 'Interne'), h('dd', {}, nomInterne)] : null,
      h('dt', {}, 'Période'), h('dd', {}, `${periode.libelle} (du ${versFr(periode.debut)} au ${versFr(periode.fin)})`),
      h('dt', {}, 'Édité le'), h('dd', {}, versFr(jour))));

  const visa = h('section', { class: 'visa' },
    h('h3', {}, 'Visa de l’encadreur'),
    h('div', { class: 'visa-lignes' },
      h('p', {}, 'Nom et fonction :'),
      h('p', {}, 'Date :'),
      h('p', { class: 'visa-signature' }, 'Signature et cachet :')));
  const avecDetail = Boolean(detail && detail.length);
  const pied = h('p', { class: 'rapport-pied' }, `Établi avec SURGILOG le ${versFr(jour)}. `
    + (avecDetail ? 'Données anonymisées : ni nom ni numéro de patient.' : 'Ce bilan ne contient aucune donnée patient.'));

  if (contenu.vide) {
    return h('article', { class: 'rapport', 'aria-label': 'Rapport' }, entete,
      h('p', { class: 'rapport-vide' }, 'Aucune intervention, évaluation ni note enregistrée pendant cette période.'), pied);
  }

  // Les sections sont numérotées dans l'ordre où elles apparaissent.
  let numero = 0;
  const sec = (...args) => { numero += 1; return section(numero, ...args); };
  const avecInterventions = stats.interventions > 0;

  const synthese = [['Interventions enregistrées', nombre(stats.interventions)]];
  if (avecInterventions) {
    synthese.push(
      ['dont réalisées (supervision directe, indirecte ou autonomie)', `${nombre(stats.realisees)} (${pourcentage(stats.realisees / stats.interventions)})`],
      ['Opérations', nombre(stats.operations)],
      ['Gestes techniques enregistrés', nombre(stats.gestes)],
      ['Répétitions de gestes (case vide = 1)', nombre(stats.repetitions)],
      ['Spécialités pratiquées', nombre(stats.specialites)],
      ['Établissements fréquentés', nombre(stats.etablissements)],
      ...(stats.communes ? [['Communes (des établissements)', nombre(stats.communes)]] : []),
      ['Temps opératoire cumulé (une fois par opération)', `${nombre(stats.heures, 1)} h`],
    );
    if (objectifs.total) synthese.push(['Objectifs atteints (inventaire)', `${nombre(objectifs.atteints)} sur ${nombre(objectifs.total)}`]);
    if (stats.sansNiveau) synthese.push(['Interventions sans niveau de participation', nombre(stats.sansNiveau)]);
  }
  synthese.push(
    ['Évaluations de compétences', nombre(competences.evaluations)],
    ['Compétences validées par un encadreur', nombre(competences.validees)],
    ['Notes rédigées', nombre(notes)],
  );
  if (fiches) synthese.push(['Fiches d’interventions rédigées (toutes périodes)', nombre(fiches)]);

  const sections = [
    sec('Synthèse', {
      tete: tableau([{ titre: 'Indicateur' }, { titre: 'Valeur', nombre: true }], synthese, { classe: 'tableau-synthese' }),
      insecable: true,
    }),
  ];

  if (avecInterventions) {
    const niveaux = stats.parNiveau.map((n, i) => ({ libelle: n.niveau, valeur: n.interventions, couleur: COULEURS_NIVEAUX[i], texteValeur: `${n.interventions} (${pourcentage(n.part)})` }));
    const totalEvolution = evolution.reduce((t, e) => ({
      interventions: t.interventions + e.interventions, realisees: t.realisees + e.realisees, gestes: t.gestes + e.gestes,
    }), { interventions: 0, realisees: 0, gestes: 0 });
    const libelleEvolution = (e) => (parAnnee ? e.cle : libelleMois(e.cle, MOIS));
    // Sur une longue période, le tableau ne garde que les mois avec une activité (le graphique les montre tous).
    const moisActifs = !parAnnee && evolution.length > 12;
    const lignesEvolution = moisActifs ? evolution.filter((e) => e.interventions || e.gestes) : evolution;

    sections.push(
      sec('Par niveau de participation',
        { tete: barresHorizontales(niveaux, { titre: 'Interventions par niveau de participation' }) },
        tableau([{ titre: 'Niveau' }, { titre: 'Interventions', nombre: true }, { titre: 'Part', nombre: true }],
          stats.parNiveau.map((n) => [n.niveau, nombre(n.interventions), pourcentage(n.part)]),
          { total: ['Total', nombre(stats.interventions - stats.sansNiveau), stats.interventions > stats.sansNiveau ? '100 %' : ''] })),
      sec(parAnnee ? 'Année par année' : 'Mois par mois', {
        tete: [
          colonnes(evolution, { parAnnee, titre: parAnnee ? 'Interventions par année' : 'Interventions par mois' }),
          h('p', { class: 'legende' },
            h('span', { class: 'pastille pastille-claire' }), 'Interventions ', h('span', { class: 'pastille pastille-foncee' }), 'dont réalisées'),
        ],
      },
        moisActifs ? h('p', { class: 'aide' }, 'Tableau : seulement les mois avec au moins une intervention ou un geste.') : null,
        tableau([{ titre: parAnnee ? 'Année' : 'Mois' }, { titre: 'Interventions', nombre: true }, { titre: 'Réalisées', nombre: true }, { titre: 'Gestes', nombre: true }],
          lignesEvolution.map((e) => [libelleEvolution(e), nombre(e.interventions), nombre(e.realisees), nombre(e.gestes)]),
          { total: ['Total', nombre(totalEvolution.interventions), nombre(totalEvolution.realisees), nombre(totalEvolution.gestes)] })),
      sec('Par spécialité', {
        tete: barresHorizontales(stats.parSpecialite.slice(0, BARRES_MAX).map((g) => ({ libelle: g.cle, valeur: g.interventions })),
          { titre: 'Interventions par spécialité' }),
      },
        stats.parSpecialite.length > BARRES_MAX ? h('p', { class: 'aide' }, `Graphique : les ${BARRES_MAX} spécialités les plus fréquentes.`) : null,
        repartitionTableau('Spécialité', stats.parSpecialite)),
      // Version 1.7 : la commune de chaque établissement (celle notée dans la liste, jamais celle d'un patient).
      sec('Par établissement', { insecable: stats.parEtablissement.length <= LIGNES_INSECABLES },
        repartitionTableau('Établissement', stats.parEtablissement,
          (g) => (g.commune ? h('span', {}, g.cle, h('span', { class: 'sous-ligne' }, g.commune)) : g.cle))),
      stats.parCommune.length ? sec('Par commune', { insecable: stats.parCommune.length <= LIGNES_INSECABLES },
        h('p', { class: 'aide' }, 'Commune de l’établissement, notée dans Réglages → Listes → Établissements.'),
        repartitionTableau('Commune', stats.parCommune)) : null,
      sec('Par service', { insecable: stats.parService.length <= LIGNES_INSECABLES },
        repartitionTableau('Service', stats.parService)),
      sec('Inventaire par intervention', {
        tete: h('p', { class: 'aide' }, 'Chaque intervention compte une fois, quel que soit le nombre de gestes. Atteint = réalisées pendant la période ÷ objectif.'),
        insecable: inventaire.length <= LIGNES_INSECABLES,
      },
        tableau(
          [{ titre: 'Intervention' }, { titre: 'Spécialité' }, { titre: 'Total', nombre: true }, { titre: 'Réalisées', nombre: true },
            { titre: 'Objectif', nombre: true }, { titre: 'Atteint', nombre: true }],
          inventaire.map((g) => [g.nom, g.specialite === NON_CLASSEE ? h('span', { class: 'discret' }, NON_CLASSEE) : g.specialite,
            nombre(g.total), nombre(g.realisees), g.objectif ? nombre(g.objectif) : '–', barreProgression(g.progression)]),
          { classe: 'tableau-inventaire' })),
    );
  }

  if (evaluations.length) {
    sections.push(sec('Compétences évaluées pendant la période', {
      tete: h('p', { class: 'aide' }, 'Une compétence n’est validée qu’avec le niveau « Validé par l’encadreur », le nom de l’encadreur et la date.'),
      insecable: evaluations.length <= LIGNES_INSECABLES,
    },
      tableau(
        [{ titre: 'Compétence et date' }, { titre: 'Niveau' }, { titre: 'Évaluée par' }],
        evaluations.map((e) => [
          [e.competence, h('span', { class: 'discret bloc' }, versFr(e.date))],
          [e.niveau || '–',
            e.statut === STATUTS_EVALUATION.validee ? h('span', { class: 'mention-validee' }, ' ✓ validée') : null,
            e.statut === STATUTS_EVALUATION.incomplete ? h('span', { class: 'discret' }, ' (non validée : sans encadreur)') : null],
          e.encadreur || STATUTS_EVALUATION.auto,
        ]),
        { classe: 'tableau-competences' })));
  }

  if (stages.length) {
    const lignesStages = stages.map(({ stage, interventions }) => [
      [nomStage(stage), stage.specialite ? h('span', { class: 'discret bloc' }, stage.specialite) : null],
      datesStage(stage),
      nombre(interventions),
    ]);
    if (horsStage) lignesStages.push([h('span', { class: 'discret' }, 'Hors stage'), '', nombre(horsStage)]);
    sections.push(sec('Stages de la période', { insecable: lignesStages.length <= LIGNES_INSECABLES },
      tableau([{ titre: 'Stage' }, { titre: 'Dates' }, { titre: 'Interventions', nombre: true }], lignesStages)));
  }

  if (avecDetail) {
    sections.push(sec('Détail des interventions', {
      tete: h('p', { class: 'aide' }, 'De la plus ancienne à la plus récente. Seules les cases remplies sont reprises.'),
    },
      h('ol', { class: 'detail-interventions' }, detail.map((d) => h('li', { class: 'detail-intervention' },
        h('p', { class: 'detail-titre' },
          h('strong', {}, d.nom), ` · ${versFr(d.date)}`, h('span', { class: 'discret' }, ` · ${formaterNumero('INT', d.numero)}`)),
        h('p', { class: 'discret' }, [d.niveau || 'Niveau à compléter', d.specialite].filter(Boolean).join(' · ')),
        d.gestes.length || d.textes.length ? h('dl', { class: 'detail-textes' },
          d.gestes.length ? [h('dt', {}, 'Gestes techniques'), h('dd', {}, d.gestes.join(' · '))] : null,
          d.textes.map(([libelle, texte]) => [h('dt', {}, libelle), h('dd', {}, texte)])) : null)))));
  }

  return h('article', { class: 'rapport', 'aria-label': 'Rapport' }, entete, sections, visa, pied);
}

// ------------------------------------------------------------ choix de la période

function menu(etiquette, valeur, options, surChange) {
  const id = idUnique('periode');
  const select = h('select', { id }, options.map(([v, l]) => h('option', { value: v, selected: String(valeur) === String(v) }, l)));
  select.addEventListener('change', () => surChange(select.value));
  return h('div', { class: 'champ' }, h('label', { for: id }, etiquette), select);
}

function champDate(etiquette, valeur, surChange) {
  const id = idUnique('periode');
  const input = h('input', { type: 'date', id, value: valeur || '' });
  input.addEventListener('change', () => { if (input.value) surChange(input.value); });
  return h('div', { class: 'champ' }, h('label', { for: id }, etiquette), input);
}

export function afficher(conteneur, { requete }) {
  titre('Bilans');
  const jour = aujourdhui();
  const vue = vueActuelle();
  const base = dernierChoix || choixParDefaut(jour, vue.debut);
  let choix = lireChoix(requete || new URLSearchParams(), base);

  const zoneChamps = h('div', { class: 'grille-periode' });
  const zoneRapport = h('div', { 'aria-live': 'polite' });
  const bouton = h('button', { type: 'button', class: 'bouton bouton-principal bouton-plein' }, 'Imprimer ou enregistrer en PDF');

  function changer(cle, valeur) {
    choix = { ...choix, [cle]: ['type', 'du', 'au', 'detail'].includes(cle) ? valeur : Number(valeur) };
    dernierChoix = choix;
    // L'adresse garde la période choisie (sans recharger l'écran).
    history.replaceState(null, '', `#/rapport?${parametresChoix(choix)}`);
    rendre();
  }

  function rendreChamps() {
    const annees = anneesConnues(vue.lignes, jour).map((a) => [a, String(a)]);
    const derniereDate = vue.lignes.reduce((m, l) => (l.date && l.date > m ? l.date : m), jour);
    const nbAnnees = Math.max(1, Number((anneeFormation(derniereDate, vue.debut) || 'A1').slice(1)) || 1);
    const champs = [menu('Période', choix.type, TYPES_PERIODE, (v) => changer('type', v))];
    if (choix.type === 'mois') {
      champs.push(menu('Mois', choix.mois, MOIS.map((m, i) => [i + 1, m]), (v) => changer('mois', v)));
    }
    if (choix.type === 'trimestre') {
      champs.push(menu('Trimestre', choix.trimestre, [[1, 'T1 (janvier à mars)'], [2, 'T2 (avril à juin)'], [3, 'T3 (juillet à septembre)'], [4, 'T4 (octobre à décembre)']], (v) => changer('trimestre', v)));
    }
    if (['mois', 'trimestre', 'annee'].includes(choix.type)) {
      champs.push(menu('Année', choix.annee, annees, (v) => changer('annee', v)));
    }
    if (choix.type === 'anneeFormation') {
      const options = Array.from({ length: Math.max(nbAnnees, choix.numero) }, (_, i) => [i + 1, `A${i + 1}`]);
      champs.push(menu('Année de formation', choix.numero, options, (v) => changer('numero', v)));
    }
    if (choix.type === 'dates') {
      champs.push(champDate('Du', choix.du, (v) => changer('du', v)), champDate('Au', choix.au, (v) => changer('au', v)));
    }
    remplacer(zoneChamps, champs);
  }

  function rendre() {
    rendreChamps();
    const contenu = contenuRapport(vue, choix, { jour });
    bouton.disabled = !contenu;
    if (!contenu) {
      remplacer(zoneRapport, h('p', { class: 'message message-alerte' }, 'Période incomplète : vérifie les dates (la fin doit venir après le début).'));
      return;
    }
    // Le titre de la page devient le nom proposé pour le fichier PDF.
    document.title = `SURGILOG – Bilan ${contenu.periode.libelle}`;
    remplacer(zoneRapport, rapport(contenu, { jour, nomInterne: etat.reglages.nomInterne }));
  }

  bouton.addEventListener('click', () => window.print());

  // Détail des interventions : coché d'office, à décocher pour un bilan court.
  const caseDetail = h('input', { type: 'checkbox', checked: choix.detail !== false });
  caseDetail.addEventListener('change', () => changer('detail', caseDetail.checked));

  remplacer(conteneur,
    h('section', { class: 'carte non-imprime', 'aria-labelledby': 'titre-rapport' },
      h('h1', { id: 'titre-rapport' }, 'Bilans et rapport PDF'),
      h('p', {}, 'Le bilan d’une période, à imprimer ou à enregistrer en PDF pour ton encadreur.'),
      zoneChamps,
      h('label', { class: 'case' }, caseDetail, ' Inclure le détail des interventions'),
      h('p', { class: 'aide aide-case' }, 'Diagnostic, difficultés, résultat, traitements et gestes de chaque intervention. '
        + 'Ces textes partent avec le PDF : vérifie qu’ils ne contiennent ni nom ni numéro de patient. '
        + 'Les notes et les fiches n’y figurent qu’en nombres.'),
      bouton,
      h('p', { class: 'aide' }, 'Puis choisis « Enregistrer au format PDF » comme imprimante (sur Android comme sur ordinateur).'),
      etat.reglages.nomInterne ? null
        : h('p', { class: 'aide' }, 'Ton nom n’apparaît pas dans l’en-tête : tu peux l’ajouter dans ', h('a', { href: '#/reglages' }, 'Réglages'), '.')),
    zoneRapport);
  rendre();
  return {};
}
