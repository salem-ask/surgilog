// Migrations numérotées de la base de données.
// Règle d'or : ne JAMAIS modifier une migration déjà publiée. Pour changer la structure,
// ajouter une nouvelle migration à la fin du tableau. Le numéro de version de la base
// est le nombre de migrations. Chaque migration reçoit la base et la transaction de mise à niveau.

import { listesParDefaut, reglagesParDefaut, compteursVides, nouvelEnregistrement, elementListe } from './enregistrements.js';
import { elementsParDefaut } from './listes-defaut.js';
import { uuid, horodatage } from '../outils/uuid.js';

export const MIGRATIONS = [
  {
    numero: 1,
    description: 'Création des tables, des listes par défaut et des réglages.',
    appliquer(db, tx) {
      const ops = db.createObjectStore('operations', { keyPath: 'id' });
      ops.createIndex('date', 'date');
      const itv = db.createObjectStore('interventions', { keyPath: 'id' });
      itv.createIndex('operationId', 'operationId');
      itv.createIndex('numero', 'numero');
      const ges = db.createObjectStore('gestes', { keyPath: 'id' });
      ges.createIndex('interventionId', 'interventionId');
      ges.createIndex('numero', 'numero');
      const listes = db.createObjectStore('listes', { keyPath: 'id' });
      listes.createIndex('liste', 'liste');
      for (const table of ['fiches', 'notes', 'evaluations', 'stages']) {
        db.createObjectStore(table, { keyPath: 'id' }).createIndex('numero', 'numero');
      }
      const meta = db.createObjectStore('meta', { keyPath: 'cle' });

      const maintenant = horodatage();
      const storeListes = tx.objectStore('listes');
      for (const el of listesParDefaut(maintenant)) storeListes.put(el);
      meta.put({ cle: 'reglages', ...reglagesParDefaut(maintenant) });
      meta.put({ cle: 'compteurs', ...compteursVides() });
      meta.put({ cle: 'appareil', id: uuid(), creeLe: maintenant });
    },
  },
  {
    numero: 2,
    description: 'Version 1.5 : table des finances et listes de leurs catégories.',
    appliquer(db, tx) {
      db.createObjectStore('finances', { keyPath: 'id' }).createIndex('numero', 'numero');
      // Les catégories par défaut ne sont ajoutées que si la liste est encore vide
      // (une base toute neuve les a déjà reçues de la migration 1).
      const maintenant = horodatage();
      const storeListes = tx.objectStore('listes');
      const defaut = elementsParDefaut();
      for (const liste of ['categoriesDepenses', 'categoriesRecus']) {
        const compte = storeListes.index('liste').count(liste);
        compte.onsuccess = () => {
          if (compte.result > 0) return;
          defaut[liste].forEach((el, ordre) => storeListes.put(nouvelEnregistrement(elementListe(liste, el, ordre), maintenant)));
        };
      }
    },
  },
];

export const VERSION_BASE = MIGRATIONS.length;
