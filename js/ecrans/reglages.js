// Réglages : ma formation (date de début, nom de l'interne), listes, sauvegarde, classeur, appareil.

import { etat, ecrire, metaReglages, lireMeta, surChangement } from '../donnees/depot.js';
import { DATE_DEBUT_DEFAUT } from '../donnees/modele.js';
import { estDateIso, versFr, aujourdhui } from '../calculs/dates.js';
import { nettoyer } from '../calculs/texte.js';
import { h, remplacer, idUnique, nombre } from '../ui/dom.js';
import { toast, message } from '../ui/composants.js';
import { titre } from './commun.js';
import { VERSION } from '../version.js';
import { installation, installer } from '../installation.js';

function lien(href, intitule, description) {
  return h('li', {}, h('a', { class: 'operation', href },
    h('span', { class: 'operation-titre' }, intitule),
    h('div', { class: 'discret' }, description)));
}

function carteFormation() {
  const idDate = idUnique('debut');
  const idNom = idUnique('nom');
  const zoneMessage = h('div');
  const date = h('input', { type: 'date', id: idDate, value: etat.reglages.dateDebut || DATE_DEBUT_DEFAUT, required: true });
  const nom = h('input', { type: 'text', id: idNom, value: etat.reglages.nomInterne || '', autocomplete: 'off', maxLength: 120 });
  async function enregistrer() {
    if (!estDateIso(date.value)) {
      remplacer(zoneMessage, message('erreur', null, ['Choisis une date de début valide.']));
      return;
    }
    await ecrire({ meta: [metaReglages({ ...etat.reglages, dateDebut: date.value, nomInterne: nettoyer(nom.value) })] });
    remplacer(zoneMessage);
    toast('Réglages enregistrés.');
  }
  return h('section', { class: 'carte', 'aria-labelledby': 'titre-formation' },
    h('h2', { id: 'titre-formation' }, 'Ma formation'),
    zoneMessage,
    h('div', { class: 'champ' },
      h('label', { for: idDate }, 'Date de début de formation'),
      date,
      h('p', { class: 'aide' }, 'Sert à calculer l’année de formation (A1, A2…).')),
    h('div', { class: 'champ' },
      h('label', { for: idNom }, 'Nom de l’interne', h('span', { class: 'facultatif' }, ' (facultatif)')),
      nom,
      h('p', { class: 'aide' }, 'Seulement pour l’en-tête du rapport PDF. Il reste sur cet appareil.')),
    h('button', { type: 'button', class: 'bouton bouton-principal', onclick: enregistrer }, 'Enregistrer'));
}

function carteAppareil() {
  const espace = h('span', {}, '…');
  if (navigator.storage && navigator.storage.estimate) {
    navigator.storage.estimate().then((e) => {
      espace.textContent = e && e.usage !== undefined ? `${nombre(e.usage / 1024 / 1024, 1)} Mo utilisés` : 'inconnu';
    }).catch(() => { espace.textContent = 'inconnu'; });
  } else espace.textContent = 'inconnu';
  const protege = etat.stockageProtege;
  const sauvegarde = lireMeta('sauvegarde');
  return h('section', { class: 'carte', 'aria-labelledby': 'titre-appareil' },
    h('h2', { id: 'titre-appareil' }, 'Cet appareil'),
    h('ul', { class: 'points' },
      h('li', {}, h('span', {}, 'Stockage protégé'), h('strong', {}, protege === true ? 'Oui' : protege === false ? 'Non' : 'Inconnu')),
      h('li', {}, h('span', {}, 'Espace'), espace),
      h('li', {}, h('span', {}, 'Dernière sauvegarde'), h('span', {}, sauvegarde && sauvegarde.le ? versFr(aujourdhui(new Date(sauvegarde.le))) : 'jamais')),
      h('li', {}, h('span', {}, 'Version de l’app'), h('span', {}, VERSION)),
      h('li', {}, h('span', {}, 'Fonctionne sans connexion'), h('strong', {}, installation.horsConnexion ? 'Oui' : 'Pas encore'))),
    installation.horsConnexion ? null : h('p', { class: 'aide' }, 'L’app se prépare au premier passage avec internet : recharge la page une fois, puis elle s’ouvrira même sans connexion.'),
    blocInstallation(),
    protege === false ? h('p', { class: 'aide' }, 'Le navigateur peut effacer les données s’il manque de place. Installe l’app sur l’écran d’accueil et fais une sauvegarde chaque semaine.') : null,
    h('p', { class: 'aide' }, 'Tes données restent sur cet appareil : rien n’est envoyé sur internet. Seuls les fichiers que tu exportes en sortent.'));
}

/** Installer l'app sur l'écran d'accueil (icône, ouverture sans barre d'adresse). */
function blocInstallation() {
  if (installation.installee) return null;
  if (installation.invitation) {
    return h('button', { type: 'button', class: 'bouton bouton-principal bouton-plein', onclick: () => installer() },
      'Installer SURGILOG sur cet appareil');
  }
  return h('p', { class: 'aide' },
    'Pour l’installer sur l’écran d’accueil : dans Chrome, ouvre le menu ⋮ puis « Ajouter à l’écran d’accueil » (ou « Installer l’application »).');
}

export function afficher(conteneur) {
  titre('Réglages');
  let appareil = null;
  // Seule la carte « Cet appareil » est redessinée quand l'installation change (les champs restent).
  const majAppareil = () => {
    const nouvelle = carteAppareil();
    if (appareil) appareil.replaceWith(nouvelle);
    appareil = nouvelle;
  };
  function rendre() {
    appareil = carteAppareil();
    remplacer(conteneur,
      h('h1', {}, 'Réglages'),
      carteFormation(),
      h('section', { class: 'carte' }, h('ul', { class: 'liste-simple' },
        lien('#/reglages/listes', 'Listes', 'Établissements, services, encadreurs, interventions, gestes…'),
        lien('#/reglages/sauvegarde', 'Sauvegarde et restauration', 'Un fichier de sauvegarde complet, à faire chaque semaine.'),
        lien('#/reglages/classeur', 'Classeur SURGILOG', 'Importer ou exporter le classeur Google Sheets (.xlsx).'))),
      appareil);
  }
  rendre();
  globalThis.addEventListener('surgilog:installation', majAppareil);
  const arreter = surChangement(rendre);
  return {
    detruire() {
      arreter();
      globalThis.removeEventListener('surgilog:installation', majAppareil);
    },
  };
}
