import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ALLOWED_EMAIL,
  BUILDING_OUTCOMES,
  consumeMovementUnits,
  createFeatureIndex,
  featureContainsPoint,
  featureIndexContainsPoint,
  FLEE_MOVEMENT_COST,
  findBuildingOnPath,
  findPathAroundObstacles,
  getGeolocationErrorMessage,
  isAllowedUser,
  isCombatWon,
  isFirebaseConfigValid,
  normalizeLocationInput,
  reduceInventory,
  rollCombatDice,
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

test('übersetzt GPS-Fehlercodes in verständliche Diagnosemeldungen', () => {
  assert.match(getGeolocationErrorMessage({ code: 1 }), /Standortfreigabe verweigert/);
  assert.match(getGeolocationErrorMessage({ code: 2 }), /nicht verfügbar/);
  assert.match(getGeolocationErrorMessage({ code: 3 }), /Zeitüberschreitung/);
  assert.match(getGeolocationErrorMessage({ message: 'Testfehler' }), /Testfehler/);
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

test('verbraucht nach 20 Wegeneinheiten eine Einheit Nahrung', () => {
  assert.deepEqual(consumeMovementUnits({ food: 2, movementUnits: 19 }, 1), {
    food: 1,
    movementUnits: 0,
    foodConsumed: 1,
    foodShortage: false
  });
  assert.equal(FLEE_MOVEMENT_COST, 5);
  assert.deepEqual(consumeMovementUnits({ food: 1, movementUnits: 18 }, FLEE_MOVEMENT_COST), {
    food: 0,
    movementUnits: 3,
    foodConsumed: 1,
    foodShortage: false
  });
});

test('verbraucht keine negative Nahrung und meldet einen Mangel', () => {
  const result = consumeMovementUnits({ food: 0, movementUnits: 19 }, 1);
  assert.equal(result.food, 0);
  assert.equal(result.foodConsumed, 0);
  assert.equal(result.foodShortage, true);
});

test('halbiert beim Kampfverlust Nahrung und Waffen', () => {
  assert.deepEqual(reduceInventory({ food: 5, weapon: 3 }), { food: 2, weapon: 1 });
  assert.deepEqual(reduceInventory({ food: 1, weapon: 1 }), { food: 0, weapon: 0 });
});

test('verwendet einen sechsseitigen Kampfwürfel mit 50 Prozent Gewinnchance', () => {
  assert.equal(rollCombatDice(() => 0), 1);
  assert.equal(rollCombatDice(() => 0.99), 6);
  assert.equal(isCombatWon(3), false);
  assert.equal(isCombatWon(4), true);
  assert.equal(isCombatWon(6), true);
});

test('erkennt Punkte in Polygon- und MultiPolygon-Gebäuden', () => {
  const polygonFeature = {
    geometry: {
      type: 'Polygon',
      coordinates: [[[0, 0], [2, 0], [2, 2], [0, 2], [0, 0]]]
    }
  };
  assert.equal(featureContainsPoint(polygonFeature, 1, 1), true);
  assert.equal(featureContainsPoint(polygonFeature, 3, 3), false);

  const multiFeature = {
    geometry: {
      type: 'MultiPolygon',
      coordinates: [
        polygonFeature.geometry.coordinates,
        [[[10, 10], [12, 10], [12, 12], [10, 12], [10, 10]]]
      ]
    }
  };
  assert.equal(featureContainsPoint(multiFeature, 11, 11), true);
});

test('indexiert Gebäudepolygone für schnelle Punkttests', () => {
  const feature = {
    geometry: {
      type: 'Polygon',
      coordinates: [[[0, 0], [2, 0], [2, 2], [0, 2], [0, 0]]]
    }
  };
  const index = createFeatureIndex([feature]);
  assert.equal(featureIndexContainsPoint(index, 1, 1), true);
  assert.equal(featureIndexContainsPoint(index, 3, 1), false);
  assert.equal(featureIndexContainsPoint(index, 1, 3), false);
});

test('findet einen Weg um ein Gebäude herum', () => {
  const isBlocked = (lng, lat) => lng >= 4 && lng <= 6 && lat >= -0.4 && lat <= 0.4;
  const path = findPathAroundObstacles(
    { lng: 0, lat: 0 },
    { lng: 10, lat: 0 },
    isBlocked,
    { maxCells: 20, minCellSize: 0.5 }
  );

  assert.ok(path);
  assert.ok(path.some((point) => point.lat > 0.4 || point.lat < -0.4));
  assert.equal(path.some((point) => isBlocked(point.lng, point.lat)), false);
  for (let index = 1; index < path.length; index++) {
    for (let step = 0; step <= 100; step++) {
      const progress = step / 100;
      const lng = path[index - 1].lng +
        (path[index].lng - path[index - 1].lng) * progress;
      const lat = path[index - 1].lat +
        (path[index].lat - path[index - 1].lat) * progress;
      assert.equal(isBlocked(lng, lat), false);
    }
  }
});

test('findet auch um Gebäude außerhalb des engen Startrasters', () => {
  const isBlocked = (lng, lat) =>
    lng >= 0.004 && lng <= 0.006 && lat >= -0.001 && lat <= 0.001;
  const path = findPathAroundObstacles(
    { lng: 0, lat: 0 },
    { lng: 0.01, lat: 0 },
    isBlocked
  );

  assert.ok(path);
  assert.ok(path.some((point) => point.lat > 0.001 || point.lat < -0.001));
  assert.equal(path.some((point) => isBlocked(point.lng, point.lat)), false);
});

test('gibt null zurück, wenn kein Weg möglich ist', () => {
  assert.equal(
    findPathAroundObstacles({ lng: 0, lat: 0 }, { lng: 1, lat: 1 }, () => true),
    null
  );
});
