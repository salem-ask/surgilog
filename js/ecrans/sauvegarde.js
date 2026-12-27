// Sauvegarde et restauration : un fichier JSON complet du carnet, à faire chaque semaine.

import { jeuActuel, remplacerTout, ecrireMeta, lireMeta, surChangement } from '../donnees/depot.js';
import {
  creerSauvegarde, texteSauvegarde, lireSauvegarde, nomFichierSauvegarde, resumeJeu, carnetVide,
  AVERTISSEMENT_SAUVEGARDE, TAILLE_MAX_SAUVEGARDE, NOM_TABLE,
} from '../donnees/sauvegarde.js';
import { TABLES, garderAbsents } from '../donnees/enregistrements.js';
import { VERSION_BASE } from '../donnees/migrations.js';
import { aujourdhui, versFr, ecartJours } from '../calculs/dates.js';
import { horodatage } from '../outils/uuid.js';
import { h, remplacer, nombre, pluriel } from '../ui/dom.js';
import { toast, message, dialogue, confirmer } from '../ui/composants.js';
import { telecharger, boutonFichier } from '../ui/fichiers.js';
import { titre } from './commun.js';
import { VERSION } from '../version.js';

/** « 12/12/2026 à 14:30 », à l'heure de l'appareil. */
export function dateHeure(horo) {
  const d = new Date(horo);
  if (Number.isNaN(d.getTime())) return null;
  const deux = (n) => String(n).padStart(2, '0');
  return `${deux(d.getDate())}/${deux(d.getMonth() + 1)}/${d.getFullYear()} à ${deux(d.getHours())}:${deux(d.getMinutes())}`;
}

/** Jour local (aaaa-mm-jj) d'un horodatage. */
function jourLocal(horo) {
  return aujourdhui(new Date(horo));
}

/** Télécharge la sauvegarde du carnet actuel et note la date. */
export async function telechargerSauvegarde() {
  const maintenant = horodatage();
  const s = creerSauvegarde(jeuActuel(), { versionApp: VERSION, versionBase: VERSION_BASE, maintenant });
  telecharger(nomFichierSauvegarde(aujourdhui()), texteSauvegarde(s), 'application/json');
  await ecrireMeta('sauvegarde', { le: maintenant });
}

/**
 * Avant de remplacer le carnet : si l'app contient déjà des saisies, propose de télécharger
 * d'abord une copie de sécurité. Renvoie true si l'on peut continuer.
 */
export async function confirmerRemplacement({ titre, texte, ok = 'Continuer', surEchecCopie }) {
  if (carnetVide(jeuActuel())) {
    return confirmer(titre, texte, { ok, danger: true });
  }
  const choix = await dialogue({
    titre,
    contenu: [
      h('p', {}, texte),
      h('p', {}, 'Conseil : télécharge d’abord tes données actuelles. Tu pourras ainsi revenir en arrière.'),
    ],
    boutons: [
      { libelle: 'Annuler', valeur: null },
      { libelle: 'Continuer sans télécharger', valeur: 'sans', classe: 'bouton-danger' },
      { libelle: 'Télécharger puis continuer', valeur: 'avec', classe: 'bouton-principal' },
    ],
  });
  if (!choix) return false;
  if (choix === 'avec') {
    try {
      await telechargerSauvegarde();
    } catch (e) {
      console.error(e);
      if (surEchecCopie) surEchecCopie();
      return false;
    }
  }
  return true;
}

function contenuEnLigne(resume) {
  const t = resume.tables;
  return [
    pluriel(t.operations, 'opération'),
    pluriel(t.interventions, 'intervention'),
    pluriel(t.gestes, 'geste'),
  ].join(', ');
}

function carteSauvegarder() {
  const derniere = lireMeta('sauvegarde');
  const resume = resumeJeu(jeuActuel());
  let quand = 'jamais';
  if (derniere && derniere.le) {
    const jours = ecartJours(jourLocal(derniere.le), aujourdhui());
    quand = `le ${versFr(jourLocal(derniere.le))}` + (jours > 0 ? ` (il y a ${pluriel(jours, 'jour')})` : ' (aujourd’hui)');
  }
  async function cliquer() {
    try {
      await telechargerSauvegarde();
      toast('Sauvegarde téléchargée. Range le fichier dans un endroit privé.', 6000);
    } catch (e) {
      console.error(e);
      toast('La sauvegarde n’a pas pu être créée. Réessaie.');
    }
  }
  return h('section', { class: 'carte', 'aria-labelledby': 'titre-sauver' },
    h('h2', { id: 'titre-sauver' }, 'Sauvegarder'),
    h('p', {}, 'Le fichier contient tout ton carnet : opérations, interventions, gestes, listes et réglages, y compris ce que tu as supprimé. Il permet de tout retrouver sur un autre téléphone ou après une réinitialisation.'),
    h('ul', { class: 'points' },
      h('li', {}, h('span', {}, 'Dernière sauvegarde'), h('strong', {}, quand))),
    h('p', { class: 'discret' }, `Contenu actuel : ${contenuEnLigne(resume)}.`),
    message('alerte', 'Données médicales', [
      AVERTISSEMENT_SAUVEGARDE,
      'Range-le dans un endroit privé : ton Google Drive personnel, ton ordinateur ou une clé USB.',
    ]),
    h('button', { type: 'button', class: 'bouton bouton-principal bouton-plein', onclick: cliquer }, 'Télécharger la sauvegarde'),
    h('p', { class: 'aide' }, `Le fichier s’appelle ${nomFichierSauvegarde(aujourdhui())}. Sur Android, il arrive dans « Téléchargements ». Fais-en une chaque semaine.`));
}

/** Tableau « dans la sauvegarde » / « actuellement ». */
export function comparaison(resumeFichier, resumeActuel, titreFichier = 'Sauvegarde') {
  const lignes = TABLES.filter((t) => ['operations', 'interventions', 'gestes', 'listes'].includes(t)
    || resumeFichier.tables[t] || resumeActuel.tables[t]);
  const majuscule = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  return h('table', { class: 'comparaison' },
    h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, ''), h('th', { scope: 'col' }, titreFichier), h('th', { scope: 'col' }, 'Actuellement'))),
    h('tbody', {},
      lignes.map((t) => h('tr', {},
        h('th', { scope: 'row' }, majuscule(NOM_TABLE[t])),
        h('td', {}, nombre(resumeFichier.tables[t])),
        h('td', {}, nombre(resumeActuel.tables[t])))),
      h('tr', {},
        h('th', { scope: 'row' }, 'Éléments supprimés (gardés)'),
        h('td', {}, nombre(resumeFichier.supprimes)),
        h('td', {}, nombre(resumeActuel.supprimes)))));
}

function carteRestaurer() {
  const zone = h('div', { 'aria-live': 'polite' });

  async function lire(fichier) {
    remplacer(zone, h('p', { class: 'discret' }, 'Lecture du fichier…'));
    if (fichier.size > TAILLE_MAX_SAUVEGARDE) {
      remplacer(zone, message('erreur', 'Impossible de restaurer ce fichier', ['Le fichier est trop gros pour être une sauvegarde SURGILOG.', 'Rien n’a été modifié.']));
      return;
    }
    let texte;
    try {
      texte = await fichier.text();
    } catch {
      remplacer(zone, message('erreur', 'Impossible de lire ce fichier', ['Rien n’a été modifié.']));
      return;
    }
    const lu = lireSauvegarde(texte, { versionBase: VERSION_BASE });
    if (lu.erreurs.length) {
      remplacer(zone, message('erreur', 'Impossible de restaurer ce fichier', [...lu.erreurs, 'Rien n’a été modifié.']));
      return;
    }
    apercu(fichier.name, lu);
  }

  function apercu(nomFichier, lu) {
    const rf = resumeJeu(lu.jeu);
    const ra = resumeJeu(jeuActuel());
    const faite = lu.infos.creeLe ? dateHeure(lu.infos.creeLe) : null;
    const alertes = [...lu.avertissements];
    if (ra.tables.interventions > rf.tables.interventions) {
      alertes.unshift(`La sauvegarde contient moins d’interventions que l’application (${nombre(rf.tables.interventions)} contre ${nombre(ra.tables.interventions)}) : celles ajoutées depuis seront perdues.`);
    }
    if (lu.absents.tables.includes('finances')) {
      alertes.push(`Cette sauvegarde date d’avant les finances (version 1.5) : tes finances actuelles${ra.tables.finances ? ` (${pluriel(ra.tables.finances, 'ligne')})` : ''} et leurs catégories sont gardées.`);
    }
    remplacer(zone,
      h('h3', {}, 'Contenu de la sauvegarde'),
      h('p', {}, h('strong', {}, nomFichier)),
      faite ? h('p', { class: 'discret' }, `Faite le ${faite}${lu.infos.versionApp ? ` (SURGILOG ${lu.infos.versionApp})` : ''}.`) : null,
      rf.debut ? h('p', { class: 'discret' }, `Interventions du ${versFr(rf.debut)} au ${versFr(rf.fin)}.`) : null,
      comparaison(rf, ra),
      alertes.length ? message('alerte', 'À savoir', alertes) : null,
      h('div', { class: 'boutons' },
        h('button', { type: 'button', class: 'bouton', onclick: () => remplacer(zone) }, 'Annuler'),
        h('button', { type: 'button', class: 'bouton bouton-danger bouton-principal', onclick: () => restaurer(lu, faite) }, 'Restaurer cette sauvegarde')));
  }

  async function restaurer(lu, faite) {
    const quand = faite ? ` du ${faite}` : '';
    const ok = await confirmerRemplacement({
      titre: 'Remplacer tout le carnet ?',
      texte: `Tout ce qui est dans l’application sera remplacé par la sauvegarde${quand}.`,
      ok: 'Restaurer',
      surEchecCopie: () => remplacer(zone, message('erreur', 'Tes données actuelles n’ont pas pu être téléchargées', ['La restauration n’a pas été faite. Rien n’a été modifié.'])),
    });
    if (!ok) return;
    try {
      // Sauvegarde plus ancienne : ce qu'elle ne contient pas (finances…) reste comme dans l'app.
      await remplacerTout(garderAbsents(jeuActuel(), lu.jeu, lu.absents));
      // Le carnet restauré est sauvegardé à la date du fichier.
      const derniere = lireMeta('sauvegarde');
      if (lu.infos.creeLe && !(derniere && derniere.le && derniere.le > lu.infos.creeLe)) {
        await ecrireMeta('sauvegarde', { le: lu.infos.creeLe });
      }
    } catch (e) {
      console.error(e);
      remplacer(zone, message('erreur', 'La restauration a échoué', ['Tes données n’ont pas changé.', String(e && e.message ? e.message : e)]));
      return;
    }
    toast(`Sauvegarde restaurée : ${pluriel(resumeJeu(jeuActuel()).tables.interventions, 'intervention')}.`, 6000);
    location.hash = '#/';
  }

  return h('section', { class: 'carte', 'aria-labelledby': 'titre-restaurer' },
    h('h2', { id: 'titre-restaurer' }, 'Restaurer'),
    h('p', {}, 'Remplace tout le contenu de l’application par celui d’un fichier de sauvegarde. Avant de remplacer quoi que ce soit, l’app te montre ce que contient le fichier.'),
    boutonFichier({ libelle: 'Choisir un fichier de sauvegarde', accept: '.json,application/json', surChoix: lire }),
    zone);
}

export function afficher(conteneur) {
  titre('Sauvegarde');
  const haut = h('div');
  function rendreHaut() {
    remplacer(haut, carteSauvegarder());
  }
  rendreHaut();
  remplacer(conteneur,
    h('p', {}, h('a', { href: '#/reglages' }, '‹ Réglages')),
    h('h1', {}, 'Sauvegarde et restauration'),
    haut,
    carteRestaurer());
  // Seule la partie « Sauvegarder » se met à jour : un aperçu en cours n'est pas effacé.
  return { detruire: surChangement(rendreHaut) };
}
