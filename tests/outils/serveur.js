// Petit serveur de fichiers pour essayer l'app et lancer les tests d'écran (aucune dépendance).
// Usage : node tests/outils/serveur.js [port]   puis ouvrir http://localhost:8080/
// Les tests d'écran servent l'app sous /surgilog/, comme GitHub Pages, pour vérifier les chemins relatifs.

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

/**
 * Démarre le serveur et renvoie { url, fermer }.
 * racine : dossier servi (par défaut le dépôt) ; prefixe : début d'adresse, par exemple '/surgilog/'.
 */
export function demarrerServeur(port = 0, { racine = RACINE, prefixe = '/' } = {}) {
  const base = resolve(racine);
  const serveur = createServer(async (req, res) => {
    try {
      const complet = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      if (complet === prefixe.replace(/\/$/, '')) { res.writeHead(301, { Location: prefixe }).end(); return; }
      if (!complet.startsWith(prefixe)) throw new Error('hors du site');
      const chemin = complet.slice(prefixe.length - 1);
      let fichier = normalize(join(base, chemin));
      if (fichier !== base && !fichier.startsWith(base + sep)) { res.writeHead(403).end(); return; }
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
      ok({
        url: `http://localhost:${serveur.address().port}${prefixe}`,
        fermer: () => new Promise((f) => { serveur.closeAllConnections?.(); serveur.close(f); }),
      });
    });
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { url } = await demarrerServeur(Number(process.argv[2]) || 8080);
  console.log(`SURGILOG est servi sur ${url}`);
}
