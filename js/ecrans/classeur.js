// Classeur SURGILOG : importer le classeur Google Sheets (.xlsx) et l'exporter.

import { jeuActuel, remplacerTout } from '../donnees/depot.js';
import { importerFichierClasseur } from '../xlsx/import.js';
import { exporterClasseur, nomFichierClasseur, CHEMIN_MODELE, TYPE_XLSX } from '../xlsx/export.js';
import { preparerFusion, preparerRemplacement } from '../donnees/fusion.js';
import { resumeJeu, carnetVide, AVERTISSEMENT_SAUVEGARDE } from '../donnees/sauvegarde.js';
import { formaterNumero } from '../donnees/modele.js';
import { versFr, aujourdhui } from '../calculs/dates.js';
import { h, remplacer, nombre, pluriel } from '../ui/dom.js';
import { toast, message } from '../ui/composants.js';
import { boutonFichier, telecharger } from '../ui/fichiers.js';
import { titre } from './commun.js';
import { comparaison, confirmerRemplacement } from './sauvegarde.js';

const TAILLE_MAX = 50 * 1024 * 1024;
const AVERTISSEMENTS_VISIBLES = 6;
const NUMEROS_VISIBLES = 20;

/** Liste d'avertissements : les premiers visibles, les autres dans un repli. */
function blocAvertissements(avertissements) {
  if (!avertissements.length) return null;
  const visibles = avertissements.slice(0, AVERTISSEMENTS_VISIBLES);
  const autres = avertissements.slice(AVERTISSEMENTS_VISIBLES);
  return message('alerte', `À vérifier (${nombre(avertissements.length)})`, visibles,
    h('p', {}, 'Ces lignes sont quand même importées. Tu pourras les corriger ensuite dans « Points à corriger ».'),
    autres.length ? h('details', { class: 'repli' },
      h('summary', {}, `Voir les ${nombre(autres.length)} autres`),
      h('ul', {}, autres.map((a) => h('li', {}, a)))) : null);
}

/** Phrase de résumé de la fusion pour une table. */
function phraseFusion(c, singulier) {
  const morceaux = [];
  if (c.ajoutes) morceaux.push(`${pluriel(c.ajoutes, singulier)} ${c.ajoutes > 1 ? 'ajoutées' : 'ajoutée'}`);
  if (c.remplaces) morceaux.push(`${nombre(c.remplaces)} ${c.remplaces > 1 ? 'remplacées' : 'remplacée'} par la version du classeur`);
  if (c.repris) morceaux.push(`${nombre(c.repris)} supprimée${c.repris > 1 ? 's' : ''} dans l’app qui ${c.repris > 1 ? 'reviennent' : 'revient'}`);
  if (c.identiques) morceaux.push(`${nombre(c.identiques)} identique${c.identiques > 1 ? 's' : ''}`);
  return morceaux.length ? morceaux.join(', ') : 'aucun changement';
}

/** Octets du modèle vide, servi avec l'app (et gardé hors connexion par le service worker). */
async function chargerModele() {
  const reponse = await fetch(CHEMIN_MODELE, { cache: 'no-cache' });
  if (!reponse.ok) throw new Error(`Modèle introuvable (${reponse.status}).`);
  return new Uint8Array(await reponse.arrayBuffer());
}

function carteExporter() {
  const zone = h('div', { class: 'zone-resultat', 'aria-live': 'polite' });
  const r = resumeJeu(jeuActuel());
  const autres = [
    [r.tables.fiches, 'fiche'], [r.tables.notes, 'note'], [r.tables.evaluations, 'évaluation'], [r.tables.stages, 'stage'],
  ].filter(([n]) => n).map(([n, mot]) => pluriel(n, mot));

  const bouton = h('button', { type: 'button', class: 'bouton bouton-principal bouton-plein' }, 'Télécharger le classeur (.xlsx)');
  bouton.addEventListener('click', async () => {
    bouton.disabled = true;
    remplacer(zone, h('p', { class: 'discret' }, 'Préparation du classeur…'));
    try {
      const resultat = await exporterClasseur(await chargerModele(), jeuActuel());
      if (resultat.erreurs.length) {
        remplacer(zone, message('erreur', 'Impossible de créer le classeur', resultat.erreurs));
        return;
      }
      telecharger(nomFichierClasseur(aujourdhui()), resultat.octets, TYPE_XLSX);
      remplacer(zone, message('succes', 'Classeur téléchargé', [
        `${nomFichierClasseur(aujourdhui())} : ${pluriel(resultat.resume.interventions, 'intervention')}, ${pluriel(resultat.resume.gestes, 'geste')}.`,
      ]));
    } catch (e) {
      console.error(e);
      remplacer(zone, message('erreur', 'Le classeur n’a pas pu être créé', ['Réessaie. Si le problème continue, fais une sauvegarde JSON en attendant.']));
    } finally {
      bouton.disabled = false;
    }
  });

  return h('section', { class: 'carte', 'aria-labelledby': 'titre-exporter' },
    h('h2', { id: 'titre-exporter' }, 'Exporter vers le classeur'),
    h('p', {}, `Crée le classeur SURGILOG complet (tableau de bord, inventaire, bilans) avec ton carnet : ${pluriel(r.tables.interventions, 'intervention')}, ${pluriel(r.tables.gestes, 'geste')}${autres.length ? `, ${autres.join(', ')}` : ''}.`),
    h('ol', { class: 'etapes' },
      h('li', {}, 'Ici : télécharge le fichier .xlsx.'),
      h('li', {}, 'Dans Google Drive : Nouveau → Importer un fichier, puis ouvre-le avec Google Sheets.')),
    message('alerte', 'Données médicales', [AVERTISSEMENT_SAUVEGARDE]),
    bouton,
    zone);
}

function carteImporter() {
  const zone = h('div', { 'aria-live': 'polite' });

  async function lire(fichier) {
    remplacer(zone, h('p', { class: 'discret' }, 'Lecture du classeur…'));
    if (fichier.size > TAILLE_MAX) {
      remplacer(zone, message('erreur', 'Impossible d’importer ce fichier', ['Le fichier est trop gros pour être le classeur SURGILOG.', 'Rien n’a été modifié.']));
      return;
    }
    let r;
    try {
      const octets = new Uint8Array(await fichier.arrayBuffer());
      r = await importerFichierClasseur(octets);
    } catch (e) {
      console.error(e);
      r = { erreurs: ['Le fichier n’a pas pu être lu. Vérifie que c’est bien le classeur téléchargé en .xlsx.'] };
    }
    if (r.erreurs.length) {
      remplacer(zone, message('erreur', 'Impossible d’importer ce classeur', [...r.erreurs, 'Rien n’a été modifié.']));
      return;
    }
    apercu(fichier.name, r);
  }

  function apercu(nomFichier, r) {
    const actuel = jeuActuel();
    const rc = resumeJeu(r.jeu);
    const ra = resumeJeu(actuel);
    const vide = carnetVide(actuel);
    const fusion = preparerFusion(actuel, r.jeu, { dateDebut: r.dateDebutLue, champsAbsents: r.champsAbsents });
    const fi = fusion.resume.interventions;
    const numeros = fi.numerosRemplaces.map((n) => formaterNumero('INT', n));

    const choix = vide
      ? h('div', { class: 'boutons' },
        h('button', { type: 'button', class: 'bouton', onclick: () => remplacer(zone) }, 'Annuler'),
        h('button', { type: 'button', class: 'bouton bouton-principal', onclick: () => remplacerCarnet(r) }, 'Importer'))
      : h('div', {},
        h('section', { class: 'choix-import' },
          h('h4', {}, 'Fusionner (conseillé)'),
          h('p', {}, `Garde le carnet de l’app et y ajoute le classeur. Interventions : ${phraseFusion(fi, 'intervention')}. Gestes : ${phraseFusion(fusion.resume.gestes, 'geste')}. Rien n’est supprimé.`),
          numeros.length ? h('p', { class: 'discret' }, `Remplacées : ${numeros.slice(0, NUMEROS_VISIBLES).join(', ')}${numeros.length > NUMEROS_VISIBLES ? `… (${nombre(numeros.length)} en tout)` : ''}.`) : null,
          fusion.resume.dateDebut ? h('p', { class: 'discret' }, `Date de début de formation : ${versFr(fusion.resume.dateDebut.avant)} → ${versFr(fusion.resume.dateDebut.apres)}.`) : null,
          fusion.resume.avertissements.length ? message('alerte', null, fusion.resume.avertissements) : null,
          h('button', { type: 'button', class: 'bouton bouton-principal bouton-plein', onclick: () => fusionner(r) }, 'Fusionner')),
        h('section', { class: 'choix-import' },
          h('h4', {}, 'Remplacer tout'),
          h('p', {}, `Le carnet devient exactement le classeur. Les ${pluriel(ra.tables.interventions, 'intervention')} de l’app aujourd’hui sont effacées et remplacées par les ${nombre(rc.tables.interventions)} du classeur.`),
          h('button', { type: 'button', class: 'bouton bouton-danger bouton-plein', onclick: () => remplacerCarnet(r) }, 'Remplacer tout')),
        h('button', { type: 'button', class: 'bouton bouton-lien', onclick: () => remplacer(zone) }, 'Annuler'));

    remplacer(zone,
      h('h3', {}, 'Contenu du classeur'),
      h('p', {}, h('strong', {}, nomFichier)),
      rc.debut ? h('p', { class: 'discret' }, `Interventions du ${versFr(rc.debut)} au ${versFr(rc.fin)}.`) : null,
      comparaison(rc, ra, 'Classeur'),
      (rc.tables.fiches || rc.tables.notes || rc.tables.evaluations || rc.tables.stages)
        ? h('p', { class: 'aide' }, 'Les fiches, notes, compétences et stages sont gardés et seront réexportés dans le classeur ; leurs écrans arrivent dans une prochaine version.')
        : null,
      blocAvertissements(r.avertissements),
      choix);
  }

  async function ecrireEtPartir(jeu, texteSucces) {
    try {
      await remplacerTout(jeu);
    } catch (e) {
      console.error(e);
      remplacer(zone, message('erreur', 'L’import a échoué', ['Tes données n’ont pas changé.', String(e && e.message ? e.message : e)]));
      return;
    }
    toast(texteSucces, 6000);
    location.hash = '#/';
  }

  async function remplacerCarnet(r) {
    const ok = await confirmerRemplacement({
      titre: 'Remplacer tout le carnet ?',
      texte: 'Tout ce qui est dans l’application sera remplacé par le contenu du classeur.',
      ok: 'Importer',
      surEchecCopie: () => remplacer(zone, message('erreur', 'Tes données actuelles n’ont pas pu être téléchargées', ['L’import n’a pas été fait. Rien n’a été modifié.'])),
    });
    if (!ok) return;
    const jeu = preparerRemplacement(jeuActuel(), r.jeu);
    await ecrireEtPartir(jeu, `Classeur importé : ${pluriel(r.resume.interventions, 'intervention')}.`);
  }

  async function fusionner(r) {
    const ok = await confirmerRemplacement({
      titre: 'Fusionner le classeur ?',
      texte: 'Les numéros déjà présents dans l’app prendront la version du classeur. Rien ne sera supprimé.',
      ok: 'Fusionner',
      surEchecCopie: () => remplacer(zone, message('erreur', 'Tes données actuelles n’ont pas pu être téléchargées', ['La fusion n’a pas été faite. Rien n’a été modifié.'])),
    });
    if (!ok) return;
    // Recalculée au dernier moment, au cas où le carnet aurait changé entre-temps (autre onglet).
    const fusion = preparerFusion(jeuActuel(), r.jeu, { dateDebut: r.dateDebutLue, champsAbsents: r.champsAbsents });
    await ecrireEtPartir(fusion.jeu, 'Classeur fusionné avec ton carnet.');
  }

  return h('section', { class: 'carte', 'aria-labelledby': 'titre-importer' },
    h('h2', { id: 'titre-importer' }, 'Importer le classeur'),
    h('p', {}, 'Récupère les données de ton classeur Google Sheets « SURGILOG ».'),
    h('ol', { class: 'etapes' },
      h('li', {}, 'Dans Google Sheets : Fichier → Télécharger → Microsoft Excel (.xlsx).'),
      h('li', {}, 'Ici : choisis ce fichier. L’app te montre ce qu’il contient avant de modifier quoi que ce soit.')),
    boutonFichier({
      libelle: 'Choisir le fichier .xlsx',
      accept: '.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      surChoix: lire,
    }),
    zone);
}

export function afficher(conteneur) {
  titre('Classeur');
  remplacer(conteneur,
    h('p', {}, h('a', { href: '#/reglages' }, '‹ Réglages')),
    h('h1', {}, 'Classeur SURGILOG'),
    carteExporter(),
    carteImporter());
  return {};
}
