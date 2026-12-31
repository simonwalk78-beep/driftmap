import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ALLOWED_EMAIL,
  BUILDING_OUTCOMES,
  isAllowedUser,
  findBuildingOnPath,
  isFirebaseConfigValid,
  normalizeLocationInput,
  selectBuildingOutcome,
  sortLocations
} from '../utils.mjs';

test('akzeptiert eine vollständige Firebase-Konfiguration', () => {
  assert.equal(isFirebaseConfigValid({
    apiKey: 'api-key',
    authDomain: 'mapdrifter.firebaseapp.com',
    projectId: 'mapdrifter',
    appId: 'app-id'
  }), true);
});

test('lehnt Platzhalter und unvollständige Firebase-Konfiguration ab', () => {
  assert.equal(isFirebaseConfigValid({
    apiKey: 'YOUR_API_KEY',
    authDomain: 'YOUR_PROJECT_ID.firebaseapp.com',
    projectId: 'YOUR_PROJECT_ID',
    appId: 'YOUR_APP_ID'
  }), false);
  assert.equal(isFirebaseConfigValid({ projectId: 'mapdrifter' }), false);
});

test('erlaubt das freigegebene Google-Konto', () => {
  assert.equal(ALLOWED_EMAIL, 'simon.walk78@gmail.com');
  assert.equal(isAllowedUser({ email: 'simon.walk78@gmail.com', emailVerified: true }), true);
  assert.equal(isAllowedUser({ email: 'Simon.Walk78@Gmail.com', emailVerified: true }), true);
});

test('lehnt andere oder nicht verifizierte Konten ab', () => {
  assert.equal(isAllowedUser({ email: 'andere@example.com', emailVerified: true }), false);
  assert.equal(isAllowedUser({ email: 'simon.walk78@gmail.com', emailVerified: false }), false);
  assert.equal(isAllowedUser(null), false);
});

test('normalisiert Ortsdaten', () => {
  assert.deepEqual(normalizeLocationInput({
    name: '  Zaragoza ',
    note: '  Aussichtsplattform  ',
    latitude: '41.6488',
    longitude: '-0.8891'
  }), {
    name: 'Zaragoza',
    note: 'Aussichtsplattform',
    latitude: 41.6488,
    longitude: -0.8891
  });
});

test('verlangt einen Namen und eine Position', () => {
  assert.throws(() => normalizeLocationInput({ name: ' ', latitude: 1, longitude: 2 }), /Namen/);
  assert.throws(() => normalizeLocationInput({ name: 'Ort', latitude: '', longitude: '' }), /Position/);
});

test('validiert Koordinatenbereiche', () => {
  assert.throws(() => normalizeLocationInput({ name: 'Ort', latitude: 91, longitude: 2 }), /Breitengrad/);
  assert.throws(() => normalizeLocationInput({ name: 'Ort', latitude: 1, longitude: 181 }), /Längengrad/);
});

test('sortiert Orte ohne die Eingabe zu verändern', () => {
  const locations = [{ name: 'Zürich' }, { name: 'augsburg' }, { name: 'Berlin' }];
  const sorted = sortLocations(locations);
  assert.deepEqual(sorted.map((location) => location.name), ['augsburg', 'Berlin', 'Zürich']);
  assert.deepEqual(locations.map((location) => location.name), ['Zürich', 'augsburg', 'Berlin']);
});

test('erkennt ein Gebäude auf dem Weg der Spielfigur', () => {
  const hit = findBuildingOnPath(
    { lng: 0, lat: 0 },
    { lng: 10, lat: 0 },
    (lng) => lng >= 5
  );
  assert.ok(hit);
  assert.ok(hit.building.lng >= 5);
  assert.ok(hit.safe.lng < hit.building.lng);
});

test('gibt null zurück, wenn kein Gebäude auf dem Weg ist', () => {
  assert.equal(
    findBuildingOnPath({ lng: 0, lat: 0 }, { lng: 1, lat: 1 }, () => false),
    null
  );
});

test('normalisiert Gebäude-Wahrscheinlichkeiten auf 100 %', () => {
  const sum = BUILDING_OUTCOMES.reduce((total, outcome) => total + outcome.probability, 0);
  assert.ok(Math.abs(sum - 100) < 1e-9);
});

test('wählt Gebäude-Ereignisse nach Wahrscheinlichkeit', () => {
  assert.equal(selectBuildingOutcome(0).id, 'food');
  assert.equal(selectBuildingOutcome(17.39).id, 'weapon');
  assert.equal(selectBuildingOutcome(99.99).id, 'locked');
});
