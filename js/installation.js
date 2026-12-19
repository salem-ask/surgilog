// Installation de l'app sur l'appareil : copie hors connexion (service worker sw.js),
// bandeau « Nouvelle version disponible – Mettre à jour », bouton « Installer ».

import { h, remplacer } from './ui/dom.js';

const UNE_HEURE = 60 * 60 * 1000;
const DIX_MINUTES = 10 * 60 * 1000;

/** État partagé avec l'écran Réglages. */
export const installation = {
  /** Le service worker est en place : l'app s'ouvre sans connexion. */
  horsConnexion: false,
  /** Invitation du navigateur à installer l'app (Chrome sur Android, Edge…), ou null. */
  invitation: null,
  /** L'app est ouverte depuis l'icône de l'écran d'accueil. */
  installee: false,
};

function prevenir() {
  globalThis.dispatchEvent(new CustomEvent('surgilog:installation'));
}

function bandeau(texte, bouton, action) {
  const zone = document.getElementById('bandeau-maj');
  if (!zone) return;
  const b = h('button', { type: 'button', class: 'bouton' }, bouton);
  b.addEventListener('click', async () => {
    b.disabled = true;
    try { await action(); } finally { b.disabled = false; }
  });
  remplacer(zone, h('span', {}, texte), b);
  zone.hidden = false;
}

/** Ouvre l'invitation du navigateur à installer l'app. Renvoie true si la personne a accepté. */
export async function installer() {
  const invitation = installation.invitation;
  if (!invitation) return false;
  installation.invitation = null;
  invitation.prompt();
  const choix = await invitation.userChoice.catch(() => null);
  prevenir();
  return Boolean(choix && choix.outcome === 'accepted');
}

/**
 * Met en place le service worker et la surveillance des nouvelles versions.
 * avantMiseAJour() : appelé quand la personne appuie sur « Mettre à jour » ; renvoie false pour
 * annuler (par exemple une modification non enregistrée qu'elle veut garder).
 */
export async function preparerInstallation({ avantMiseAJour = async () => true } = {}) {
  installation.installee = Boolean(globalThis.matchMedia && matchMedia('(display-mode: standalone)').matches);
  globalThis.addEventListener('beforeinstallprompt', (e) => {
    // On garde l'invitation pour le bouton « Installer » des Réglages (le navigateur peut aussi l'afficher).
    installation.invitation = e;
    prevenir();
  });
  globalThis.addEventListener('appinstalled', () => {
    installation.invitation = null;
    installation.installee = true;
    prevenir();
  });

  if (!('serviceWorker' in navigator)) return;
  const sw = navigator.serviceWorker;
  // Une page déjà servie par le service worker : un changement de version vient d'une mise à jour.
  let dejaControlee = Boolean(sw.controller);
  let miseAJourDemandee = false;
  installation.horsConnexion = dejaControlee;

  sw.addEventListener('controllerchange', () => {
    installation.horsConnexion = true;
    if (miseAJourDemandee) { location.reload(); return; }
    if (!dejaControlee) { dejaControlee = true; prevenir(); return; } // première installation
    // La mise à jour a été faite dans une autre fenêtre de SURGILOG.
    bandeau('SURGILOG a été mis à jour.', 'Recharger', async () => {
      if (await avantMiseAJour()) location.reload();
    });
  });

  let enregistrement;
  try {
    enregistrement = await sw.register('sw.js', { updateViaCache: 'none' });
  } catch (e) {
    console.warn('Copie hors connexion impossible :', e);
    return;
  }
  // Navigateur qui refuse le service worker sans erreur (réglage de sécurité, mode de test).
  if (!enregistrement) return;

  const proposer = (nouvelle) => {
    if (!nouvelle || !sw.controller) return;
    bandeau('Nouvelle version disponible', 'Mettre à jour', async () => {
      if (!(await avantMiseAJour())) return;
      miseAJourDemandee = true;
      (enregistrement.waiting || nouvelle).postMessage({ type: 'ACTIVER' });
    });
  };
  if (enregistrement.waiting) proposer(enregistrement.waiting);
  enregistrement.addEventListener('updatefound', () => {
    const nouvelle = enregistrement.installing;
    if (!nouvelle) return;
    nouvelle.addEventListener('statechange', () => {
      if (nouvelle.state === 'installed') proposer(nouvelle);
    });
  });

  // Regarder s'il existe une nouvelle version : au retour sur l'app (au plus toutes les 10 minutes)
  // et toutes les heures si elle reste ouverte. Sans connexion, la vérification échoue sans bruit.
  let derniere = Date.now();
  const verifier = () => {
    derniere = Date.now();
    enregistrement.update().catch(() => {});
  };
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && Date.now() - derniere > DIX_MINUTES) verifier();
  });
  setInterval(verifier, UNE_HEURE);
}
