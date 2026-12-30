// Stages (comme « 06 Stages et services ») : la liste des stages avec leur statut et le nombre
// d'interventions rattachées, puis la saisie d'un stage (#/stage, #/stage/<id>).
// Une intervention appartient au stage en cours à sa date (règle de calculs/stages.js).

import { etat, ecrire, metaCompteurs, surChangement } from '../donnees/depot.js';
import { RAPPEL_CONFIDENTIALITE, formaterNumero } from '../donnees/modele.js';
import {
  normaliserStage, verifierStage, preparerStage, preparerSuppressionSimple, brouillonDepuisStage,
} from '../donnees/carnets.js';
import { statutStage, nomStage, datesStage, HORS_STAGE } from '../calculs/stages.js';
import { aujourdhui, estDateIso, versFr } from '../calculs/dates.js';
import { h, remplacer, idUnique, nombre, pluriel } from '../ui/dom.js';
import { menuListe, confirmer, toast, message } from '../ui/composants.js';
import { valeursListe, vueActuelle, ajouterDansListe, titre, nomEtablissement } from './commun.js';

const CLASSE_STATUT = {
  'En cours': 'badge badge-succes',
  'À venir': 'badge',
  Terminé: 'badge badge-termine',
  'Dates à vérifier': 'badge badge-alerte',
  '': 'badge badge-alerte',
};

/** Badge du statut d'un stage. */
export function badgeStatut(statut) {
  return h('span', { class: CLASSE_STATUT[statut] ?? 'badge' }, statut || 'Dates à compléter');
}

/** Adresse du journal filtré sur un stage (id) ou sur « hors stage ». */
export function lienJournalStage(id) {
  return `#/journal?${new URLSearchParams({ stage: id })}`;
}

/** Stages actifs, le plus récent d'abord ; ceux sans date de début à la fin. */
function stagesTries(stages) {
  return [...stages].sort((a, b) => {
    const da = estDateIso(a.debut) ? a.debut : '';
    const db = estDateIso(b.debut) ? b.debut : '';
    if (!da !== !db) return da ? -1 : 1;
    return db.localeCompare(da) || (b.numero || 0) - (a.numero || 0);
  });
}

function carteStage(st, interventions, jour) {
  const statut = statutStage(st, jour);
  return h('li', {}, h('div', { class: 'stage' },
    h('div', { class: 'ligne-lien-entete' },
      h('a', { class: 'ligne-lien-titre', href: `#/stage/${st.id}`, 'aria-label': `Modifier le stage ${nomStage(st)}` },
        [nomEtablissement(st.etablissement), st.service].filter(Boolean).join(' · ') || 'Lieu à compléter'),
      badgeStatut(statut)),
    h('div', { class: 'discret' }, [formaterNumero('STG', st.numero), st.specialite].filter(Boolean).join(' · ')),
    h('div', {}, datesStage(st)),
    st.encadreur ? h('div', { class: 'discret' }, `Encadreur : ${st.encadreur}`) : null,
    interventions
      ? h('a', { class: 'bouton-lien', href: lienJournalStage(st.id) }, `${pluriel(interventions, 'intervention')} → voir dans le journal`)
      : h('div', { class: 'discret' }, 'Aucune intervention rattachée pour l’instant.')));
}

/** Écran « Stages » (#/stages). */
export const ecranStages = {
  afficher(conteneur) {
    titre('Stages');
    function rendre() {
      const vue = vueActuelle();
      const jour = aujourdhui();
      const parStage = new Map();
      let horsStage = 0;
      for (const l of vue.lignes) {
        if (!l.nom) continue;
        if (l.stage) parStage.set(l.stage.id, (parStage.get(l.stage.id) || 0) + 1);
        else horsStage += 1;
      }
      const stages = stagesTries(vue.stages);
      const enCours = stages.filter((st) => statutStage(st, jour) === 'En cours');
      remplacer(conteneur,
        h('p', {}, h('a', { href: '#/suivi' }, '‹ Suivi')),
        h('h1', {}, 'Stages'),
        h('p', { class: 'discret' }, `Chaque intervention est rattachée au stage en cours à sa date. Sans stage à cette date : « ${HORS_STAGE} ».`),
        h('a', { class: 'bouton bouton-principal bouton-geant bouton-haut', href: '#/stage' }, '＋ Nouveau stage'),
        enCours.length > 1 ? h('div', { class: 'message message-info' },
          h('p', {}, `${nombre(enCours.length)} stages sont en cours en même temps : les nouvelles interventions vont dans celui qui a commencé le plus tard.`)) : null,
        stages.length
          ? h('section', { class: 'carte' }, h('ul', { class: 'liste-simple' }, stages.map((st) => carteStage(st, parStage.get(st.id) || 0, jour))))
          : h('div', { class: 'carte vide' }, h('p', {}, 'Aucun stage pour l’instant.'),
            h('p', {}, 'Ajoute ton stage actuel : tes interventions y seront rattachées automatiquement.')),
        horsStage ? h('section', { class: 'carte' },
          h('div', { class: 'ligne-lien-entete' },
            h('span', { class: 'ligne-lien-titre' }, HORS_STAGE),
            h('span', { class: 'inventaire-total' }, nombre(horsStage))),
          h('p', { class: 'discret' }, 'Interventions dont la date ne tombe dans aucun stage.'),
          h('a', { class: 'bouton-lien', href: lienJournalStage('hors') }, 'Voir dans le journal')) : null);
    }
    rendre();
    return { detruire: surChangement(rendre) };
  },
};

/** Saisie d'un stage (#/stage, #/stage/<id>). */
export const ecranStage = {
  afficher(conteneur, { params }) {
    const id = params[0] || null;
    const enModification = Boolean(id);
    let brouillon;
    if (enModification) {
      brouillon = brouillonDepuisStage(id, etat);
      if (!brouillon) {
        titre('Stage introuvable');
        remplacer(conteneur, h('div', { class: 'carte' },
          h('h1', {}, 'Stage introuvable'),
          h('p', {}, 'Il a peut-être été supprimé.'),
          h('a', { class: 'bouton', href: '#/stages' }, 'Retour aux stages')));
        return {};
      }
    } else {
      brouillon = {
        id: null, etablissement: null, service: null, specialite: null, encadreur: null,
        debut: aujourdhui(), fin: null, objectifs: null, bilan: null,
      };
    }

    titre(enModification ? 'Modifier le stage' : 'Nouveau stage');
    document.body.classList.add('mode-saisie');
    let modifie = false;
    const changement = () => { modifie = true; };
    const zoneMessages = h('div', { tabindex: '-1' });

    const menus = [
      ['etablissement', 'etablissements', 'Établissement'],
      ['service', 'services', 'Service'],
      ['specialite', 'specialites', 'Spécialité'],
      ['encadreur', 'encadreurs', 'Encadreur'],
    ].map(([champ, liste, etiquette]) => menuListe({
      etiquette,
      valeurs: () => valeursListe(liste),
      valeur: brouillon[champ],
      surChoix: (v) => { brouillon[champ] = v; changement(); },
      surAjout: () => ajouterDansListe(liste),
      facultatif: champ === 'specialite' || champ === 'encadreur',
      libelle: champ === 'etablissement' ? nomEtablissement : undefined,
    }));

    function champDate(champ, etiquette, { obligatoire = false, aide } = {}) {
      const idDate = idUnique('date');
      const input = h('input', {
        type: 'date', id: idDate, value: brouillon[champ] || '', max: '2999-12-31', required: obligatoire,
        oninput: () => { brouillon[champ] = input.value || null; changement(); },
      });
      return h('div', { class: 'champ' },
        h('label', { for: idDate }, etiquette, obligatoire ? null : h('span', { class: 'facultatif' }, ' (facultatif)')),
        input,
        aide ? h('p', { class: 'aide' }, aide) : null);
    }

    function texteLibre(champ, etiquette) {
      const idTexte = idUnique('texte');
      const zone = h('textarea', { id: idTexte, rows: 3, oninput: () => { brouillon[champ] = zone.value; changement(); } });
      zone.value = brouillon[champ] || '';
      return h('div', { class: 'champ' },
        h('label', { for: idTexte }, etiquette, h('span', { class: 'facultatif' }, ' (facultatif)')),
        zone,
        h('p', { class: 'rappel' }, RAPPEL_CONFIDENTIALITE));
    }

    const boutonEnregistrer = h('button', { type: 'button', class: 'bouton bouton-principal', onclick: enregistrer }, 'Enregistrer');

    async function enregistrer() {
      const b = normaliserStage(brouillon);
      const { erreurs, avertissements } = verifierStage(b, etat);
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
        const res = preparerStage(b, etat);
        await ecrire({ stages: res.stages, meta: enModification ? [] : [metaCompteurs(res.compteurs)] });
        modifie = false;
        toast(enModification ? 'Stage enregistré.' : `Stage enregistré (${formaterNumero('STG', res.stage.numero)}).`);
        location.hash = '#/stages';
      } catch (e) {
        console.error(e);
        remplacer(zoneMessages, message('erreur', "L'enregistrement a échoué.", [String(e.message || e), "Rien n'a été modifié. Réessaie."]));
        zoneMessages.focus();
      } finally {
        boutonEnregistrer.disabled = false;
      }
    }

    async function supprimer() {
      const ok = await confirmer('Supprimer ce stage ?', [
        `Le stage ${formaterNumero('STG', brouillon.numero)} (${datesStage(brouillon)}) sera supprimé.`,
        'Les interventions de ces dates ne seront pas effacées : elles passeront dans un autre stage ou « Hors stage ». Le numéro ne sera jamais réutilisé.',
      ], { ok: 'Supprimer', danger: true });
      if (!ok) return;
      await ecrire({ stages: preparerSuppressionSimple('stages', brouillon.id, etat) });
      modifie = false;
      toast('Stage supprimé.');
      location.hash = '#/stages';
    }

    async function annuler() {
      if (modifie && !(await confirmer(
        enModification ? 'Abandonner les modifications ?' : 'Abandonner ce stage ?',
        'Ce que tu as saisi ne sera pas enregistré.',
        { ok: 'Abandonner', annuler: 'Continuer la saisie', danger: true },
      ))) return;
      modifie = false;
      location.hash = '#/stages';
    }

    const dates = brouillon.debut && brouillon.fin && estDateIso(brouillon.debut) && estDateIso(brouillon.fin) && brouillon.fin < brouillon.debut
      ? message('alerte', 'Dates à vérifier', [`La date de fin (${versFr(brouillon.fin)}) est avant la date de début (${versFr(brouillon.debut)}).`])
      : null;

    remplacer(conteneur,
      h('h1', {}, enModification ? 'Modifier le stage' : 'Nouveau stage',
        brouillon.numero ? h('span', { class: 'facultatif' }, ` · ${formaterNumero('STG', brouillon.numero)}`) : null),
      zoneMessages,
      dates,
      h('section', { class: 'carte', 'aria-label': 'Le stage' },
        h('p', { class: 'aide' }, 'Choisis au moins l’établissement ou le service.'),
        menus.map((m) => m.element),
        h('div', { class: 'ligne-champs' },
          champDate('debut', 'Début', { obligatoire: true }),
          champDate('fin', 'Fin')),
        h('p', { class: 'aide' }, 'Laisse la fin vide tant que le stage est en cours.')),
      h('section', { class: 'carte', 'aria-label': 'Objectifs et bilan' },
        texteLibre('objectifs', 'Objectifs du stage'),
        texteLibre('bilan', 'Bilan personnel')),
      enModification ? h('div', { class: 'boutons' },
        h('button', { type: 'button', class: 'bouton bouton-danger', onclick: supprimer }, 'Supprimer ce stage')) : null,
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
