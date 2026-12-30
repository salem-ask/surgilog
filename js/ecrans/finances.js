// Finances (version 1.5) : ce que l'interne dépense, ce qu'il reçoit, et ce qu'on paie pour lui.
// #/finances : bilan d'une période (mois, année, stage, toute la formation), répartitions, liste des lignes,
// export CSV et bilan financier à imprimer ; #/finances?intervention=<id> : les lignes d'une intervention.
// #/finance (nouvelle ligne ; ?sorte=…&intervention=<id> depuis une opération), #/finance/<id> (modifier).
// Version 1.6 : une ligne peut être reliée à plusieurs interventions ; son montant n'est jamais divisé
// ni compté deux fois (une seule fois dans le bilan, en entier sur chaque intervention liée).
// Version 1.7 : le centre (établissement) de chaque ligne est trouvé tout seul d'après le journal
// (js/calculs/centres.js) ; on peut le choisir soi-même. Répartitions « Par centre » et « Par commune ».
// Ces données restent sur le téléphone : elles ne vont JAMAIS dans le bilan de formation (rapport PDF).

import { etat, ecrire, lireMeta, metaCompteurs, surChangement } from '../donnees/depot.js';
import {
  SORTES_FINANCES, SORTE_DEPENSE, SORTE_RECU, SORTE_PAYE_POUR_MOI, LIBELLES_SORTES, MONNAIES, MOIS,
  RAPPEL_CONFIDENTIALITE, formaterNumero,
} from '../donnees/modele.js';
import {
  listeCategories, normaliserFinance, verifierFinance, preparerFinance, brouillonDepuisFinance, lireMontant,
} from '../donnees/finances.js';
import { preparerSuppressionSimple } from '../donnees/carnets.js';
import { AVERTISSEMENT_SAUVEGARDE } from '../donnees/sauvegarde.js';
import {
  lignesFinances, choixFinancesParDefaut, lireChoixFinances, parametresChoixFinances, bornesChoixFinances,
  lignesDeLaPeriode, totauxFinances, texteSomme, texteMontantLigne, contientEstimation, libelleQuand,
  parCategorie, parMois, parPersonne, parStage, csvFinances, nomFichierCsvFinances, PERIODES_FINANCES, SIGNE_APPROX,
  interventionsDeLaLigne, liensTexteDe, lieeA, enCentimes, formaterMontant,
} from '../calculs/finances.js';
import {
  contexteCentres, centresDeLaLigne, texteCentres, communesDe, parCentre, parCommune, ORIGINES, CENTRES_MAX, CENTRE_NON_PRECISE,
  nomCentre, texteMontantPart,
} from '../calculs/centres.js';
import { stagesDates, stageDe, nomStage, datesStage, HORS_STAGE } from '../calculs/stages.js';
import { aujourdhui, ajouterJours, estDateIso } from '../calculs/dates.js';
import { correspond } from '../calculs/texte.js';
import { h, remplacer, idUnique, nombre, pluriel, annoncer } from '../ui/dom.js';
import { champRecherche, menuListe, confirmer, toast, message, dialogue } from '../ui/composants.js';
import { telecharger } from '../ui/fichiers.js';
import { valeursListe, vueActuelle, ajouterDansListe, etiquetteIntervention, titre, nomEtablissement } from './commun.js';

/** Explication de chaque sorte, sous son bouton. */
const AIDES_SORTES = Object.freeze({
  [SORTE_DEPENSE]: 'De ta poche : transport, repas, matériel, frais…',
  [SORTE_RECU]: 'Argent donné après une intervention, indemnité, bourse…',
  [SORTE_PAYE_POUR_MOI]: 'Payé par un encadreur ou un autre (transport, resto…). Compté à part, pas dans ton solde.',
});

const CLASSES_SORTES = Object.freeze({
  [SORTE_DEPENSE]: 'badge badge-depense', [SORTE_RECU]: 'badge badge-succes', [SORTE_PAYE_POUR_MOI]: 'badge badge-paye',
});

const TOUTES = '';
const A_COMPLETER = '\u0000completer';

// Période, recherche et sorte choisies : gardées tant que l'app est ouverte.
let choixGarde = null;
let recherche = '';
let sorteChoisie = TOUTES;

/** Badge de la sorte d'une ligne. */
function badgeSorte(sorte) {
  if (!sorte) return h('span', { class: 'badge badge-erreur' }, 'Sorte à compléter');
  return h('span', { class: CLASSES_SORTES[sorte] || 'badge' }, LIBELLES_SORTES[sorte] || sorte);
}

/**
 * Textes des interventions liées à une ligne (pour l'affichage, la recherche et le CSV) :
 * étiquettes complètes (« INT-… · date · nom »), ou seulement les noms (court : true, liste des lignes).
 */
function textesInterventions(f, vue, { court = false } = {}) {
  return [
    ...interventionsDeLaLigne(f).map((id) => {
      const ligne = vue.lignesParId.get(id);
      if (!ligne) return 'Intervention supprimée';
      return court ? ligne.nom || etiquetteIntervention(ligne) : etiquetteIntervention(ligne);
    }),
    ...liensTexteDe(f).map((t) => `${t} (introuvable)`),
  ];
}

/** Valeur d'une tuile : un montant par ligne (CDF, puis USD), ou 0. */
function montantTuile(somme, options = {}) {
  const texte = texteSomme(somme, { ...options, vide: '0' });
  return h('span', { class: 'tuile-montant' }, texte.split(options.signe ? ' · ' : ' + ').map((t) => h('span', {}, t)));
}

function tuileFinance(libelle, somme, detail, options) {
  return h('div', { class: 'tuile' },
    montantTuile(somme, options),
    h('span', { class: 'tuile-libelle' }, libelle),
    detail ? h('span', { class: 'tuile-detail' }, detail) : null);
}

/** Détail d'une ligne de répartition : « Dépensé : … », « Reçu : … », un par ligne, seulement les montants non nuls. */
function detailRepartition(r, colonnes) {
  return colonnes.filter(([cle]) => r[cle].n > 0)
    .map(([cle, libelle, options]) => h('span', {}, `${libelle} : ${texteSomme(r[cle], options)}`));
}

function carteRepartition(titreCarte, lignes, colonnes, aide) {
  if (!lignes.length) return null;
  return h('section', { class: 'carte insecable' },
    h('h2', {}, titreCarte),
    aide ? h('p', { class: 'aide' }, aide) : null,
    h('ul', { class: 'liste-montants' }, lignes.map((r) => h('li', {},
      h('span', { class: 'montant-titre' }, r.libelle),
      h('span', { class: 'montant-detail' }, detailRepartition(r, colonnes))))));
}

const COLONNES_TROIS = [['depense', 'Dépensé'], ['recu', 'Reçu'], ['payePourMoi', 'Payé pour moi']];

/**
 * Cartes « Par centre » et « Par commune » (version 1.7), seulement si au moins un centre est connu.
 * Une ligne partagée entre plusieurs centres y compte pour sa part (≈ si l'app l'a calculée).
 */
function cartesCentres(comptees, ctx) {
  const centres = parCentre(comptees, ctx, valeursListe('etablissements'));
  if (!centres.some((r) => r.cle !== CENTRE_NON_PRECISE)) return [];
  const partagee = centres.some((r) => r.partagee);
  const aide = [
    'Centre trouvé d’après ton journal, tes interventions liées ou ton stage (sauf si tu l’as choisi).',
    partagee ? `${SIGNE_APPROX} : ligne partagée entre plusieurs centres selon les jours où tu y as opéré.` : null,
  ].filter(Boolean).join(' ');
  const communes = parCommune(comptees, ctx);
  return [
    carteRepartition('Par centre', centres, COLONNES_TROIS, aide),
    communes.length ? carteRepartition('Par commune', communes, COLONNES_TROIS, 'Commune du centre, notée dans Réglages → Listes → Établissements.') : null,
  ];
}

/** Ligne « Centre : … » d'une ligne d'argent (version 1.7), ou null si aucun centre n'est connu. */
function ligneCentres(l, ctx) {
  const res = centresDeLaLigne(l, ctx);
  // Un seul centre : avec sa commune ; plusieurs : les noms et leur part (la commune est dans « Par centre »).
  const texte = texteCentres(res, l.f, { communes: res.parts.length === 1 ? ctx.communes : null });
  if (!texte) return null;
  const origine = ORIGINES[res.origine];
  return h('div', { class: 'discret' }, `${res.parts.length > 1 ? 'Centres' : 'Centre'} : ${texte}`,
    origine ? h('span', { class: 'origine-centre' }, ` · ${origine}`) : null);
}

/** Textes des centres et des communes d'une ligne, pour la recherche et le CSV. */
function textesCentres(l, ctx, separateur = ', ') {
  const res = centresDeLaLigne(l, ctx);
  return [texteCentres(res, l.f, { separateur }), communesDe(res).join(separateur)];
}

function ligneFinance(l, vue, ctx) {
  const f = l.f;
  const liees = textesInterventions(f, vue);
  const noms = liees.length > 1 ? textesInterventions(f, vue, { court: true }) : [];
  return h('li', {}, h('a', { class: 'ligne-lien', href: `#/finance/${f.id}`, 'aria-label': `Modifier la ligne ${formaterNumero('FIN', f.numero)}` },
    h('div', { class: 'ligne-lien-entete' },
      h('span', { class: 'ligne-lien-titre' }, texteMontantLigne(f)),
      badgeSorte(f.sorte)),
    h('div', { class: 'discret' }, [libelleQuand(f), f.categorie, f.personne].filter(Boolean).join(' · '), ' · ',
      h('span', { class: 'sans-coupure' }, formaterNumero('FIN', f.numero))),
    !l.complete ? h('div', {}, h('span', { class: 'badge badge-erreur' }, 'À compléter : pas comptée')) : null,
    liees.length === 1 ? h('div', { class: 'discret' }, `Intervention : ${liees[0]}`) : null,
    liees.length > 1 ? h('div', { class: 'discret' }, h('strong', {}, `Partagée entre ${liees.length} interventions`), ` : ${noms.join(', ')}`) : null,
    ctx ? ligneCentres(l, ctx) : null,
    f.note ? h('p', { class: 'apercu' }, f.note) : null));
}

/** Interventions de l'opération d'une ligne du journal, celle-ci en premier, puis dans l'ordre de l'opération. */
function interventionsDeLOperation(vue, ligne) {
  const autres = vue.lignes.filter((l) => l.operation.id === ligne.operation.id && l.id !== ligne.id)
    .sort((a, b) => (a.intervention.ordre ?? 0) - (b.intervention.ordre ?? 0) || (a.numero || 0) - (b.numero || 0));
  return [ligne.id, ...autres.map((l) => l.id)];
}

/** Années proposées dans les menus : de l'année avant le début de la formation à l'année prochaine. */
function anneesProposees(lignes, jour, debutFormation, ...autres) {
  const annees = new Set([Number(jour.slice(0, 4)), Number(jour.slice(0, 4)) + 1]);
  const debut = estDateIso(debutFormation) ? Number(debutFormation.slice(0, 4)) : Number(jour.slice(0, 4));
  for (let a = debut - 1; a <= Number(jour.slice(0, 4)); a += 1) annees.add(a);
  for (const l of lignes) {
    if (l.debut) annees.add(Number(l.debut.slice(0, 4)));
    if (l.fin) annees.add(Number(l.fin.slice(0, 4)));
  }
  for (const a of autres) if (a) annees.add(Number(a));
  return [...annees].filter((a) => a >= 1900 && a <= 2999).sort((a, b) => b - a);
}

function menuSimple(etiquette, options, valeur, surChoix) {
  const id = idUnique('menu');
  const select = h('select', { id, onchange: () => surChoix(select.value) },
    options.map(([v, texte]) => h('option', { value: String(v), selected: String(v) === String(valeur) }, texte)));
  return { element: h('div', { class: 'champ' }, h('label', { for: id }, etiquette), select), select };
}

/** Exporte les lignes affichées en CSV, après l'avertissement « données personnelles ». */
async function exporterCsv(lignes, vue, libelle, ctx) {
  const nom = nomFichierCsvFinances(aujourdhui());
  const ok = await dialogue({
    titre: 'Exporter en CSV',
    contenu: [
      h('p', {}, `${pluriel(lignes.length, 'ligne')} (${libelle}), à ouvrir dans Excel ou Google Sheets.`),
      message('alerte', 'Données personnelles', [AVERTISSEMENT_SAUVEGARDE]),
      h('p', { class: 'aide' }, `Le fichier s’appelle ${nom}. Sur Android, il arrive dans « Téléchargements ».`),
    ],
    boutons: [
      { libelle: 'Annuler', valeur: false },
      { libelle: 'Télécharger', valeur: true, classe: 'bouton-principal' },
    ],
  });
  if (ok !== true) return;
  telecharger(nom, csvFinances([...lignes].reverse(), (f) => textesInterventions(f, vue), (l) => textesCentres(l, ctx, ' ; ')),
    'text/csv;charset=utf-8');
  toast('Fichier CSV enregistré.');
}

// ================================================================ écran « Finances »

export const ecranFinances = {
  afficher(conteneur, { requete } = {}) {
    titre('Finances');
    const jour = aujourdhui();
    const params = requete || new URLSearchParams();
    const interventionId = params.get('intervention') || null;
    let choix = lireChoixFinances(params, choixGarde || choixFinancesParDefaut(jour));
    if (!interventionId) choixGarde = choix;

    const zonePeriode = h('div', { class: 'grille-periode' });
    const zoneBilan = h('div', { 'aria-live': 'polite' });
    const zoneLignes = h('div', { 'aria-live': 'polite' });
    const idRecherche = idUnique('recherche');
    const champ = h('input', {
      type: 'search', id: idRecherche, value: recherche, autocomplete: 'off', enterKeyHint: 'search', placeholder: 'Catégorie, personne, note…',
    });
    let minuteur = null;
    champ.addEventListener('input', () => {
      clearTimeout(minuteur);
      minuteur = setTimeout(() => { recherche = champ.value; rendreLignes(); }, 200);
    });
    const idSorte = idUnique('sorte');
    const menuSorte = h('select', { id: idSorte });
    menuSorte.addEventListener('change', () => { sorteChoisie = menuSorte.value; rendreLignes(); });

    // Lignes de la période, calculées une fois par rendu.
    let calcul = null;
    function calculer() {
      const vue = vueActuelle();
      const ctx = contexteCentres(vue);
      const lignes = lignesFinances(etat.finances, vue.stages);
      if (interventionId) {
        const liees = lignes.filter((l) => lieeA(l.f, interventionId));
        calcul = {
          vue, ctx, toutes: liees, bornes: { libelle: 'Toute la formation' },
          comptees: liees.filter((l) => l.complete), aCheval: [], incompletes: liees.filter((l) => !l.complete),
        };
        return;
      }
      const bornes = bornesChoixFinances(choix, { stages: vue.stages, jour });
      const { comptees, aCheval } = lignesDeLaPeriode(lignes, choix, bornes);
      calcul = { vue, ctx, toutes: lignes, bornes, comptees, aCheval, incompletes: lignes.filter((l) => !l.complete) };
    }

    function changerChoix(nouveau) {
      choix = { ...choix, ...nouveau };
      choixGarde = choix;
      history.replaceState(null, '', `#/finances?${parametresChoixFinances(choix)}`);
      rendreTout();
    }

    function rendrePeriode() {
      const vue = vueActuelle();
      const lignes = calcul.toutes;
      const annees = anneesProposees(lignes, jour, etat.reglages?.dateDebut, choix.annee);
      const stages = stagesDates(vue.stages).reverse();
      const type = menuSimple('Période', PERIODES_FINANCES.filter(([t]) => t !== 'stage' || stages.length), choix.type, (v) => {
        const nouveau = { type: v };
        if (v === 'stage' && !stages.some((st) => st.id === choix.stage)) nouveau.stage = stages[0]?.id || null;
        changerChoix(nouveau);
      });
      const elements = [type.element];
      if (choix.type === 'mois') {
        elements.push(menuSimple('Mois', MOIS.map((m, i) => [i + 1, m]), choix.mois, (v) => changerChoix({ mois: Number(v) })).element);
      }
      if (choix.type === 'mois' || choix.type === 'annee') {
        elements.push(menuSimple('Année', annees.map((a) => [a, String(a)]), choix.annee, (v) => changerChoix({ annee: Number(v) })).element);
      }
      if (choix.type === 'stage') {
        elements.push(menuSimple('Stage', stages.map((st) => [st.id, `${nomStage(st)} (${datesStage(st)})`]), choix.stage, (v) => changerChoix({ stage: v })).element);
      }
      remplacer(zonePeriode, elements);
    }

    function rendreBilan() {
      const { comptees, aCheval, bornes, incompletes, ctx } = calcul;
      if (!bornes) {
        remplacer(zoneBilan, message('alerte', 'Choisis la période', ['Il manque le mois, l’année ou le stage.']));
        return;
      }
      const t = totauxFinances(comptees);
      const estimation = [t.depense, t.recu, t.payePourMoi].some(contientEstimation);
      const ordreDepenses = valeursListe('categoriesDepenses');
      const ordreRecus = valeursListe('categoriesRecus');
      const plusieursMois = choix.type !== 'mois' || interventionId;
      const stagesExistent = calcul.vue.stages.length > 0;
      const titreBilan = interventionId ? 'Argent de cette intervention' : `Bilan financier · ${bornes.libelle}`;
      remplacer(zoneBilan,
        h('section', { class: 'carte insecable', 'aria-labelledby': 'titre-bilan-finances' },
          h('h2', { id: 'titre-bilan-finances' }, titreBilan),
          comptees.length ? null : h('p', { class: 'discret' }, 'Aucune ligne comptée pour cette période.'),
          h('div', { class: 'tuiles tuiles-finances' },
            tuileFinance('dépensé', t.depense, 'de ta poche'),
            tuileFinance('reçu', t.recu),
            tuileFinance('solde', t.solde, 'reçu − dépensé', { signe: true }),
            tuileFinance('payé pour moi', t.payePourMoi, 'compté à part')),
          h('p', { class: 'cout-formation' },
            h('strong', {}, 'Coût réel de ta formation : '),
            texteSomme(t.cout, { vide: '0' }),
            h('span', { class: 'discret' }, ' (dépensé + payé pour moi)')),
          estimation ? h('p', { class: 'aide' }, `${SIGNE_APPROX} : le total contient des montants approximatifs.`) : null,
          interventionId && comptees.some((l) => interventionsDeLaLigne(l.f).length + liensTexteDe(l.f).length > 1)
            ? h('p', { class: 'aide' }, 'Une ligne partagée avec d’autres interventions compte ici en entier ; dans ton bilan financier, elle ne compte qu’une seule fois.')
            : null,
          aCheval.length ? message('info', null, [
            `${pluriel(aCheval.length, 'estimation')} sur plusieurs mois ${aCheval.length > 1 ? 'touchent' : 'touche'} aussi cette période sans y tenir tout entière : ${aCheval.length > 1 ? 'elles ne sont pas comptées' : 'elle n’est pas comptée'} ici (seulement dans les périodes qui la contiennent, comme « Toute la formation »).`,
            ...aCheval.map((l) => `${libelleQuand(l.f)} : ${texteMontantLigne(l.f)}${l.f.categorie ? ` (${l.f.categorie})` : ''}`),
          ]) : null,
          incompletes.length ? message('alerte', null, [`${pluriel(incompletes.length, 'ligne')} à compléter (sorte, montant, monnaie ou date manquant) : pas comptée${incompletes.length > 1 ? 's' : ''}. ${incompletes.length > 1 ? 'Elles sont' : 'Elle est'} dans la liste ci-dessous.`]) : null),
        carteRepartition('Dépenses par catégorie', parCategorie(comptees, [SORTE_DEPENSE, SORTE_PAYE_POUR_MOI], ordreDepenses),
          [['depense', 'Toi'], ['payePourMoi', 'Payé pour toi']]),
        carteRepartition('Argent reçu par catégorie', parCategorie(comptees, [SORTE_RECU], ordreRecus), [['recu', 'Reçu']]),
        plusieursMois ? carteRepartition('Mois par mois', parMois(comptees), COLONNES_TROIS,
          comptees.some((l) => l.plusieursMois) ? 'Une estimation sur plusieurs mois n’est jamais répartie entre les mois : elle est comptée à part.' : null) : null,
        carteRepartition('Par personne', parPersonne(comptees), [['recu', 'Reçu de'], ['payePourMoi', 'Payé pour toi'], ['depense', 'Dépensé']]),
        ...cartesCentres(comptees, ctx),
        stagesExistent && choix.type !== 'stage' && !interventionId ? carteRepartition('Par stage', parStage(comptees), COLONNES_TROIS) : null);
    }

    function rendreMenuSorte(lignes) {
      const compte = (s) => lignes.filter((l) => (s === A_COMPLETER ? !l.complete : l.f.sorte === s)).length;
      if (sorteChoisie === A_COMPLETER && !compte(A_COMPLETER)) sorteChoisie = TOUTES;
      remplacer(menuSorte,
        h('option', { value: TOUTES }, `Toutes (${nombre(lignes.length)})`),
        SORTES_FINANCES.map((s) => h('option', { value: s, selected: s === sorteChoisie }, `${LIBELLES_SORTES[s]} (${nombre(compte(s))})`)),
        compte(A_COMPLETER) ? h('option', { value: A_COMPLETER, selected: sorteChoisie === A_COMPLETER }, `À compléter (${nombre(compte(A_COMPLETER))})`) : null);
      menuSorte.value = sorteChoisie;
    }

    function lignesAffichees() {
      const { comptees, aCheval, incompletes, vue } = calcul;
      // Dans l'ordre de la liste (la plus récente d'abord) : comptées, à cheval sur la période, à compléter.
      const ids = new Set([...comptees, ...aCheval, ...incompletes].map((l) => l.id));
      const uniques = calcul.toutes.filter((l) => ids.has(l.id));
      return {
        base: uniques,
        gardees: uniques.filter((l) => {
          if (sorteChoisie === A_COMPLETER ? l.complete : sorteChoisie && l.f.sorte !== sorteChoisie) return false;
          if (!recherche.trim()) return true;
          const f = l.f;
          const texte = [f.categorie, f.personne, f.note, f.sorte, LIBELLES_SORTES[f.sorte], f.monnaie, libelleQuand(f),
            texteMontantLigne(f), formaterNumero('FIN', f.numero), ...textesInterventions(f, vue), ...textesCentres(l, calcul.ctx)]
            .filter(Boolean).join(' ');
          return correspond(texte, recherche);
        }),
      };
    }

    function rendreLignes() {
      const { vue } = calcul;
      const { base, gardees } = lignesAffichees();
      rendreMenuSorte(base);
      if (!etat.finances.size || !calcul.toutes.length) {
        remplacer(zoneLignes, h('div', { class: 'carte vide' },
          h('p', {}, interventionId ? 'Aucune ligne d’argent pour cette intervention.' : 'Aucune ligne pour l’instant.'),
          h('p', {}, 'Note ce que tu dépenses (transport, repas…), l’argent que tu reçois, et ce qu’un encadreur paie pour toi.'),
          h('p', { class: 'aide' }, 'Dépenses déjà faites depuis le début de la formation : si tu connais le montant et le jour, note-les normalement avec leur date ; sinon, coche « Montant approximatif » et choisis le mois, ou plusieurs mois.')));
        return;
      }
      remplacer(zoneLignes,
        h('div', { class: 'journal-compte' },
          h('p', { class: 'discret' }, gardees.length === base.length ? pluriel(base.length, 'ligne') : `${nombre(gardees.length)} sur ${pluriel(base.length, 'ligne')}`),
          gardees.length ? h('button', {
            type: 'button', class: 'bouton-lien non-imprime',
            onclick: () => exporterCsv(gardees, vue, calcul.bornes?.libelle || 'Toute la formation', calcul.ctx),
          }, 'Exporter en CSV') : null),
        gardees.length
          ? h('section', { class: 'carte' }, h('ul', { class: 'liste-simple' }, gardees.map((l) => ligneFinance(l, vue, calcul.ctx))))
          : h('div', { class: 'carte vide' }, h('p', {}, base.length ? 'Aucune ligne ne correspond.' : 'Aucune ligne pour cette période.')));
    }

    function rendreTout() {
      calculer();
      if (!interventionId) rendrePeriode();
      rendreBilan();
      rendreLignes();
    }

    function imprimer() {
      const avant = document.title;
      document.title = `SURGILOG – Finances ${calcul.bornes?.libelle || ''}`.trim();
      const remettre = () => { document.title = avant; window.removeEventListener('afterprint', remettre); };
      window.addEventListener('afterprint', remettre);
      window.print();
    }

    const vue = vueActuelle();
    const ligne = interventionId ? vue.lignesParId.get(interventionId) : null;
    const depuis = interventionId ? { intervention: interventionId } : {};
    rendreTout();
    remplacer(conteneur,
      h('div', { class: 'page-finances' },
        h('p', { class: 'non-imprime' }, ligne
          ? h('a', { href: `#/operation/${ligne.operation.id}` }, '‹ Intervention')
          : h('a', { href: '#/suivi' }, '‹ Suivi')),
        h('h1', {}, 'Finances'),
        interventionId ? h('div', { class: 'filtres-resume' },
          h('p', {}, h('strong', {}, 'Intervention : '), ligne ? etiquetteIntervention(ligne) : 'supprimée'),
          h('a', { class: 'bouton-lien non-imprime', href: '#/finances' }, 'Toutes les finances'))
          : h('p', { class: 'discret' }, 'Ce que tu dépenses, ce que tu reçois, et ce qu’on paie pour toi. En CDF et en USD, jamais convertis.'),
        h('div', { class: 'ajout-finances non-imprime' },
          SORTES_FINANCES.map((sorte) => h('a', {
            class: `bouton${sorte === SORTE_DEPENSE ? ' bouton-principal' : ''}`,
            href: `#/finance?${new URLSearchParams({ sorte, ...depuis })}`,
          }, `＋ ${LIBELLES_SORTES[sorte]}`))),
        interventionId ? null : h('section', { class: 'carte non-imprime', 'aria-label': 'Période' }, zonePeriode),
        zoneBilan,
        h('div', { class: 'titre-section' }, h('h2', {}, 'Lignes')),
        h('div', { class: 'ligne-champs filtres-competences non-imprime' },
          h('div', { class: 'champ' }, h('label', { for: idRecherche }, 'Rechercher'), champ),
          h('div', { class: 'champ' }, h('label', { for: idSorte }, 'Sorte'), menuSorte)),
        zoneLignes,
        h('div', { class: 'boutons non-imprime' },
          h('button', { type: 'button', class: 'bouton', onclick: imprimer }, 'Imprimer ou enregistrer en PDF')),
        h('p', { class: 'aide' }, 'Ces chiffres restent sur ton téléphone. Ils ne figurent jamais dans le bilan de formation (rapport PDF) que tu donnes à ton encadreur.')));
    const desabonner = surChangement(rendreTout);
    return { detruire: () => { desabonner(); clearTimeout(minuteur); } };
  },
};

// ================================================================ saisie d'une ligne

/** Groupe de boutons à choix unique, qui ne se désélectionne pas (sorte, monnaie, précision). */
function choixUnique({ etiquette, options, valeur, surChoix, classe = 'segment', rendreOption }) {
  let courant = valeur;
  const idEt = idUnique('choix');
  const boutons = options.map((o) => h('button', {
    type: 'button',
    'aria-pressed': String(o === courant),
    onclick: () => { courant = o; maj(); surChoix(o); },
  }, rendreOption ? rendreOption(o) : o));
  function maj() { boutons.forEach((b, i) => b.setAttribute('aria-pressed', String(options[i] === courant))); }
  return {
    element: h('div', { class: 'champ' },
      etiquette ? h('span', { class: 'etiquette', id: idEt }, etiquette) : null,
      h('div', { class: classe, role: 'group', 'aria-labelledby': etiquette ? idEt : undefined }, boutons)),
    groupe: boutons,
    definir(v) { courant = v; maj(); },
  };
}

/** Mois et année côte à côte : valeur « aaaa-mm ». */
function champMois(etiquette, valeur, annees, surChoix) {
  let [a, m] = valeur ? valeur.split('-').map(Number) : [null, null];
  const idM = idUnique('mois');
  const idA = idUnique('annee');
  const mois = h('select', { id: idM, 'aria-label': `${etiquette} : mois` },
    h('option', { value: '' }, '— Mois —'), MOIS.map((nom, i) => h('option', { value: String(i + 1), selected: i + 1 === m }, nom)));
  const annee = h('select', { id: idA, 'aria-label': `${etiquette} : année` },
    h('option', { value: '' }, '— Année —'), annees.map((x) => h('option', { value: String(x), selected: x === a }, String(x))));
  const changer = () => {
    m = Number(mois.value) || null;
    a = Number(annee.value) || null;
    surChoix(a && m ? `${a}-${String(m).padStart(2, '0')}` : null);
  };
  mois.addEventListener('change', changer);
  annee.addEventListener('change', changer);
  return h('div', { class: 'champ' },
    h('span', { class: 'etiquette' }, etiquette),
    h('div', { class: 'ligne-champs ligne-mois' }, mois, annee));
}

/**
 * Interventions liées à une ligne (version 1.6) : plusieurs possibles. Chacune est montrée avec un ✕
 * pour la retirer ; la recherche en ajoute d'autres ; « ＋ Toutes celles du jour » ajoute d'un coup les
 * interventions de la date choisie. Un lien du classeur introuvable reste montré tant qu'on ne le retire pas.
 * jour() : la date de la ligne (un jour précis), ou null. surChangement(ids, textes) après chaque changement.
 */
function champInterventions({ vue, ids, textes, jour, surChangement }) {
  let choisis = [...ids];
  let introuvables = [...textes];
  const parEtiquette = new Map(vue.lignes.map((l) => [etiquetteIntervention(l), l]));
  const idEt = idUnique('liens');
  const zoneChoisis = h('div');
  const zoneAide = h('div');
  const zoneJour = h('div', { class: 'raccourcis' });
  const prevenir = () => surChangement([...choisis], [...introuvables]);
  const disponibles = () => vue.lignes.filter((l) => !choisis.includes(l.id));
  const sousTexte = (l) => [l.specialite, l.etablissement].filter(Boolean).join(' · ');

  const recherche = champRecherche({
    etiquette: 'Ajouter une intervention',
    placeholder: 'Nom, date ou INT-…',
    elements: () => disponibles().map((l) => ({ valeur: etiquetteIntervention(l), sousTexte: sousTexte(l) })),
    recents: () => disponibles().slice(0, 6).map(etiquetteIntervention),
    maxPuces: 3,
    surChoix: (v) => {
      if (!v) return;
      const l = parEtiquette.get(v);
      if (l && !choisis.includes(l.id)) choisis.push(l.id);
      recherche.definir(null);
      prevenir();
      rendre();
      recherche.focus();
    },
  });

  function rendre() {
    const elements = [
      ...choisis.map((id) => {
        const l = vue.lignesParId.get(id);
        return {
          texte: l ? etiquetteIntervention(l) : 'Intervention supprimée du journal',
          sous: l ? l.specialite : 'Tu peux la retirer.',
          retirer: () => { choisis = choisis.filter((x) => x !== id); },
        };
      }),
      ...introuvables.map((t) => ({
        texte: t,
        sous: 'Dans le classeur : intervention introuvable. Retire-la une fois la bonne choisie.',
        retirer: () => { introuvables = introuvables.filter((x) => x !== t); },
      })),
    ];
    remplacer(zoneChoisis, elements.length ? h('ul', { class: 'liens-choisis', 'aria-labelledby': idEt }, elements.map((e) => h('li', { class: 'choisi' },
      h('div', {}, h('strong', {}, e.texte), e.sous ? h('span', { class: 'sous-texte' }, e.sous) : null),
      h('button', {
        type: 'button', class: 'bouton-retirer', 'aria-label': `Retirer ${e.texte}`,
        onclick: () => { e.retirer(); prevenir(); rendre(); recherche.focus(); annoncer(`Retirée : ${e.texte}`); },
      }, '✕')))) : null);
    remplacer(zoneAide, elements.length > 1
      ? h('p', { class: 'aide' }, `Partagée entre ${elements.length} interventions : le montant est compté une seule fois dans ton bilan, il n’est pas divisé.`)
      : null);
    majJour();
  }

  /** Raccourci : les interventions du jour de la ligne qui ne sont pas encore choisies. */
  function majJour() {
    const d = jour();
    const duJour = d ? vue.lignes.filter((l) => l.date === d).sort((a, b) => (a.numero || 0) - (b.numero || 0)) : [];
    const manquantes = duJour.filter((l) => !choisis.includes(l.id));
    if (!manquantes.length) { remplacer(zoneJour); return; }
    const texte = duJour.length > 1 ? `＋ Toutes celles du jour (${duJour.length})` : `＋ Celle du jour : ${duJour[0].nom || 'intervention'}`;
    remplacer(zoneJour, h('button', {
      type: 'button', class: 'puce puce-jour',
      onclick: () => {
        choisis.push(...manquantes.map((l) => l.id));
        prevenir();
        rendre();
        recherche.focus();
        annoncer(`${pluriel(manquantes.length, 'intervention ajoutée', 'interventions ajoutées')}.`);
      },
    }, texte));
  }

  rendre();
  return {
    element: h('div', { class: 'champ liens-interventions' },
      h('span', { class: 'etiquette', id: idEt }, 'Interventions liées', h('span', { class: 'facultatif' }, ' (facultatif)')),
      zoneChoisis, zoneAide, zoneJour, recherche.element),
    majJour,
  };
}

/**
 * Centre de la ligne (version 1.7). Par défaut, l'app le trouve d'après le journal : une ligne le dit,
 * avec « Changer ». Changer = choisir soi-même un ou plusieurs centres et, si on veut, le montant de chacun
 * (leur total doit faire le montant de la ligne ; sans montants, la ligne est partagée à parts égales).
 * apercu() : ligne de travail de la saisie en cours (null si la date manque) ; monnaie() : monnaie choisie.
 * surChangement(centres ou null, textes des montants). maj() : à appeler quand la saisie change.
 */
function champCentres({ ctx, centres, partsTexte, apercu, monnaie, surChangement }) {
  let choisis = Array.isArray(centres) && centres.length ? [...centres] : null; // null : d'après le journal
  let montants = choisis ? choisis.map((_, i) => (Array.isArray(partsTexte) ? partsTexte[i] ?? '' : '')) : [];
  const idEt = idUnique('centres');
  const zone = h('div');
  const zoneAuto = h('div', { 'aria-live': 'polite' });
  const zoneTotal = h('p', { class: 'aide', 'aria-live': 'polite' });
  const prevenir = () => surChangement(choisis ? [...choisis] : null, choisis ? [...montants] : []);

  function rendreAuto() {
    const l = apercu();
    const res = l ? centresDeLaLigne(l, ctx) : null;
    const texte = res ? texteCentres(res, l.f, { communes: ctx.communes }) : null;
    const origine = res ? ORIGINES[res.origine] : null;
    const plusieurs = Boolean(texte) && res.parts.length > 1;
    const avecMontant = typeof l?.f.montant === 'number';
    remplacer(zoneAuto,
      h('p', { class: 'ligne-centre' },
        h('strong', {}, plusieurs ? 'Centres' : 'Centre'),
        origine ? h('span', { class: 'discret' }, ` (${origine})`) : null,
        ' : ',
        plusieurs ? null : texte || (l ? 'non précisé' : 'choisis d’abord la date')),
      plusieurs ? h('ul', { class: 'parts-centres' }, res.parts.map((x) => h('li', {},
        h('span', {}, nomCentre(x.centre, ctx.communes)),
        avecMontant ? h('span', { class: 'sans-coupure' }, texteMontantPart(x, l.f.monnaie)) : null))) : null,
      res && res.parts.length > 1 && res.parts.some((x) => x.estime)
        ? h('p', { class: 'aide' }, 'Partagé selon les jours où tu as opéré dans chaque centre, seulement pour tes statistiques : la ligne garde son montant entier.')
        : null,
      !texte && l ? h('p', { class: 'aide' }, 'Aucune opération ni stage à cette date dans ton journal.') : null);
  }

  function passerEnChoix() {
    const l = apercu();
    const res = l ? centresDeLaLigne(l, ctx) : null;
    choisis = res ? res.parts.map((x) => x.centre).filter(Boolean) : [];
    montants = choisis.map(() => '');
    prevenir();
    rendre();
    zone.querySelector('select')?.focus();
  }

  function majTotal() {
    if (!choisis || choisis.length < 2) { remplacer(zoneTotal); return; }
    const m = monnaie();
    const remplis = montants.filter((t) => String(t ?? '').trim());
    if (!remplis.length) {
      zoneTotal.textContent = 'Montant de chaque centre : facultatif. Sans montants, la ligne est partagée à parts égales entre eux.';
      return;
    }
    let somme = 0;
    for (const t of remplis) {
      const lu = lireMontant(t, m);
      if (lu.erreur || lu.valeur === null) { zoneTotal.textContent = lu.erreur || ''; return; }
      somme += enCentimes(lu.valeur);
    }
    const l = apercu();
    const total = l && typeof l.f.montant === 'number' ? enCentimes(l.f.montant) : null;
    if (total === null) { zoneTotal.textContent = `Total des centres : ${formaterMontant(somme, m)}.`; return; }
    const ecart = total - somme;
    const suite = ecart > 0 ? ` : il manque ${formaterMontant(ecart, m)}` : ecart < 0 ? ` : ${formaterMontant(-ecart, m)} de trop` : '';
    zoneTotal.textContent = ecart === 0 && remplis.length === choisis.length
      ? `Total des centres : ${formaterMontant(somme, m)} ✓`
      : `Total des centres : ${formaterMontant(somme, m)} sur ${formaterMontant(total, m)}${suite}.`;
  }

  function rendre() {
    if (!choisis) {
      rendreAuto();
      remplacer(zone, zoneAuto, h('button', { type: 'button', class: 'bouton-lien', onclick: passerEnChoix }, 'Changer le centre'));
      return;
    }
    const plusieurs = choisis.length > 1;
    const cartes = choisis.map((c, i) => {
      const entree = plusieurs ? h('input', {
        type: 'text', inputMode: 'decimal', autocomplete: 'off', value: montants[i] || '', placeholder: 'Montant',
        class: 'part-centre', 'aria-label': `Montant pour ${c}`,
        oninput: () => { montants[i] = entree.value; prevenir(); majTotal(); },
      }) : null;
      return h('li', { class: 'choisi choisi-centre' },
        h('div', {}, h('strong', {}, nomEtablissement(c))),
        entree,
        h('button', {
          type: 'button', class: 'bouton-retirer', 'aria-label': `Retirer ${c}`,
          onclick: () => { choisis.splice(i, 1); montants.splice(i, 1); prevenir(); rendre(); annoncer(`Retiré : ${c}`); },
        }, '✕'));
    });
    const menu = menuListe({
      etiquette: choisis.length ? 'Ajouter un centre' : 'Choisir le centre',
      valeurs: () => valeursListe('etablissements').filter((e) => !choisis.includes(e)),
      valeur: null,
      facultatif: false,
      libelle: nomEtablissement,
      surChoix: (v) => {
        if (!v || choisis.includes(v) || choisis.length >= CENTRES_MAX) return;
        choisis.push(v);
        montants.push('');
        prevenir();
        rendre();
        annoncer(`Ajouté : ${v}`);
      },
      surAjout: () => ajouterDansListe('etablissements'),
    });
    remplacer(zone,
      cartes.length ? h('ul', { class: 'liens-choisis', 'aria-labelledby': idEt }, cartes) : null,
      plusieurs ? zoneTotal : null,
      choisis.length < CENTRES_MAX ? menu.element : null,
      h('button', {
        type: 'button', class: 'bouton-lien',
        onclick: () => { choisis = null; montants = []; prevenir(); rendre(); annoncer('Centre trouvé d’après ton journal.'); },
      }, '↺ Le trouver d’après mon journal'));
    majTotal();
  }

  rendre();
  return {
    element: h('div', { class: 'champ champ-centres' },
      h('span', { class: 'etiquette', id: idEt }, 'Centre (hôpital)'),
      zone),
    maj() { if (choisis) majTotal(); else rendreAuto(); },
  };
}

export const ecranFinance = {
  afficher(conteneur, { params, requete }) {
    const id = params[0] || null;
    const enModification = Boolean(id);
    const vue = vueActuelle();
    const jour = aujourdhui();
    let brouillon;
    let ligneDepart = null;
    if (enModification) {
      brouillon = brouillonDepuisFinance(id, etat);
      if (!brouillon) {
        titre('Ligne introuvable');
        remplacer(conteneur, h('div', { class: 'carte' },
          h('h1', {}, 'Ligne introuvable'),
          h('p', {}, 'Elle a peut-être été supprimée.'),
          h('a', { class: 'bouton', href: '#/finances' }, 'Retour aux finances')));
        return {};
      }
    } else {
      const depuis = requete && requete.get('intervention');
      ligneDepart = depuis ? vue.lignesParId.get(depuis) || null : null;
      const sorte = SORTES_FINANCES.includes(requete && requete.get('sorte')) ? requete.get('sorte') : null;
      const memoire = lireMeta('finances') || {};
      const categorieDepart = sorte === SORTE_RECU && ligneDepart
        ? valeursListe('categoriesRecus').find((c) => c === 'Après une intervention') || null
        : null;
      brouillon = {
        id: null, sorte, montantTexte: '', monnaie: MONNAIES.includes(memoire.monnaie) ? memoire.monnaie : 'CDF',
        approximatif: false, precision: 'Jour', date: ligneDepart?.date || jour, mois: null, moisDebut: null, moisFin: null,
        categorie: categorieDepart, personne: ligneDepart?.encadreur || null,
        // Depuis une opération : toutes ses interventions, celle de départ en premier (on retire les autres au besoin).
        interventionIds: ligneDepart ? interventionsDeLOperation(vue, ligneDepart) : [], liensTexte: [], note: null,
        // Version 1.7 : centre trouvé d'après le journal (null) tant qu'on ne le choisit pas.
        centres: null, partsTexte: [],
      };
    }
    // Où revenir : l'opération si la ligne a été commencée depuis elle, sinon la liste.
    const retour = ligneDepart ? `#/operation/${ligneDepart.operation.id}` : '#/finances';
    document.body.classList.add('mode-saisie');
    let modifie = false;
    // Le centre affiché suit la date, le montant et les interventions : il est recalculé à chaque changement.
    let majCentres = null;
    const changement = () => { modifie = true; majCentres?.(); };
    const ctxCentres = contexteCentres(vue);
    const apercu = () => {
      const b = normaliserFinance({ ...brouillon, centres: null });
      if (!estDateIso(b.date)) return null;
      return lignesFinances([{ ...b, id: 'apercu', supprimeLe: null }], vue.stages)[0] || null;
    };
    const annees = anneesProposees([], jour, etat.reglages?.dateDebut,
      ...[brouillon.date, brouillon.mois, brouillon.moisDebut, brouillon.moisFin].filter(Boolean).map((d) => d.slice(0, 4)));
    const stages = stagesDates(vue.stages);

    function rendre() {
      titre(enModification ? 'Modifier la ligne' : 'Nouvelle ligne d’argent');
      const zoneMessages = h('div', { tabindex: '-1' });

      // --- sorte
      const etiquettePersonne = h('span', {});
      const majPersonne = () => {
        etiquettePersonne.textContent = { [SORTE_RECU]: 'Reçu de', [SORTE_PAYE_POUR_MOI]: 'Payé par' }[brouillon.sorte] || 'Personne';
      };
      majPersonne();
      const sorte = choixUnique({
        etiquette: 'C’est…',
        options: SORTES_FINANCES,
        valeur: brouillon.sorte,
        classe: 'sortes',
        rendreOption: (o) => [h('span', { class: 'sorte-titre' }, LIBELLES_SORTES[o]), h('span', { class: 'sorte-texte' }, AIDES_SORTES[o])],
        surChoix: (v) => {
          const avant = listeCategories(brouillon.sorte);
          brouillon.sorte = v;
          if (listeCategories(v) !== avant && brouillon.categorie && !valeursListe(listeCategories(v)).includes(brouillon.categorie)) brouillon.categorie = null;
          categorie.definir(brouillon.categorie);
          majPersonne();
          changement();
        },
      });
      sorte.groupe.forEach((b) => b.classList.add('sorte'));

      // --- montant et monnaie
      const idMontant = idUnique('montant');
      const montant = h('input', {
        type: 'text', id: idMontant, inputMode: 'decimal', autocomplete: 'off', value: brouillon.montantTexte || '',
        placeholder: '0', 'aria-describedby': `${idMontant}-aide`,
        oninput: () => { brouillon.montantTexte = montant.value; changement(); },
      });
      const monnaie = choixUnique({
        options: MONNAIES, valeur: brouillon.monnaie,
        surChoix: (v) => { brouillon.monnaie = v; changement(); },
      });
      monnaie.element.setAttribute('aria-label', 'Monnaie');
      const approximatif = h('input', {
        type: 'checkbox', checked: brouillon.approximatif,
        onchange: () => { brouillon.approximatif = approximatif.checked; changement(); },
      });

      // --- quand
      let liens = null;
      const zoneQuand = h('div');
      const zoneStage = h('p', { class: 'aide', 'aria-live': 'polite' });
      const majStage = () => {
        liens?.majJour();
        if (!stages.length) { remplacer(zoneStage); return; }
        let ref = null;
        if (brouillon.precision === 'Jour' && estDateIso(brouillon.date)) ref = brouillon.date;
        if (brouillon.precision === 'Mois' && brouillon.mois) ref = `${brouillon.mois}-15`;
        if (brouillon.precision === 'Période') { zoneStage.textContent = 'Sur plusieurs mois : rattachée à aucun stage.'; return; }
        if (!ref) { remplacer(zoneStage); return; }
        const st = stageDe(ref, stages);
        zoneStage.textContent = `Stage : ${st ? nomStage(st) : HORS_STAGE}`;
      };
      const rendreQuand = () => {
        if (brouillon.precision === 'Jour') {
          const champDate = h('input', {
            type: 'date', id: idUnique('date'), value: brouillon.date || '', max: '2999-12-31',
            oninput: () => { brouillon.date = champDate.value || null; majRaccourcis(); majStage(); changement(); },
          });
          const raccourcis = [['Aujourd’hui', () => aujourdhui()], ['Hier', () => ajouterJours(aujourdhui(), -1)]].map(([libelle, valeur]) => h('button', {
            type: 'button', class: 'puce',
            onclick: () => { champDate.value = valeur(); brouillon.date = champDate.value; majRaccourcis(); majStage(); changement(); },
          }, libelle));
          function majRaccourcis() {
            raccourcis[0].setAttribute('aria-pressed', String(brouillon.date === aujourdhui()));
            raccourcis[1].setAttribute('aria-pressed', String(brouillon.date === ajouterJours(aujourdhui(), -1)));
          }
          majRaccourcis();
          remplacer(zoneQuand, h('div', { class: 'champ' },
            h('label', { for: champDate.id }, 'Date'), champDate, h('div', { class: 'raccourcis' }, raccourcis)));
        } else if (brouillon.precision === 'Mois') {
          remplacer(zoneQuand, champMois('Mois', brouillon.mois, annees, (v) => { brouillon.mois = v; majStage(); changement(); }));
        } else {
          remplacer(zoneQuand,
            champMois('Du mois de', brouillon.moisDebut, annees, (v) => { brouillon.moisDebut = v; changement(); }),
            champMois('Au mois de (compris)', brouillon.moisFin, annees, (v) => { brouillon.moisFin = v; changement(); }),
            h('p', { class: 'aide' }, 'Une estimation sur plusieurs mois (par exemple le transport de janvier à novembre) compte dans « Toute la formation » et dans une année qui la contient, mais jamais dans un mois précis ni un stage : elle n’est pas répartie au hasard.'));
        }
        majStage();
      };
      const precision = choixUnique({
        etiquette: 'Quand ?',
        options: ['Jour', 'Mois', 'Période'],
        valeur: brouillon.precision,
        classe: 'segment segment-trois',
        rendreOption: (o) => ({ Jour: 'Un jour', Mois: 'Un mois', Période: 'Plusieurs mois' }[o]),
        surChoix: (v) => {
          // Mois proposés au départ : celui de la date déjà choisie ; pour une période, du début de la formation à ce mois.
          const moisRef = (estDateIso(brouillon.date) ? brouillon.date : jour).slice(0, 7);
          if (v === 'Mois' && !brouillon.mois) brouillon.mois = brouillon.moisDebut || moisRef;
          if (v === 'Période') {
            const debut = estDateIso(etat.reglages?.dateDebut) ? etat.reglages.dateDebut.slice(0, 7) : moisRef;
            if (!brouillon.moisDebut) brouillon.moisDebut = brouillon.mois || (debut < moisRef ? debut : moisRef);
            if (!brouillon.moisFin) brouillon.moisFin = moisRef;
          }
          if (v === 'Jour' && !brouillon.date) brouillon.date = jour;
          brouillon.precision = v;
          rendreQuand();
          changement();
        },
      });
      rendreQuand();

      // --- détails
      const categorie = menuListe({
        etiquette: 'Catégorie',
        valeurs: () => valeursListe(listeCategories(brouillon.sorte)),
        valeur: brouillon.categorie,
        surChoix: (v) => { brouillon.categorie = v; changement(); },
        surAjout: () => ajouterDansListe(listeCategories(brouillon.sorte)),
      });
      const personne = menuListe({
        etiquette: etiquettePersonne,
        valeurs: () => valeursListe('encadreurs'),
        valeur: brouillon.personne,
        surChoix: (v) => { brouillon.personne = v; changement(); },
        surAjout: () => ajouterDansListe('encadreurs'),
        aide: 'Un encadreur, ou une autre personne ajoutée à la liste des encadreurs.',
      });
      liens = champInterventions({
        vue,
        ids: brouillon.interventionIds || [],
        textes: brouillon.liensTexte || [],
        jour: () => (brouillon.precision === 'Jour' && estDateIso(brouillon.date) ? brouillon.date : null),
        surChangement: (ids, textes) => { brouillon.interventionIds = ids; brouillon.liensTexte = textes; changement(); },
      });
      const centres = champCentres({
        ctx: ctxCentres,
        centres: brouillon.centres,
        partsTexte: brouillon.partsTexte,
        apercu,
        monnaie: () => brouillon.monnaie,
        surChangement: (c, textes) => { brouillon.centres = c; brouillon.partsTexte = textes; changement(); },
      });
      majCentres = centres.maj;
      const idNote = idUnique('note');
      const note = h('textarea', { id: idNote, rows: 3, class: 'texte-extensible', oninput: () => { brouillon.note = note.value; changement(); } });
      note.value = brouillon.note || '';

      // --- enregistrement
      const boutonEnregistrer = h('button', { type: 'button', class: 'bouton bouton-principal', onclick: () => enregistrer(false) }, 'Enregistrer');
      const boutonEncore = enModification ? null
        : h('button', { type: 'button', class: 'bouton bouton-plein', onclick: () => enregistrer(true) }, 'Enregistrer et ajouter une autre');

      async function enregistrer(encore) {
        const b = normaliserFinance(brouillon);
        const { erreurs, avertissements } = verifierFinance(b, etat, aujourdhui());
        if (erreurs.length) {
          remplacer(zoneMessages, message('erreur', 'Il manque des informations :', erreurs));
          zoneMessages.scrollIntoView({ block: 'start' });
          zoneMessages.focus();
          return;
        }
        remplacer(zoneMessages);
        if (avertissements.length && !(await confirmer('Vérifie avant d’enregistrer', avertissements, { ok: 'Enregistrer quand même' }))) return;
        boutonEnregistrer.disabled = true;
        if (boutonEncore) boutonEncore.disabled = true;
        try {
          const res = preparerFinance(b, etat);
          const meta = [{ cle: 'finances', monnaie: b.monnaie }];
          if (!enModification) meta.push(metaCompteurs(res.compteurs));
          await ecrire({ finances: res.finances, meta });
          modifie = false;
          const quoi = `${texteMontantLigne(res.finance)} · ${LIBELLES_SORTES[res.finance.sorte].toLowerCase()}`;
          toast(enModification ? 'Ligne enregistrée.' : `Enregistré (${formaterNumero('FIN', res.finance.numero)}) : ${quoi}.`);
          if (encore) {
            // On garde la sorte, la monnaie, la catégorie et la date : pratique pour noter plusieurs dépenses d'un coup.
            brouillon = {
              ...brouillon, montantTexte: '', note: null,
              personne: ligneDepart ? brouillon.personne : null,
              interventionIds: ligneDepart ? brouillon.interventionIds : [], liensTexte: [],
              centres: null, partsTexte: [],
            };
            rendre();
            conteneur.querySelector(`#${CSS.escape(idMontantCourant)}`)?.focus();
            window.scrollTo(0, 0);
            return;
          }
          location.hash = retour;
        } catch (e) {
          console.error(e);
          remplacer(zoneMessages, message('erreur', "L'enregistrement a échoué.", [String(e.message || e), "Rien n'a été modifié. Réessaie."]));
          zoneMessages.focus();
        } finally {
          boutonEnregistrer.disabled = false;
          if (boutonEncore) boutonEncore.disabled = false;
        }
      }

      async function supprimer() {
        const ok = await confirmer('Supprimer cette ligne ?', [
          `La ligne ${formaterNumero('FIN', brouillon.numero)} sera supprimée.`,
          'Le numéro ne sera jamais réutilisé.',
        ], { ok: 'Supprimer', danger: true });
        if (!ok) return;
        await ecrire({ finances: preparerSuppressionSimple('finances', brouillon.id, etat) });
        modifie = false;
        toast('Ligne supprimée.');
        location.hash = retour;
      }

      async function annuler() {
        if (modifie && !(await confirmer(
          enModification ? 'Abandonner les modifications ?' : 'Abandonner cette ligne ?',
          'Ce que tu as saisi ne sera pas enregistré.',
          { ok: 'Abandonner', annuler: 'Continuer la saisie', danger: true },
        ))) return;
        modifie = false;
        location.hash = retour;
      }

      idMontantCourant = idMontant;
      remplacer(conteneur,
        h('h1', {}, enModification ? 'Modifier la ligne' : 'Nouvelle ligne d’argent',
          brouillon.numero ? h('span', { class: 'facultatif' }, ` · ${formaterNumero('FIN', brouillon.numero)}`) : null),
        ligneDepart ? h('p', { class: 'discret' }, `Intervention : ${etiquetteIntervention(ligneDepart)}`) : null,
        zoneMessages,
        h('section', { class: 'carte' }, sorte.element),
        h('section', { class: 'carte' },
          h('div', { class: 'champ' },
            h('label', { for: idMontant }, 'Montant'),
            h('div', { class: 'ligne-montant' }, montant, monnaie.element),
            h('p', { class: 'aide', id: `${idMontant}-aide` }, 'CDF sans centimes, USD avec cents (12,50). Les deux monnaies ne sont jamais converties.')),
          h('label', { class: 'case' }, approximatif,
            h('span', {}, 'Montant approximatif', h('span', { class: 'facultatif' }, ` (marqué ${SIGNE_APPROX} : une estimation, à remplacer plus tard si tu retrouves le vrai montant)`)))),
        h('section', { class: 'carte' }, precision.element, zoneQuand, zoneStage),
        h('section', { class: 'carte' }, centres.element),
        h('section', { class: 'carte' },
          h('h2', {}, 'Détails', h('span', { class: 'facultatif' }, ' (facultatif)')),
          categorie.element,
          personne.element,
          liens.element,
          h('div', { class: 'champ' },
            h('label', { for: idNote }, 'Note', h('span', { class: 'facultatif' }, ' (facultatif)')),
            note,
            h('p', { class: 'rappel' }, RAPPEL_CONFIDENTIALITE))),
        enModification ? h('div', { class: 'boutons' },
          h('button', { type: 'button', class: 'bouton bouton-danger', onclick: supprimer }, 'Supprimer cette ligne')) : null,
        boutonEncore ? h('div', { class: 'boutons' }, boutonEncore) : null,
        h('div', { class: 'barre-actions' },
          h('button', { type: 'button', class: 'bouton', onclick: annuler }, 'Annuler'),
          boutonEnregistrer));
    }

    let idMontantCourant = null;
    rendre();

    return {
      nonEnregistre: () => modifie,
      quitter() {
        if (!modifie) return true;
        return confirmer('Abandonner cette saisie ?', 'Ce que tu as saisi ne sera pas enregistré.', { ok: 'Abandonner', danger: true });
      },
      detruire() { document.body.classList.remove('mode-saisie'); },
    };
  },
};
