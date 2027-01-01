import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync(new URL('../app.mjs', import.meta.url), 'utf8');
const style = JSON.parse(readFileSync(new URL('../map-style.json', import.meta.url), 'utf8'));
const rules = readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8');
const css = readFileSync(new URL('../styles.css', import.meta.url), 'utf8');
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

test('verwendet MapLibre mit lokalem OpenFreeMap-Style', () => {
  assert.match(app, /maplibregl/);
  assert.match(app, /map-style\.json/);
  assert.doesNotMatch(app, /L\.tileLayer|mierune|cartocdn|leaflet/i);
});

test('Style enthält keine Textlayer', () => {
  assert.equal(style.layers.some((layer) => layer.type === 'symbol'), false);
  assert.equal('glyphs' in style, false);
  assert.equal('sprite' in style, false);
  assert.match(style.sources.openmaptiles.attribution, /OpenStreetMap/);
});

test('Style enthält Straßen, Wälder, Gebäude und Berggipfel', () => {
  const sourceLayers = new Set(style.layers.map((layer) => layer['source-layer']).filter(Boolean));
  assert.ok(sourceLayers.has('transportation'));
  assert.ok(sourceLayers.has('landcover'));
  assert.ok(sourceLayers.has('building'));
  assert.ok(style.layers.some((layer) => layer['source-layer'] === 'mountain_peak'));
});

test('enthält keine Karten-Tooltips', () => {
  assert.doesNotMatch(app, /bindTooltip|setTooltipContent|openTooltip/);
});

test('enthält Spielfigur und Gebäude-Dialog', () => {
  assert.match(app, /player-marker/);
  assert.match(app, /<svg/);
  assert.match(app, /buildingDialog/);
  assert.match(app, /findPathAroundObstacles/);
  assert.doesNotMatch(app, /findBuildingOnPath/);
});

test('enthält Fullscreen-Menü, Inventar und Versionsanzeige', () => {
  assert.match(app, /menuPanel/);
  assert.match(app, /versionLabel/);
  assert.match(app, /inventoryFood/);
  assert.match(app, /movementUnits/);
  assert.match(app, /leaveBuildingButton/);
  assert.match(html, /inventory-bar/);
});

test('nutzt Gebäudeindex und zeitlich begrenzte Weganimation', () => {
  assert.match(app, /querySourceFeatures/);
  assert.match(app, /createFeatureIndex/);
  assert.match(app, /featureIndexContainsPoint/);
  assert.match(app, /Math\.min\(1800/);
});

test('enthält Kampf-, Flucht- und Verlustlogik', () => {
  assert.match(app, /combatDialog/);
  assert.match(app, /fightButton/);
  assert.match(app, /fleeButton/);
  assert.match(app, /rollCombatDice/);
  assert.match(app, /reduceInventory/);
  assert.match(app, /relocatePlayerToSafePosition\(5000\)/);
  assert.match(html, /id="combatDialog"/);
});

test('Firestore-Regeln enthalten das Inventar', () => {
  assert.match(rules, /inventory/);
});

test('enthält GPS-Start und zwei Speicher-Slots', () => {
  assert.match(app, /geolocation/);
  assert.match(app, /saveSlot1Button/);
  assert.match(app, /saveSlot2Button/);
  assert.match(app, /loadSlot1Button/);
  assert.match(app, /loadSlot2Button/);
});

test('enthält GPS-Debug-Interface und Ereignisprotokoll', () => {
  for (const id of ['debugPanel', 'debugValues', 'debugLog', 'debugGpsButton', 'debugClearButton']) {
    assert.match(html, new RegExp(`id="${id}"`));
  }
  assert.match(app, /debugLog/);
  assert.match(app, /getGeolocationErrorMessage/);
  assert.match(app, /refreshGeolocationPermission/);
});

test('Firestore-Regeln enthalten Speicher-Slots', () => {
  assert.match(rules, /saves/);
});

test('enthält einmalige Standortabfrage und automatischen Slot-Start', () => {
  assert.match(app, /locationPermissionDialog/);
  assert.match(app, /loadLastSaveSlot/);
  assert.match(app, /initializeGameStart/);
});
