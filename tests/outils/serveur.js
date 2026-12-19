// Petit serveur de fichiers pour essayer l'app et lancer les tests d'écran (aucune dépendance).
// Usage : node tests/outils/serveur.js [port]   puis ouvrir http://localhost:8080/

import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const RACINE = resolve(fileURLToPath(new URL('../../', import.meta.url)));

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.md': 'text/plain; charset=utf-8',
};

/** Démarre le serveur et renvoie { url, fermer }. */
export function demarrerServeur(port = 0) {
  const serveur = createServer(async (req, res) => {
    try {
      const chemin = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      let fichier = normalize(join(RACINE, chemin));
      if (fichier !== RACINE && !fichier.startsWith(RACINE + sep)) { res.writeHead(403).end(); return; }
      if ((await stat(fichier).catch(() => null))?.isDirectory()) fichier = join(fichier, 'index.html');
      const contenu = await readFile(fichier);
      res.writeHead(200, { 'Content-Type': TYPES[extname(fichier)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
      res.end(contenu);
    } catch {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Introuvable');
    }
  });
  return new Promise((ok) => {
    serveur.listen(port, '127.0.0.1', () => {
      ok({ url: `http://localhost:${serveur.address().port}/`, fermer: () => new Promise((f) => serveur.close(f)) });
    });
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { url } = await demarrerServeur(Number(process.argv[2]) || 8080);
  console.log(`SURGILOG est servi sur ${url}`);
}
