// Notes et apprentissages (comme « 04 Notes et apprentissages ») : la liste des notes
// (#/notes, #/notes?intervention=<id> pour celles d'une intervention), puis la saisie d'une note
// (#/note, #/note?intervention=<id> depuis une intervention, #/note/<id>).

import { etat, ecrire, metaCompteurs, surChangement } from '../donnees/depot.js';
import { RAPPEL_CONFIDENTIALITE, NON_CLASSEE, formaterNumero } from '../donnees/modele.js';
import {
  normaliserNote, verifierNote, preparerNote, preparerSuppressionSimple, brouillonDepuisNote,
} from '../donnees/carnets.js';
import { aujourdhui, ajouterJours, versFr, estDateIso } from '../calculs/dates.js';
import { correspond, normaliser } from '../calculs/texte.js';
import { h, remplacer, idUnique, nombre, pluriel } from '../ui/dom.js';
import { champRecherche, segment, menuListe, confirmer, toast, message } from '../ui/composants.js';
import { valeursListe, vueActuelle, ajouterDansListe, etiquetteIntervention, titre } from './commun.js';

const CHAMPS_TEXTE = [
  ['appris', 'Ce que j’ai appris'],
  ['questions', 'Questions à approfondir'],
  ['aReviser', 'Points à réviser'],
  ['references', 'Références bibliographiques'],
];

const SANS_STATUT = '\u0000sans';

// Recherche et statut choisis : gardés tant que l'app est ouverte.
let recherche = '';
let statutChoisi = '';

/** Badge du statut d'une note (couleurs du classeur : à réviser en orange, maîtrisé en vert). */
export function badgeStatutNote(statut) {
  if (!statut) return null;
  const n = normaliser(statut);
  const classe = n === normaliser('À réviser') ? 'badge badge-alerte'
    : n === normaliser('Maîtrisé') ? 'badge badge-succes' : 'badge';
  return h('span', { class: classe }, statut);
}

/** Notes actives, la plus récente d'abord. */
function notesTriees(notes) {
  return [...notes].sort((a, b) => {
    const da = estDateIso(a.date) ? a.date : '';
    const db = estDateIso(b.date) ? b.date : '';
    return db.localeCompare(da) || (b.numero || 0) - (a.numero || 0);
  });
}

/** Texte de l'intervention liée à une note, pour l'affichage et la recherche. */
function texteIntervention(note, vue) {
  if (note.interventionId) {
    const ligne = vue.lignesParId.get(note.interventionId);
    return ligne ? etiquetteIntervention(ligne) : 'Intervention supprimée';
  }
  return note.lienTexte ? `${note.lienTexte} (introuvable)` : null;
}

function ligneNote(note, vue) {
  const intervention = texteIntervention(note, vue);
  return h('li', {}, h('a', { class: 'ligne-lien', href: `#/note/${note.id}`, 'aria-label': `Modifier la note ${formaterNumero('NOT', note.numero)}` },
    h('div', { class: 'ligne-lien-entete' },
      h('span', { class: 'ligne-lien-titre' }, note.sujet || 'Sujet à compléter'),
      badgeStatutNote(note.statut)),
    h('div', { class: 'discret' }, [formaterNumero('NOT', note.numero), note.date ? versFr(note.date) : 'Date à compléter', note.specialite].filter(Boolean).join(' · ')),
    intervention ? h('div', { class: 'discret' }, `Intervention : ${intervention}`) : null,
    note.appris ? h('p', { class: 'apercu' }, note.appris) : null));
}

/** Écran « Notes » (#/notes). */
export const ecranNotes = {
  afficher(conteneur, { requete } = {}) {
    titre('Notes');
    const interventionId = (requete && requete.get('intervention')) || null;
    const zoneResultats = h('div', { 'aria-live': 'polite' });
    const idRecherche = idUnique('recherche');
    const champ = h('input', {
      type: 'search', id: idRecherche, value: recherche, autocomplete: 'off', enterKeyHint: 'search', placeholder: 'Sujet, mot…',
    });
    let minuteur = null;
    champ.addEventListener('input', () => {
      clearTimeout(minuteur);
      minuteur = setTimeout(() => { recherche = champ.value; rendreResultats(); }, 200);
    });
    const idStatut = idUnique('statut');
    const menuStatut = h('select', { id: idStatut });
    menuStatut.addEventListener('change', () => { statutChoisi = menuStatut.value; rendreResultats(); });

    function rendreMenu(notes) {
      const statuts = [...new Set([...valeursListe('statutsNotes'), ...notes.map((n) => n.statut).filter(Boolean)])];
      const compte = (s) => notes.filter((n) => (s === SANS_STATUT ? !n.statut : n.statut === s)).length;
      if (statutChoisi && statutChoisi !== SANS_STATUT && !statuts.includes(statutChoisi)) statutChoisi = '';
      remplacer(menuStatut,
        h('option', { value: '' }, 'Tous les statuts'),
        statuts.map((s) => h('option', { value: s, selected: s === statutChoisi }, `${s} (${nombre(compte(s))})`)),
        compte(SANS_STATUT) ? h('option', { value: SANS_STATUT, selected: statutChoisi === SANS_STATUT }, `Sans statut (${nombre(compte(SANS_STATUT))})`) : null);
      menuStatut.value = statutChoisi;
    }

    function rendreResultats() {
      const vue = vueActuelle();
      let notes = vue.notes;
      if (interventionId) notes = notes.filter((n) => n.interventionId === interventionId);
      rendreMenu(notes);
      const gardees = notesTriees(notes).filter((n) => {
        if (statutChoisi === SANS_STATUT ? n.statut : statutChoisi && n.statut !== statutChoisi) return false;
        if (!recherche.trim()) return true;
        const texte = [n.sujet, n.specialite, n.appris, n.questions, n.aReviser, n.references, n.statut,
          formaterNumero('NOT', n.numero), texteIntervention(n, vue)].filter(Boolean).join(' ');
        return correspond(texte, recherche);
      });
      if (!notes.length) {
        remplacer(zoneResultats, h('div', { class: 'carte vide' },
          h('p', {}, interventionId ? 'Aucune note pour cette intervention.' : 'Aucune note pour l’instant.'),
          h('p', {}, 'Une note garde ce que tu as appris (au bloc, en cours, en lisant), tes questions et les points à revoir.')));
        return;
      }
      remplacer(zoneResultats,
        h('p', { class: 'discret' }, gardees.length === notes.length
          ? pluriel(notes.length, 'note')
          : `${nombre(gardees.length)} sur ${pluriel(notes.length, 'note')}`),
        gardees.length
          ? h('section', { class: 'carte' }, h('ul', { class: 'liste-simple' }, gardees.map((n) => ligneNote(n, vue))))
          : h('div', { class: 'carte vide' }, h('p', {}, 'Aucune note ne correspond.')));
    }

    const vue = vueActuelle();
    const ligne = interventionId ? vue.lignesParId.get(interventionId) : null;
    rendreResultats();
    remplacer(conteneur,
      h('p', {}, ligne
        ? h('a', { href: `#/operation/${ligne.operation.id}` }, '‹ Intervention')
        : h('a', { href: '#/suivi' }, '‹ Suivi')),
      h('h1', {}, 'Notes'),
      interventionId ? h('div', { class: 'filtres-resume' },
        h('p', {}, h('strong', {}, 'Intervention : '), ligne ? etiquetteIntervention(ligne) : 'supprimée'),
        h('a', { class: 'bouton-lien', href: '#/notes' }, 'Toutes les notes')) : h('p', { class: 'discret' }, 'Ce que tu as appris, les questions à approfondir et les points à réviser.'),
      h('a', {
        class: 'bouton bouton-principal bouton-geant bouton-haut',
        href: interventionId ? `#/note?${new URLSearchParams({ intervention: interventionId })}` : '#/note',
      }, '＋ Nouvelle note'),
      h('div', { class: 'ligne-champs filtres-competences' },
        h('div', { class: 'champ' }, h('label', { for: idRecherche }, 'Rechercher'), champ),
        h('div', { class: 'champ' }, h('label', { for: idStatut }, 'Statut'), menuStatut)),
      zoneResultats);
    const desabonner = surChangement(rendreResultats);
    return { detruire: () => { desabonner(); clearTimeout(minuteur); } };
  },
};

/** Saisie d'une note (#/note, #/note?intervention=<id>, #/note/<id>). */
export const ecranNote = {
  afficher(conteneur, { params, requete }) {
    const id = params[0] || null;
    const enModification = Boolean(id);
    const vue = vueActuelle();
    let brouillon;
    if (enModification) {
      brouillon = brouillonDepuisNote(id, etat);
      if (!brouillon) {
        titre('Note introuvable');
        remplacer(conteneur, h('div', { class: 'carte' },
          h('h1', {}, 'Note introuvable'),
          h('p', {}, 'Elle a peut-être été supprimée.'),
          h('a', { class: 'bouton', href: '#/notes' }, 'Retour aux notes')));
        return {};
      }
    } else {
      const depuis = requete && requete.get('intervention');
      const ligne = depuis ? vue.lignesParId.get(depuis) : null;
      brouillon = {
        id: null, date: aujourdhui(), sujet: null,
        specialite: ligne && ligne.specialite !== NON_CLASSEE ? ligne.specialite : null,
        interventionId: ligne ? ligne.id : null, lienTexte: null,
        appris: null, questions: null, aReviser: null, references: null,
        statut: valeursListe('statutsNotes')[0] || null,
      };
    }
    // Où revenir : l'intervention si la note a été commencée depuis elle, sinon la liste.
    const ligneDepart = !enModification && brouillon.interventionId ? vue.lignesParId.get(brouillon.interventionId) : null;
    const retour = ligneDepart ? `#/operation/${ligneDepart.operation.id}` : '#/notes';

    titre(enModification ? 'Modifier la note' : 'Nouvelle note');
    document.body.classList.add('mode-saisie');
    let modifie = false;
    const changement = () => { modifie = true; };
    const zoneMessages = h('div', { tabindex: '-1' });

    const idSujet = idUnique('sujet');
    const sujet = h('input', {
      type: 'text', id: idSujet, value: brouillon.sujet || '', autocomplete: 'off', required: true,
      oninput: () => { brouillon.sujet = sujet.value; changement(); },
    });

    const champDate = h('input', {
      type: 'date', id: idUnique('date'), value: brouillon.date || '', max: '2999-12-31', required: true,
      oninput: () => { brouillon.date = champDate.value || null; majRaccourcis(); changement(); },
    });
    const raccourcis = [
      ['Aujourd’hui', () => aujourdhui()],
      ['Hier', () => ajouterJours(aujourdhui(), -1)],
    ].map(([libelle, valeur]) => h('button', {
      type: 'button', class: 'puce',
      onclick: () => { champDate.value = valeur(); brouillon.date = champDate.value; majRaccourcis(); changement(); },
    }, libelle));
    function majRaccourcis() {
      raccourcis[0].setAttribute('aria-pressed', String(brouillon.date === aujourdhui()));
      raccourcis[1].setAttribute('aria-pressed', String(brouillon.date === ajouterJours(aujourdhui(), -1)));
    }
    majRaccourcis();

    const statuts = [...new Set([...valeursListe('statutsNotes'), brouillon.statut].filter(Boolean))];
    const statut = segment({
      etiquette: 'Statut',
      options: statuts,
      valeur: brouillon.statut,
      surChoix: (v) => { brouillon.statut = v; changement(); },
    });
    statut.element.querySelector('.segment').classList.add('segment-souple');

    const specialite = menuListe({
      etiquette: 'Spécialité',
      valeurs: () => valeursListe('specialites'),
      valeur: brouillon.specialite,
      surChoix: (v) => { brouillon.specialite = v; changement(); },
      surAjout: () => ajouterDansListe('specialites'),
    });

    // Intervention liée : choisie par son étiquette « INT-000006 · 08/12/2026 · nom ».
    const parEtiquette = new Map(vue.lignes.map((l) => [etiquetteIntervention(l), l]));
    const ligneLiee = brouillon.interventionId ? vue.lignesParId.get(brouillon.interventionId) : null;
    const zoneLien = h('div');
    function majLien() {
      if (brouillon.interventionId && !ligneLiee && !brouillon.choisieIci) {
        remplacer(zoneLien, h('p', { class: 'aide' }, 'L’intervention liée a été supprimée du journal. Tu peux en choisir une autre.'));
      } else if (!brouillon.interventionId && brouillon.lienTexte) {
        remplacer(zoneLien, h('p', { class: 'aide' }, `Dans le classeur : « ${brouillon.lienTexte} » (intervention introuvable). Choisis l’intervention pour la relier.`));
      } else remplacer(zoneLien);
    }
    const intervention = champRecherche({
      etiquette: 'Intervention liée',
      facultatif: true,
      placeholder: 'Nom, date ou INT-…',
      elements: () => vue.lignes.map((l) => ({ valeur: etiquetteIntervention(l), sousTexte: [l.specialite, l.etablissement].filter(Boolean).join(' · ') })),
      recents: () => vue.lignes.slice(0, 6).map(etiquetteIntervention),
      maxPuces: 3,
      valeur: ligneLiee ? etiquetteIntervention(ligneLiee) : null,
      surChoix: (v) => {
        const l = v ? parEtiquette.get(v) : null;
        if (l) {
          brouillon.interventionId = l.id;
          brouillon.lienTexte = null;
          brouillon.choisieIci = true;
          if (!brouillon.specialite && l.specialite && l.specialite !== NON_CLASSEE) {
            brouillon.specialite = l.specialite;
            specialite.definir(l.specialite);
          }
        } else {
          brouillon.interventionId = null;
        }
        majLien();
        changement();
      },
    });
    majLien();

    const zones = CHAMPS_TEXTE.map(([champ, etiquette]) => {
      const idTexte = idUnique('texte');
      const zone = h('textarea', { id: idTexte, rows: 4, class: 'texte-extensible', oninput: () => { brouillon[champ] = zone.value; changement(); } });
      zone.value = brouillon[champ] || '';
      return h('div', { class: 'champ' },
        h('label', { for: idTexte }, etiquette, h('span', { class: 'facultatif' }, ' (facultatif)')),
        zone,
        h('p', { class: 'rappel' }, RAPPEL_CONFIDENTIALITE));
    });

    const boutonEnregistrer = h('button', { type: 'button', class: 'bouton bouton-principal', onclick: enregistrer }, 'Enregistrer');

    async function enregistrer() {
      const b = normaliserNote(brouillon);
      const { erreurs, avertissements } = verifierNote(b, etat, aujourdhui());
      if (erreurs.length) {
        remplacer(zoneMessages, message('erreur', 'Il manque des informations :', erreurs));
        zoneMessages.scrollIntoView({ block: 'start' });
        zoneMessages.focus();
        return;
      }
      remplacer(zoneMessages);
      if (avertissements.length && !(await confirmer('Vérifie avant d’enregistrer', avertissements, { ok: 'Enregistrer quand même' }))) return;
      boutonEnregistrer.disabled = true;
      try {
        const res = preparerNote(b, etat);
        await ecrire({ notes: res.notes, meta: enModification ? [] : [metaCompteurs(res.compteurs)] });
        modifie = false;
        toast(enModification ? 'Note enregistrée.' : `Note enregistrée (${formaterNumero('NOT', res.note.numero)}).`);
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
      const ok = await confirmer('Supprimer cette note ?', [
        `La note ${formaterNumero('NOT', brouillon.numero)}${brouillon.sujet ? ` « ${brouillon.sujet} »` : ''} sera supprimée.`,
        'Le numéro ne sera jamais réutilisé.',
      ], { ok: 'Supprimer', danger: true });
      if (!ok) return;
      await ecrire({ notes: preparerSuppressionSimple('notes', brouillon.id, etat) });
      modifie = false;
      toast('Note supprimée.');
      location.hash = retour;
    }

    async function annuler() {
      if (modifie && !(await confirmer(
        enModification ? 'Abandonner les modifications ?' : 'Abandonner cette note ?',
        'Ce que tu as saisi ne sera pas enregistré.',
        { ok: 'Abandonner', annuler: 'Continuer la saisie', danger: true },
      ))) return;
      modifie = false;
      location.hash = retour;
    }

    remplacer(conteneur,
      h('h1', {}, enModification ? 'Modifier la note' : 'Nouvelle note',
        brouillon.numero ? h('span', { class: 'facultatif' }, ` · ${formaterNumero('NOT', brouillon.numero)}`) : null),
      zoneMessages,
      h('section', { class: 'carte', 'aria-label': 'La note' },
        h('div', { class: 'champ' },
          h('label', { for: idSujet }, 'Sujet'),
          sujet,
          h('p', { class: 'rappel' }, RAPPEL_CONFIDENTIALITE)),
        h('div', { class: 'champ' },
          h('label', { for: champDate.id }, 'Date'),
          champDate,
          h('div', { class: 'raccourcis' }, raccourcis)),
        statut.element,
        intervention.element,
        zoneLien,
        specialite.element),
      h('section', { class: 'carte', 'aria-label': 'Contenu de la note' }, zones),
      enModification ? h('div', { class: 'boutons' },
        h('button', { type: 'button', class: 'bouton bouton-danger', onclick: supprimer }, 'Supprimer cette note')) : null,
      h('div', { class: 'barre-actions' },
        h('button', { type: 'button', class: 'bouton', onclick: annuler }, 'Annuler'),
        boutonEnregistrer));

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
