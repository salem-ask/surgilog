// Service worker de SURGILOG : garde une copie de l'application sur l'appareil pour qu'elle
// s'ouvre sans connexion, et prépare les mises à jour.
//
// À chaque mise en ligne :
//   - augmenter VERSION ici ET dans js/version.js (un test vérifie qu'elles sont identiques) ;
//   - tout nouveau fichier de l'application doit être ajouté à FICHIERS (un test le vérifie aussi).
//
// Fonctionnement :
//   - installation : tous les fichiers de cette version sont copiés dans un cache à son nom ;
//   - une nouvelle version attend : l'app affiche « Nouvelle version disponible – Mettre à jour » ;
//     elle ne prend la place de l'ancienne que lorsque la personne appuie (message ACTIVER) ;
//   - activation : les caches des anciennes versions sont effacés (les données, elles, sont dans
//     IndexedDB : elles ne sont jamais touchées ici) ;
//   - les fichiers de l'app sont servis depuis le cache ; rien n'est demandé à d'autres sites.

const VERSION = '1.7.0';
const PREFIXE = 'surgilog-';
const CACHE = PREFIXE + VERSION;

const FICHIERS = [
  './',
  'index.html',
  'manifest.webmanifest',
  'css/app.css',
  'icones/icone.svg',
  'icones/icone-192.png',
  'icones/icone-512.png',
  'icones/icone-masquable-512.png',
  'icones/icone-apple-180.png',
  'js/app.js',
  'js/installation.js',
  'js/version.js',
  'js/calculs/calculs.js',
  'js/calculs/competences.js',
  'js/calculs/dates.js',
  'js/calculs/rapport.js',
  'js/calculs/stages.js',
  'js/calculs/csv.js',
  'js/calculs/finances.js',
  'js/calculs/centres.js',
  'js/calculs/texte.js',
  'js/donnees/carnets.js',
  'js/donnees/finances.js',
  'js/donnees/db.js',
  'js/donnees/depot.js',
  'js/donnees/enregistrements.js',
  'js/donnees/fusion.js',
  'js/donnees/listes-defaut.js',
  'js/donnees/listes.js',
  'js/donnees/migrations.js',
  'js/donnees/modele.js',
  'js/donnees/operations.js',
  'js/donnees/sauvegarde.js',
  'js/ecrans/accueil.js',
  'js/ecrans/classeur.js',
  'js/ecrans/commun.js',
  'js/ecrans/corriger.js',
  'js/ecrans/competences.js',
  'js/ecrans/evaluation.js',
  'js/ecrans/inventaire.js',
  'js/ecrans/journal.js',
  'js/ecrans/listes.js',
  'js/ecrans/operation.js',
  'js/ecrans/rapport.js',
  'js/ecrans/reglages.js',
  'js/ecrans/sauvegarde.js',
  'js/ecrans/stages.js',
  'js/ecrans/notes.js',
  'js/ecrans/fiches.js',
  'js/ecrans/finances.js',
  'js/ecrans/suivi.js',
  'js/outils/uuid.js',
  'js/ui/composants.js',
  'js/ui/dom.js',
  'js/ui/fichiers.js',
  'js/xlsx/classeur.js',
  'js/xlsx/export.js',
  'js/xlsx/format.js',
  'js/xlsx/import.js',
  'js/xlsx/xml.js',
  'js/xlsx/zip.js',
  // Modèle vide du classeur, pour l'export sans connexion.
  'outils/sheet/surgilog-modele.xlsx',
];

self.addEventListener('install', (evenement) => {
  evenement.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // « reload » : on ignore le cache HTTP du navigateur, pour prendre exactement les fichiers publiés.
    await cache.addAll(FICHIERS.map((f) => new Request(f, { cache: 'reload' })));
  })());
  // Pas de skipWaiting ici : à la première installation, rien n'est à remplacer et la version
  // s'active d'elle-même ; ensuite, une nouvelle version attend le « Mettre à jour ».
});

self.addEventListener('activate', (evenement) => {
  evenement.waitUntil((async () => {
    for (const nom of await caches.keys()) {
      if (nom.startsWith(PREFIXE) && nom !== CACHE) await caches.delete(nom);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('message', (evenement) => {
  if (evenement.data && evenement.data.type === 'ACTIVER') self.skipWaiting();
  if (evenement.data && evenement.data.type === 'VERSION' && evenement.ports[0]) evenement.ports[0].postMessage(VERSION);
});

self.addEventListener('fetch', (evenement) => {
  const requete = evenement.request;
  if (requete.method !== 'GET') return;
  if (new URL(requete.url).origin !== self.location.origin) return;
  evenement.respondWith(repondre(requete));
});

async function repondre(requete) {
  const cache = await caches.open(CACHE);
  // Ouvrir l'app (adresse de la page, avec ou sans #/…) : toujours la page de cette version.
  if (requete.mode === 'navigate') {
    const page = await cache.match('index.html');
    if (page) return page;
    return fetch(requete);
  }
  const copie = await cache.match(requete, { ignoreSearch: true });
  if (copie) return copie;
  // Fichier qui ne fait pas partie de l'app (rare) : on le demande au site, sans le garder.
  return fetch(requete);
}
