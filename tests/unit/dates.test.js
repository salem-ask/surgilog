import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  estDateIso, versFr, depuisFr, depuisSerie, versSerie, ajouterMois, ajouterJours, finDeMois,
  anneesPleines, aujourdhui,
} from '../../js/calculs/dates.js';

test('dates ISO valides et invalides', () => {
  assert.ok(estDateIso('2026-11-03'));
  assert.ok(estDateIso('2028-02-29'));
  assert.ok(!estDateIso('2026-02-29'));
  assert.ok(!estDateIso('2026-13-01'));
  assert.ok(!estDateIso('03/11/2026'));
  assert.ok(!estDateIso(null));
});

test('conversion jj/mm/aaaa', () => {
  assert.equal(versFr('2026-11-03'), '03/11/2026');
  assert.equal(depuisFr('03/11/2026'), '2026-11-03');
  assert.equal(depuisFr(' 3/1/2026 '), '2026-01-03');
  assert.equal(depuisFr('31/02/2026'), null);
  assert.equal(depuisFr('2026-11-03'), null);
});

test('numéros de série des tableurs', () => {
  // Valeurs relevées dans export-google-test.xlsx.
  assert.equal(depuisSerie(46329), '2026-11-03');
  assert.equal(depuisSerie(46358.0), '2026-12-02');
  assert.equal(depuisSerie(46023), '2026-01-01');
  assert.equal(depuisSerie(46329.75), '2026-11-03');
  assert.equal(versSerie('2026-11-03'), 46329);
  assert.equal(versSerie('2026-01-01'), 46023);
  assert.equal(depuisSerie(-3), null);
  assert.equal(depuisSerie('46329'), null);
});

test('calculs de dates comme dans le classeur', () => {
  assert.equal(ajouterMois('2026-01-31', 1), '2026-02-28');
  assert.equal(ajouterMois('2026-01-01', 12), '2027-01-01');
  assert.equal(ajouterMois('2026-03-15', -3), '2025-12-15');
  assert.equal(ajouterJours('2027-01-01', -1), '2026-12-31');
  assert.equal(finDeMois('2028-02-10'), '2028-02-29');
  assert.equal(anneesPleines('2026-01-01', '2026-12-31'), 0);
  assert.equal(anneesPleines('2026-01-01', '2027-01-01'), 1);
  assert.equal(anneesPleines('2026-06-15', '2028-06-14'), 1);
});

test('date du jour au format ISO', () => {
  assert.equal(aujourdhui(new Date(2026, 11, 19, 23, 59)), '2026-12-19');
});
