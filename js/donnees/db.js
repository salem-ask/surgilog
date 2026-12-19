// Accès à IndexedDB, la base de données du navigateur, sur l'appareil.

import { MIGRATIONS, VERSION_BASE } from './migrations.js';

export const NOM_BASE = 'surgilog';

/** Ouvre la base et applique les migrations manquantes, dans l'ordre. */
export function ouvrirBase(nom = NOM_BASE) {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(nom, VERSION_BASE);
    req.onupgradeneeded = (e) => {
      const db = req.result;
      const tx = req.transaction;
      for (let v = e.oldVersion + 1; v <= VERSION_BASE; v += 1) {
        MIGRATIONS[v - 1].appliquer(db, tx, e.oldVersion);
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      // Une autre page ouvre une version plus récente : on libère la base et on prévient l'écran.
      db.onversionchange = () => {
        db.close();
        globalThis.dispatchEvent?.(new CustomEvent('surgilog:base-fermee'));
      };
      resolve(db);
    };
    req.onerror = () => {
      const err = req.error;
      if (err && err.name === 'VersionError') {
        reject(new Error('Une version plus récente de SURGILOG a déjà été utilisée sur cet appareil. Recharge la page pour la retrouver.'));
      } else {
        reject(err || new Error("Impossible d'ouvrir la base de données."));
      }
    };
    req.onblocked = () => {
      reject(new Error('SURGILOG est ouvert dans un autre onglet avec une ancienne version : ferme-le, puis recharge cette page.'));
    };
  });
}

/** Transforme une requête IndexedDB en promesse. */
export function requete(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/**
 * Exécute un travail dans une transaction. La promesse n'est tenue qu'une fois
 * la transaction entièrement écrite sur l'appareil (événement « complete »).
 */
export function transaction(db, tables, mode, travail) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(tables, mode, { durability: 'strict' });
    let resultat;
    tx.oncomplete = () => resolve(resultat);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error("L'écriture a été annulée."));
    try {
      resultat = travail(tx);
    } catch (e) {
      try { tx.abort(); } catch { /* déjà terminée */ }
      reject(e);
    }
  });
}

/** Lit tout le contenu d'une table. */
export function toutLire(db, table) {
  return transaction(db, [table], 'readonly', (tx) => requete(tx.objectStore(table).getAll()))
    .then((p) => p);
}
