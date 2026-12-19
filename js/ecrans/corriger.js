// Points à corriger : interventions à compléter, doublons possibles, dates futures,
// gestes incomplets ou sans intervention (venus d'un import du classeur).

import { etat, ecrire, surChangement } from '../donnees/depot.js';
import { formaterNumero } from '../donnees/modele.js';
import { pointsACorriger, actif } from '../calculs/calculs.js';
import { aujourdhui } from '../calculs/dates.js';
import { horodatage } from '../outils/uuid.js';
import { h, remplacer, pluriel } from '../ui/dom.js';
import { confirmer, formulaire, toast } from '../ui/composants.js';
import { vueActuelle, operationsDepuisLignes, carteOperation, etiquetteIntervention, titre } from './commun.js';

async function rattacher(geste) {
  const vue = vueActuelle();
  const choix = vue.lignes.filter((l) => l.nom).map((l) => etiquetteIntervention(l));
  if (!choix.length) {
    toast('Aucune intervention à laquelle rattacher ce geste.');
    return;
  }
  const r = await formulaire('Rattacher le geste', [{
    nom: 'intervention', etiquette: 'Intervention', type: 'select', options: choix, obligatoire: true,
    aide: 'Les plus récentes en premier.',
  }], { ok: 'Rattacher', intro: `${geste.geste || 'Geste sans nom'} (${formaterNumero('GES', geste.numero)})` });
  if (!r) return;
  const ligne = vue.lignes.find((l) => etiquetteIntervention(l) === r.intervention);
  if (!ligne) return;
  const freres = [...etat.gestes.values()].filter((g) => actif(g) && g.interventionId === ligne.id);
  const ordre = freres.length ? Math.max(...freres.map((g) => g.ordre ?? 0)) + 1 : 0;
  const maintenant = horodatage();
  await ecrire({ gestes: [{ ...geste, interventionId: ligne.id, lienTexte: null, ordre, modifieLe: maintenant }] });
  toast('Geste rattaché.');
}

async function supprimerGeste(geste) {
  const ok = await confirmer('Supprimer ce geste ?', [
    `${geste.geste || 'Geste sans nom'} (${formaterNumero('GES', geste.numero)}).`,
    'Son numéro ne sera jamais réutilisé.',
  ], { ok: 'Supprimer', danger: true });
  if (!ok) return;
  const maintenant = horodatage();
  await ecrire({ gestes: [{ ...geste, supprimeLe: maintenant, modifieLe: maintenant }] });
  toast('Geste supprimé.');
}

export function afficher(conteneur) {
  titre('Points à corriger');
  function rendre() {
    const vue = vueActuelle();
    const p = pointsACorriger(vue, aujourdhui());
    const idsOps = new Set(p.interventions.map((x) => x.ligne.operation.id));
    const ops = operationsDepuisLignes(vue.lignes.filter((l) => idsOps.has(l.operation.id)));
    remplacer(conteneur,
      h('h1', {}, 'Points à corriger'),
      p.total === 0 ? h('div', { class: 'carte vide' }, h('p', {}, 'Tout est en ordre : rien à corriger.'), h('a', { class: 'bouton', href: '#/' }, 'Retour à l’accueil')) : null,
      ops.length ? [
        h('div', { class: 'titre-section' }, h('h2', {}, `Interventions (${p.interventions.length})`)),
        h('p', { class: 'discret' }, 'Touche une opération pour la corriger. Un doublon possible peut être normal (deux interventions identiques le même jour) : dans ce cas, laisse-le.'),
        h('section', { class: 'carte' }, h('ul', { class: 'liste-simple' }, ops.map((o) => h('li', {}, carteOperation(o, p.statuts))))),
      ] : null,
      p.gestes.length ? [
        h('div', { class: 'titre-section' }, h('h2', {}, `Gestes (${p.gestes.length})`)),
        h('section', { class: 'carte' }, h('ul', { class: 'liste-simple' }, p.gestes.map(({ geste, ligne, statut }) => h('li', { class: 'operation' },
          h('div', { class: 'operation-entete' }, h('span', {}, formaterNumero('GES', geste.numero)), h('span', { class: 'badge badge-alerte' }, statut)),
          h('div', { class: 'operation-titre' }, geste.geste || 'Geste à compléter'),
          geste.niveau ? h('div', { class: 'discret' }, geste.niveau) : null,
          ligne ? h('div', { class: 'discret' }, `Intervention : ${etiquetteIntervention(ligne)}`) : null,
          !ligne && geste.lienTexte ? h('div', { class: 'discret' }, `Dans le classeur : ${geste.lienTexte}`) : null,
          h('div', { class: 'boutons' },
            ligne
              ? h('a', { class: 'bouton', href: `#/operation/${ligne.operation.id}` }, 'Corriger')
              : h('button', { type: 'button', class: 'bouton', onclick: () => rattacher(geste) }, 'Rattacher à une intervention'),
            h('button', { type: 'button', class: 'bouton bouton-danger', onclick: () => supprimerGeste(geste) }, 'Supprimer'))))))
      ] : null,
      p.total ? h('p', { class: 'discret' }, `${pluriel(p.total, 'point')} à corriger au total.`) : null);
  }
  rendre();
  return { detruire: surChangement(rendre) };
}
