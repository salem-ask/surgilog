// Fiches d'interventions (comme « 03 Fiches d’interventions ») : une fiche technique par intervention,
// en 14 rubriques. Liste (#/fiches) puis saisie (#/fiche, #/fiche?intervention=<nom>, #/fiche/<id>).
// Depuis une intervention, « &operation=<id> » ramène à l'opération après l'enregistrement.

import { etat, ecrire, metaCompteurs, surChangement } from '../donnees/depot.js';
import { RAPPEL_CONFIDENTIALITE, RUBRIQUES_FICHE, NON_CLASSEE, formaterNumero } from '../donnees/modele.js';
import {
  normaliserFiche, verifierFiche, preparerFiche, preparerSuppressionSimple, brouillonDepuisFiche, ficheDe, rubriquesRemplies,
} from '../donnees/carnets.js';
import { specialiteDe } from '../calculs/calculs.js';
import { correspond, normaliser, comparerFr } from '../calculs/texte.js';
import { h, remplacer, idUnique, nombre, pluriel } from '../ui/dom.js';
import { champRecherche, confirmer, toast, message } from '../ui/composants.js';
import { valeursListe, vueActuelle, interventionsRecentes, ajouterDansListe, titre } from './commun.js';

const SANS_FICHE_MAX = 5;
let recherche = '';

/**
 * Adresse de la fiche d'une intervention : la fiche existante, ou une nouvelle fiche préremplie.
 * operationId : l'opération où revenir après l'enregistrement ; plus : autres paramètres (regles: '1'
 * ouvre la fiche sur ses règles d'or).
 */
export function lienFiche(nom, fiches, operationId = null, plus = {}) {
  const f = ficheDe(nom, fiches);
  const suite = { ...(operationId ? { operation: operationId } : {}), ...plus };
  if (f) return Object.keys(suite).length ? `#/fiche/${f.id}?${new URLSearchParams(suite)}` : `#/fiche/${f.id}`;
  return `#/fiche?${new URLSearchParams({ intervention: nom, ...suite })}`;
}

/** Nombre d'interventions enregistrées par nom (sans tenir compte des accents ni des majuscules). */
function comptesInterventions(vue) {
  const compte = new Map();
  for (const l of vue.lignes) {
    if (!l.nom) continue;
    const k = normaliser(l.nom);
    compte.set(k, (compte.get(k) || 0) + 1);
  }
  return compte;
}

function faite(n) {
  return n ? `faite ${n > 1 ? `${nombre(n)} fois` : 'une fois'}` : 'pas encore faite';
}

function ligneFiche(f, fois) {
  const remplies = rubriquesRemplies(f);
  return h('li', {}, h('a', { class: 'ligne-lien', href: `#/fiche/${f.id}`, 'aria-label': `Ouvrir la fiche ${f.intervention || ''}` },
    h('div', { class: 'ligne-lien-entete' },
      h('span', { class: 'ligne-lien-titre' }, f.intervention || 'Intervention à compléter'),
      h('span', { class: remplies === RUBRIQUES_FICHE.length ? 'badge badge-succes' : remplies ? 'badge' : 'badge badge-alerte' },
        `${nombre(remplies)}/${RUBRIQUES_FICHE.length}`)),
    h('div', { class: 'discret' }, [formaterNumero('FIC', f.numero), faite(fois), f.reglesOr ? '★ règles d’or' : null].filter(Boolean).join(' · ')),
    f.rubriques?.[0] ? h('p', { class: 'apercu' }, f.rubriques[0]) : null));
}

/** Écran « Fiches d'interventions » (#/fiches). */
export const ecranFiches = {
  afficher(conteneur) {
    titre('Fiches d’interventions');
    const zoneResultats = h('div', { 'aria-live': 'polite' });
    const zoneSansFiche = h('div');
    const idRecherche = idUnique('recherche');
    const champ = h('input', {
      type: 'search', id: idRecherche, value: recherche, autocomplete: 'off', enterKeyHint: 'search', placeholder: 'Intervention, spécialité, mot du texte…',
    });
    let minuteur = null;
    champ.addEventListener('input', () => {
      clearTimeout(minuteur);
      minuteur = setTimeout(() => { recherche = champ.value; rendreResultats(); }, 200);
    });

    function rendreSansFiche(vue, compte) {
      const avecFiche = new Set(vue.fiches.filter((f) => f.intervention).map((f) => normaliser(f.intervention)));
      const noms = new Map();
      for (const l of vue.lignes) if (l.nom && !avecFiche.has(normaliser(l.nom)) && !noms.has(normaliser(l.nom))) noms.set(normaliser(l.nom), l.nom);
      const sans = [...noms.entries()].map(([k, nom]) => ({ nom, fois: compte.get(k) || 0 }))
        .sort((a, b) => b.fois - a.fois || comparerFr(a.nom, b.nom));
      remplacer(zoneSansFiche, sans.length ? h('section', { class: 'carte', 'aria-labelledby': 'titre-sans-fiche' },
        h('h2', { id: 'titre-sans-fiche' }, 'Interventions faites sans fiche'),
        h('p', { class: 'discret' }, 'Les plus fréquentes d’abord : touche une intervention pour commencer sa fiche.'),
        h('ul', { class: 'liste-simple' }, sans.slice(0, SANS_FICHE_MAX).map((s) => h('li', {},
          h('a', { class: 'ligne-lien', href: lienFiche(s.nom, vue.fiches) },
            h('div', { class: 'ligne-lien-entete' },
              h('span', { class: 'ligne-lien-titre' }, s.nom),
              h('span', { class: 'lien-action' }, '＋ Créer la fiche')),
            h('div', { class: 'discret' }, faite(s.fois)))))),
        sans.length > SANS_FICHE_MAX ? h('p', { class: 'discret' }, `Et ${pluriel(sans.length - SANS_FICHE_MAX, 'autre intervention', 'autres interventions')}.`) : null) : null);
    }

    function rendreResultats() {
      const vue = vueActuelle();
      const compte = comptesInterventions(vue);
      rendreSansFiche(vue, compte);
      const fiches = vue.fiches;
      if (!fiches.length) {
        remplacer(zoneResultats, h('div', { class: 'carte vide' },
          h('p', {}, 'Aucune fiche pour l’instant.'),
          h('p', {}, 'Une fiche résume une intervention en 14 rubriques : indications, étapes opératoires, complications… À relire avant le bloc.')));
        return;
      }
      const gardees = fiches.filter((f) => !recherche.trim() || correspond(
        [f.intervention, specialiteDe(f.intervention, vue.index), formaterNumero('FIC', f.numero), f.reglesOr, ...(f.rubriques || [])].filter(Boolean).join(' '), recherche));
      // Groupes par spécialité, dans l'ordre de la liste des spécialités ; « Non classée » à la fin.
      const ordre = valeursListe('specialites');
      const groupes = new Map();
      for (const f of gardees) {
        const sp = f.intervention ? specialiteDe(f.intervention, vue.index) : NON_CLASSEE;
        if (!groupes.has(sp)) groupes.set(sp, []);
        groupes.get(sp).push(f);
      }
      const rang = (sp) => (ordre.includes(sp) ? ordre.indexOf(sp) : ordre.length + (sp === NON_CLASSEE ? 1 : 0));
      const blocs = [...groupes.entries()].sort((a, b) => rang(a[0]) - rang(b[0]) || comparerFr(a[0], b[0])).flatMap(([sp, liste]) => [
        h('h2', { class: 'titre-mois' }, sp),
        h('section', { class: 'carte' }, h('ul', { class: 'liste-simple' },
          liste.sort((a, b) => comparerFr(a.intervention || '', b.intervention || ''))
            .map((f) => ligneFiche(f, compte.get(normaliser(f.intervention || '')) || 0)))),
      ]);
      remplacer(zoneResultats,
        h('p', { class: 'discret' }, gardees.length === fiches.length
          ? pluriel(fiches.length, 'fiche')
          : `${nombre(gardees.length)} sur ${pluriel(fiches.length, 'fiche')}`),
        blocs.length ? blocs : h('div', { class: 'carte vide' }, h('p', {}, 'Aucune fiche ne correspond.')));
    }

    rendreResultats();
    remplacer(conteneur,
      h('p', {}, h('a', { href: '#/suivi' }, '‹ Suivi')),
      h('h1', {}, 'Fiches d’interventions'),
      h('p', { class: 'discret' }, 'Ta bibliothèque : une fiche par intervention, en 14 rubriques.'),
      h('a', { class: 'bouton bouton-principal bouton-geant bouton-haut', href: '#/fiche' }, '＋ Nouvelle fiche'),
      h('div', { class: 'champ' }, h('label', { for: idRecherche }, 'Rechercher'), champ),
      zoneResultats,
      zoneSansFiche);
    const desabonner = surChangement(rendreResultats);
    return { detruire: () => { desabonner(); clearTimeout(minuteur); } };
  },
};

/** Saisie d'une fiche (#/fiche, #/fiche?intervention=<nom>, #/fiche/<id>). */
export const ecranFiche = {
  afficher(conteneur, { params, requete }) {
    let id = params[0] || null;
    const vue = vueActuelle();
    const depuis = (requete && requete.get('intervention')) || null;
    const operationId = (requete && requete.get('operation')) || null;
    const versRegles = (requete && requete.get('regles')) === '1';
    // Une fiche existe déjà pour cette intervention : on l'ouvre au lieu d'en commencer une autre.
    if (!id && depuis) {
      const existante = ficheDe(depuis, etat.fiches);
      if (existante) {
        id = existante.id;
        const suite = new URLSearchParams(requete);
        suite.delete('intervention');
        const reste = suite.toString();
        history.replaceState(null, '', `#/fiche/${id}${reste ? `?${reste}` : ''}`);
      }
    }
    const enModification = Boolean(id);
    let brouillon;
    if (enModification) {
      brouillon = brouillonDepuisFiche(id, etat);
      if (!brouillon) {
        titre('Fiche introuvable');
        remplacer(conteneur, h('div', { class: 'carte' },
          h('h1', {}, 'Fiche introuvable'),
          h('p', {}, 'Elle a peut-être été supprimée.'),
          h('a', { class: 'bouton', href: '#/fiches' }, 'Retour aux fiches')));
        return {};
      }
    } else {
      brouillon = { id: null, intervention: depuis, reglesOr: null, rubriques: RUBRIQUES_FICHE.map(() => null) };
    }
    // Où revenir : l'opération si la fiche a été ouverte depuis une de ses interventions, sinon la liste.
    const retour = operationId && vue.operations.has(operationId) ? `#/operation/${operationId}` : '#/fiches';

    titre(enModification ? 'Fiche d’intervention' : 'Nouvelle fiche');
    document.body.classList.add('mode-saisie');
    let modifie = false;
    const zoneMessages = h('div', { tabindex: '-1' });
    const progression = h('p', { class: 'aide', 'aria-live': 'polite' });
    function majProgression() {
      const n = brouillon.rubriques.filter((r) => r && r.trim()).length;
      progression.textContent = `${nombre(n)} rubrique${n > 1 ? 's' : ''} remplie${n > 1 ? 's' : ''} sur ${RUBRIQUES_FICHE.length}. Remplis-les à ton rythme : tout est facultatif.`;
    }
    const changement = () => { modifie = true; majProgression(); };

    const compte = comptesInterventions(vue);
    const intervention = champRecherche({
      etiquette: 'Intervention',
      elements: () => vueActuelle().listes.interventions.map((e) => ({ valeur: e.valeur, sousTexte: e.specialite })),
      recents: () => interventionsRecentes(vueActuelle()),
      valeur: brouillon.intervention,
      sousTexte: (v) => `Spécialité : ${specialiteDe(v, vueActuelle().index)} · ${faite(compte.get(normaliser(v)) || 0)}`,
      surChoix: (v) => { brouillon.intervention = v; changement(); },
      surAjout: (texte) => ajouterDansListe('interventions', texte),
    });

    const idRegles = idUnique('regles');
    const regles = h('textarea', {
      id: idRegles, rows: 3, class: 'texte-extensible',
      oninput: () => { brouillon.reglesOr = regles.value; changement(); },
    });
    regles.value = brouillon.reglesOr || '';
    const carteRegles = h('section', { class: 'carte carte-regles-or', 'aria-label': 'Règles d’or' },
      h('div', { class: 'champ' },
        h('label', { for: idRegles, class: 'regles-or-titre' }, '★ Règles d’or', h('span', { class: 'facultatif' }, ' (facultatif)')),
        h('p', { class: 'aide' }, 'Ce que tu veux te rappeler à chaque fois que tu fais cette intervention, écrit comme tu veux. '
          + 'Elles s’affichent quand tu choisis cette intervention dans une opération.'),
        regles,
        h('p', { class: 'rappel' }, RAPPEL_CONFIDENTIALITE)));

    const zones = RUBRIQUES_FICHE.map((rubrique, i) => {
      const idTexte = idUnique('rubrique');
      const zone = h('textarea', { id: idTexte, rows: 3, class: 'texte-extensible', oninput: () => { brouillon.rubriques[i] = zone.value; changement(); } });
      zone.value = brouillon.rubriques[i] || '';
      return h('div', { class: 'champ' },
        h('label', { for: idTexte }, rubrique),
        zone,
        h('p', { class: 'rappel' }, RAPPEL_CONFIDENTIALITE));
    });

    const boutonEnregistrer = h('button', { type: 'button', class: 'bouton bouton-principal', onclick: enregistrer }, 'Enregistrer');

    async function enregistrer() {
      const b = normaliserFiche(brouillon);
      const { erreurs, avertissements } = verifierFiche(b, etat);
      if (erreurs.length) {
        remplacer(zoneMessages, message('erreur', 'À corriger :', erreurs));
        zoneMessages.scrollIntoView({ block: 'start' });
        zoneMessages.focus();
        return;
      }
      remplacer(zoneMessages);
      if (avertissements.length && !(await confirmer('Vérifie avant d’enregistrer', avertissements, { ok: 'Enregistrer quand même' }))) return;
      boutonEnregistrer.disabled = true;
      try {
        const res = preparerFiche(b, etat);
        await ecrire({ fiches: res.fiches, meta: enModification ? [] : [metaCompteurs(res.compteurs)] });
        modifie = false;
        toast(enModification ? 'Fiche enregistrée.' : `Fiche enregistrée (${formaterNumero('FIC', res.fiche.numero)}).`);
        location.hash = retour;
      } catch (e) {
        console.error(e);
        remplacer(zoneMessages, message('erreur', "L'enregistrement a échoué.", [String(e.message || e), "Rien n'a été modifié. Réessaie."]));
        zoneMessages.focus();
      } finally {
        boutonEnregistrer.disabled = false;
      }
    }

    async function supprimer() {
      const ok = await confirmer('Supprimer cette fiche ?', [
        `La fiche ${formaterNumero('FIC', brouillon.numero)}${brouillon.intervention ? ` « ${brouillon.intervention} »` : ''} et ses 14 rubriques seront supprimées.`,
        'Tes interventions ne sont pas touchées. Le numéro ne sera jamais réutilisé.',
      ], { ok: 'Supprimer', danger: true });
      if (!ok) return;
      await ecrire({ fiches: preparerSuppressionSimple('fiches', brouillon.id, etat) });
      modifie = false;
      toast('Fiche supprimée.');
      location.hash = retour;
    }

    async function annuler() {
      if (modifie && !(await confirmer(
        enModification ? 'Abandonner les modifications ?' : 'Abandonner cette fiche ?',
        'Ce que tu as saisi ne sera pas enregistré.',
        { ok: 'Abandonner', annuler: 'Continuer la saisie', danger: true },
      ))) return;
      modifie = false;
      location.hash = retour;
    }

    majProgression();
    remplacer(conteneur,
      h('h1', {}, enModification ? 'Fiche d’intervention' : 'Nouvelle fiche',
        brouillon.numero ? h('span', { class: 'facultatif' }, ` · ${formaterNumero('FIC', brouillon.numero)}`) : null),
      zoneMessages,
      h('section', { class: 'carte', 'aria-label': 'L’intervention' }, intervention.element, progression),
      carteRegles,
      h('section', { class: 'carte', 'aria-label': 'Les 14 rubriques' }, zones),
      enModification ? h('div', { class: 'boutons' },
        h('button', { type: 'button', class: 'bouton bouton-danger', onclick: supprimer }, 'Supprimer cette fiche')) : null,
      h('div', { class: 'barre-actions' },
        h('button', { type: 'button', class: 'bouton', onclick: annuler }, 'Annuler'),
        boutonEnregistrer));

    // Ouverte depuis « Ajouter une règle d'or » : on va droit à la case (après le routeur, qui
    // place d'abord le focus sur le contenu de l'écran).
    if (versRegles) {
      setTimeout(() => {
        carteRegles.scrollIntoView({ block: 'start' });
        regles.focus({ preventScroll: true });
      }, 0);
    }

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
