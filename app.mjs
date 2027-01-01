import { initializeApp } from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut
} from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getFirestore,
  onSnapshot,
  serverTimestamp,
  setDoc
} from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js';
import {
  consumeMovementUnits,
  createFeatureIndex,
  featureIndexContainsPoint,
  FLEE_MOVEMENT_COST,
  findPathAroundObstacles,
  getGeolocationErrorMessage,
  isAllowedUser,
  isCombatWon,
  isFirebaseConfigValid,
  MOVEMENT_UNITS_PER_FOOD,
  normalizeLocationInput,
  reduceInventory,
  rollCombatDice,
  selectBuildingOutcome,
  sortLocations
} from './utils.mjs';

const byId = (id) => document.getElementById(id);
const ui = {
  loginView: byId('loginView'),
  loginButton: byId('loginButton'),
  loginStatus: byId('loginStatus'),
  appView: byId('appView'),
  userEmail: byId('userEmail'),
  logoutButton: byId('logoutButton'),
  addLocationButton: byId('addLocationButton'),
  statusText: byId('statusText'),
  locationList: byId('locationList'),
  emptyListText: byId('emptyListText'),
  locationDialog: byId('locationDialog'),
  locationForm: byId('locationForm'),
  dialogTitle: byId('dialogTitle'),
  locationName: byId('locationName'),
  locationNote: byId('locationNote'),
  locationLatitude: byId('locationLatitude'),
  locationLongitude: byId('locationLongitude'),
  formError: byId('formError'),
  cancelDialogButton: byId('cancelDialogButton'),
  buildingDialog: byId('buildingDialog'),
  buildingEnterButton: byId('buildingEnterButton'),
  buildingCancelButton: byId('buildingCancelButton'),
  combatDialog: byId('combatDialog'),
  fightButton: byId('fightButton'),
  fleeButton: byId('fleeButton'),
  menuButton: byId('menuButton'),
  menuCloseButton: byId('menuCloseButton'),
  menuPanel: byId('menuPanel'),
  debugButton: byId('debugButton'),
  debugPanel: byId('debugPanel'),
  debugCloseButton: byId('debugCloseButton'),
  debugGpsButton: byId('debugGpsButton'),
  debugClearButton: byId('debugClearButton'),
  debugValues: byId('debugValues'),
  debugLog: byId('debugLog'),
  versionLabel: byId('versionLabel'),
  inventoryFood: byId('inventoryFood'),
  inventoryWeapon: byId('inventoryWeapon'),
  movementUnits: byId('movementUnits'),
  leaveBuildingButton: byId('leaveBuildingButton'),
  saveSlot1Button: byId('saveSlot1Button'),
  saveSlot2Button: byId('saveSlot2Button'),
  loadSlot1Button: byId('loadSlot1Button'),
  loadSlot2Button: byId('loadSlot2Button'),
  locationPermissionDialog: byId('locationPermissionDialog'),
  locationAllowButton: byId('locationAllowButton'),
  locationDenyButton: byId('locationDenyButton')
};

ui.versionLabel.textContent = 'v0.1.0';

let auth = null;
let db = null;
let map = null;
let mapPromise = null;
let currentUser = null;
let unsubscribeLocations = null;
let locations = [];
let placementMode = false;
let draftMarker = null;
let editingId = null;
const markers = new Map();
let playerMarker = null;
let movementFrame = null;
let pendingBuilding = null;
let pendingHostileBuilding = null;
let activeBuilding = null;
let isInsideBuilding = false;
let gameStartInitialized = false;
let locationPermissionRequested = false;
let inventory = { food: 0, weapon: 0 };
let movementUnits = 0;
let lastLoadedSaveSlot = null;
const debugEvents = [];
const gpsDebug = {
  supported: typeof navigator !== 'undefined' && Boolean(navigator.geolocation),
  permission: 'nicht geprüft',
  status: 'nicht angefragt',
  latitude: null,
  longitude: null,
  accuracy: null,
  timestamp: null,
  errorCode: null,
  errorMessage: null
};

function formatDebugNumber(value, digits = 6) {
  return typeof value === 'number' && Number.isFinite(value) ? value.toFixed(digits) : '—';
}

function renderDebugValues() {
  if (!ui.debugValues || ui.debugPanel.classList.contains('hidden')) {
    return;
  }

  const player = playerMarker?.getLngLat();
  const center = map?.getCenter();
  const values = {
    'Sichere Verbindung': window.isSecureContext ? 'Ja' : 'Nein',
    'Protokoll': window.location.protocol,
    'GPS unterstützt': gpsDebug.supported ? 'Ja' : 'Nein',
    'GPS-Berechtigung': gpsDebug.permission,
    'GPS-Status': gpsDebug.status,
    'GPS-Fehlercode': gpsDebug.errorCode ?? '—',
    'GPS Breitengrad': formatDebugNumber(gpsDebug.latitude),
    'GPS Längengrad': formatDebugNumber(gpsDebug.longitude),
    'GPS-Genauigkeit': gpsDebug.accuracy === null ? '—' : `${formatDebugNumber(gpsDebug.accuracy, 1)} m`,
    'GPS-Zeit': gpsDebug.timestamp ? new Date(gpsDebug.timestamp).toLocaleString('de-DE') : '—',
    'GPS-Fehler': gpsDebug.errorMessage || '—',
    'Konto': currentUser?.email || 'nicht angemeldet',
    'Karte': map ? 'geladen' : 'nicht geladen',
    'Karten-Zentrum': center ? `${formatDebugNumber(center.lat)}, ${formatDebugNumber(center.lng)}` : '—',
    'Karten-Zoom': map ? map.getZoom().toFixed(2) : '—',
    'Spieler-Position': player ? `${formatDebugNumber(player.lat)}, ${formatDebugNumber(player.lng)}` : '—',
    'Nahrung': inventory.food,
    'Waffen': inventory.weapon,
    'Wegeneinheiten': `${movementUnits}/${MOVEMENT_UNITS_PER_FOOD}`,
    'Gebäude': isInsideBuilding ? 'innen' : 'außen',
    'Letzter Slot': lastLoadedSaveSlot || 'keiner',
    'Ereignisse': debugEvents.length
  };

  ui.debugValues.replaceChildren();
  for (const [label, value] of Object.entries(values)) {
    const term = document.createElement('dt');
    const description = document.createElement('dd');
    term.textContent = label;
    description.textContent = String(value);
    ui.debugValues.append(term, description);
  }
}

function renderDebugLog() {
  if (!ui.debugLog || ui.debugPanel.classList.contains('hidden')) {
    return;
  }

  ui.debugLog.replaceChildren();
  for (const entry of debugEvents) {
    const item = document.createElement('li');
    const time = document.createElement('time');
    const message = document.createElement('span');
    time.textContent = new Date(entry.timestamp).toLocaleTimeString('de-DE');
    message.textContent = `[${entry.category}] ${entry.message}`;
    item.append(time, message);
    if (entry.details) {
      const details = document.createElement('code');
      details.textContent = JSON.stringify(entry.details);
      item.append(details);
    }
    ui.debugLog.append(item);
  }
}

function debugLog(category, message, details = null) {
  const entry = { timestamp: new Date().toISOString(), category, message };
  if (details && Object.keys(details).length) {
    entry.details = details;
  }
  debugEvents.unshift(entry);
  if (debugEvents.length > 200) {
    debugEvents.length = 200;
  }
  renderDebugLog();
  renderDebugValues();
}

function setDebugPanelOpen(open) {
  ui.debugPanel.classList.toggle('hidden', !open);
  if (open) {
    ui.menuPanel.classList.add('hidden');
    renderDebugValues();
    renderDebugLog();
  }
  debugLog('debug', open ? 'Debug-Interface geöffnet' : 'Debug-Interface geschlossen');
}

async function refreshGeolocationPermission() {
  if (!navigator.permissions?.query) {
    gpsDebug.permission = 'nicht unterstützt';
    renderDebugValues();
    return;
  }

  try {
    const status = await navigator.permissions.query({ name: 'geolocation' });
    gpsDebug.permission = status.state;
    status.onchange = () => {
      gpsDebug.permission = status.state;
      debugLog('gps', `Berechtigungsstatus: ${status.state}`);
    };
  } catch {
    gpsDebug.permission = 'unbekannt';
    debugLog('gps', 'Berechtigungsstatus konnte nicht abgefragt werden');
  }
  renderDebugValues();
}

function setStatus(message, isError = false) {
  ui.statusText.textContent = message;
  ui.statusText.classList.toggle('error', isError);
  if (message) {
    debugLog(isError ? 'error' : 'status', message);
  }
}

function clearDraftMarker() {
  if (draftMarker) {
    draftMarker.remove();
  }
  draftMarker = null;
}

async function ensureMap() {
  if (!window.maplibregl) {
    setStatus('Die Kartenbibliothek konnte nicht geladen werden.', true);
    return;
  }

  if (map) {
    map.resize();
    ensurePlayerMarker();
    initializeGameStart();
    return;
  }

  if (mapPromise) {
    return mapPromise;
  }

  mapPromise = (async () => {
    try {
      const response = await fetch('./map-style.json');
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      const style = await response.json();

      map = new window.maplibregl.Map({
        container: 'map',
        style,
        center: [13.405, 52.52],
        zoom: 12,
        attributionControl: false
      });
      map.addControl(new window.maplibregl.AttributionControl({ compact: true }));
      map.on('click', handleMapClick);
      map.on('load', () => {
        debugLog('map', 'Karte geladen');
        ensurePlayerMarker();
        map.resize();
        syncMarkers();
        initializeGameStart();
        renderDebugValues();
      });
      map.on('move', renderDebugValues);
      map.on('error', (event) => {
        if (event?.error) {
          debugLog('map', `Kartenfehler: ${event.error.message}`);
          setStatus(`Kartenfehler: ${event.error.message}`, true);
        }
      });
      ensurePlayerMarker();
      syncMarkers();
    } catch (error) {
      setStatus(`Karte konnte nicht geladen werden: ${error.message}`, true);
    } finally {
      mapPromise = null;
    }
  })();

  return mapPromise;
}

function ensurePlayerMarker() {
  if (!map || playerMarker || !window.maplibregl) {
    return;
  }

  const element = document.createElement('div');
  element.className = 'player-marker';
  element.setAttribute('aria-label', 'Spielfigur');
  element.innerHTML = `
    <svg viewBox="0 0 32 32" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <rect x="10" y="12" width="12" height="14" rx="3" fill="#8ea3b0"/>
      <ellipse cx="16" cy="19" rx="7" ry="9" fill="#0b0d10" stroke="#8ea3b0" stroke-width="1.5"/>
      <circle cx="16" cy="8" r="4.5" fill="#0b0d10" stroke="#8ea3b0" stroke-width="1.5"/>
      <path d="M12 15v8M20 15v8" stroke="#0b0d10" stroke-width="1.5"/>
    </svg>`;
  const center = map.getCenter();
  playerMarker = new window.maplibregl.Marker({ element })
    .setLngLat([center.lng, center.lat])
    .addTo(map);
  setStatus('Spiel wird geladen …');
}

function requestGpsPosition() {
  gpsDebug.supported = Boolean(navigator.geolocation);
  gpsDebug.errorCode = null;
  gpsDebug.errorMessage = null;

  if (window.isSecureContext === false) {
    gpsDebug.status = 'Fehler';
    gpsDebug.errorMessage = 'GPS benötigt eine sichere Verbindung (HTTPS oder localhost).';
    debugLog('gps', gpsDebug.errorMessage);
    setStatus(gpsDebug.errorMessage, true);
    return;
  }

  if (!gpsDebug.supported) {
    gpsDebug.status = 'Fehler';
    gpsDebug.errorMessage = 'GPS wird von diesem Browser nicht unterstützt.';
    debugLog('gps', gpsDebug.errorMessage);
    setStatus(gpsDebug.errorMessage, true);
    return;
  }

  gpsDebug.status = 'wird bestimmt';
  debugLog('gps', 'GPS-Abfrage gestartet', { secureContext: window.isSecureContext });
  void refreshGeolocationPermission();
  setStatus('GPS-Position wird bestimmt …');
  navigator.geolocation.getCurrentPosition(
    (position) => {
      const { longitude, latitude, accuracy } = position.coords;
      gpsDebug.status = 'erfolgreich';
      gpsDebug.permission = 'granted';
      gpsDebug.latitude = latitude;
      gpsDebug.longitude = longitude;
      gpsDebug.accuracy = accuracy;
      gpsDebug.timestamp = new Date().toISOString();
      debugLog('gps', 'GPS-Position empfangen', {
        longitude,
        latitude,
        accuracy,
        positionTimestamp: position.timestamp
      });

      if (playerMarker) {
        playerMarker.setLngLat([longitude, latitude]);
      }
      if (map) {
        map.flyTo({ center: [longitude, latitude], zoom: 14 });
      }
      renderDebugValues();
      setStatus('GPS-Position übernommen. Klicke auf die Karte, um die Spielfigur zu bewegen.');
    },
    (error) => {
      const message = getGeolocationErrorMessage(error);
      gpsDebug.status = 'Fehler';
      gpsDebug.errorCode = error?.code ?? null;
      gpsDebug.errorMessage = message;
      if (error?.code === 1) {
        gpsDebug.permission = 'denied';
      }
      debugLog('gps', message, { code: error?.code ?? null });
      setStatus(message, true);
    },
    { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
  );
}

async function loadLastSaveSlot() {
  if (!currentUser) {
    return false;
  }

  try {
    const slots = await Promise.all(['1', '2'].map(async (slot) => {
      const snapshot = await getDoc(doc(db, 'users', currentUser.uid, 'saves', slot));
      return snapshot.exists() ? { slot, data: snapshot.data() } : null;
    }));

    const saves = slots.filter(Boolean);
    if (!saves.length) {
      return false;
    }

    saves.sort((a, b) => {
      const aTime = a.data.savedAt?.toMillis?.() || 0;
      const bTime = b.data.savedAt?.toMillis?.() || 0;
      return bTime - aTime;
    });

    return loadGame(saves[0].slot);
  } catch (error) {
    setStatus(`Speicher-Slots konnten nicht geladen werden: ${error.message}`, true);
    return false;
  }
}

async function initializeGameStart() {
  if (!currentUser || gameStartInitialized) {
    return;
  }

  gameStartInitialized = true;
  const loaded = await loadLastSaveSlot();
  debugLog('start', loaded
    ? `Automatisch Slot ${lastLoadedSaveSlot} geladen`
    : 'Kein Speicher-Slot gefunden; GPS-Start wird angeboten');

  if (!loaded && !locationPermissionRequested) {
    locationPermissionRequested = true;
    if (!ui.locationPermissionDialog.open) {
      ui.locationPermissionDialog.showModal();
    }
  }
}

function movePlayerTo(destination, onComplete) {
  if (!playerMarker) {
    return;
  }

  if (movementFrame) {
    cancelAnimationFrame(movementFrame);
    movementFrame = null;
  }

  const start = playerMarker.getLngLat();
  const startTime = performance.now();
  const duration = 700;

  function step(now) {
    const progress = Math.min(1, (now - startTime) / duration);
    const lng = start.lng + (destination.lng - start.lng) * progress;
    const lat = start.lat + (destination.lat - start.lat) * progress;
    playerMarker.setLngLat([lng, lat]);

    if (progress < 1) {
      movementFrame = requestAnimationFrame(step);
      return;
    }

    movementFrame = null;
    if (onComplete) {
      onComplete();
    }
  }

  movementFrame = requestAnimationFrame(step);
}

function movePlayerAlongPath(path, onComplete) {
  if (!path?.length) {
    if (onComplete) onComplete();
    return;
  }

  if (movementFrame) {
    cancelAnimationFrame(movementFrame);
    movementFrame = null;
  }

  if (path.length === 1) {
    if (onComplete) onComplete();
    return;
  }

  const distances = [0];
  let totalDistance = 0;
  for (let index = 1; index < path.length; index++) {
    totalDistance += Math.hypot(
      path[index].lng - path[index - 1].lng,
      path[index].lat - path[index - 1].lat
    );
    distances.push(totalDistance);
  }

  if (totalDistance === 0) {
    if (onComplete) onComplete();
    return;
  }

  const startTime = performance.now();
  const duration = Math.min(1800, Math.max(350, (path.length - 1) * 45));

  function step(now) {
    const progress = Math.min(1, (now - startTime) / duration);
    const targetDistance = totalDistance * progress;
    let segment = 1;
    while (segment < distances.length - 1 && distances[segment] < targetDistance) {
      segment += 1;
    }

    const segmentStart = distances[segment - 1];
    const segmentLength = distances[segment] - segmentStart;
    const localProgress = segmentLength === 0
      ? 1
      : (targetDistance - segmentStart) / segmentLength;
    const start = path[segment - 1];
    const end = path[segment];
    const lng = start.lng + (end.lng - start.lng) * localProgress;
    const lat = start.lat + (end.lat - start.lat) * localProgress;
    playerMarker.setLngLat([lng, lat]);

    if (progress < 1) {
      movementFrame = requestAnimationFrame(step);
      return;
    }

    movementFrame = null;
    if (onComplete) {
      onComplete();
    }
  }

  movementFrame = requestAnimationFrame(step);
}

function getBuildingFeatures() {
  if (!map) {
    return [];
  }

  const layerIds = map.getStyle().layers
    .filter((layer) => layer.source === 'openmaptiles' && layer['source-layer'] === 'building')
    .map((layer) => layer.id);

  if (!layerIds.length) {
    return [];
  }

  const renderedFeatures = map.queryRenderedFeatures({ layers: layerIds });
  if (typeof map.querySourceFeatures !== 'function') {
    return renderedFeatures;
  }

  try {
    const sourceFeatures = map.querySourceFeatures('openmaptiles', { sourceLayer: 'building' });
    const features = new Map();
    for (const feature of [...renderedFeatures, ...sourceFeatures]) {
      const key = feature.id ?? JSON.stringify(feature.geometry);
      if (!features.has(key)) {
        features.set(key, feature);
      }
    }
    return [...features.values()];
  } catch {
    return renderedFeatures;
  }
}

function offsetPosition(position, angle, distanceMeters) {
  const latRad = position.lat * Math.PI / 180;
  const latDelta = (distanceMeters / 111320) * Math.sin(angle);
  const lngDelta = (distanceMeters / (111320 * Math.cos(latRad))) * Math.cos(angle);
  return { lng: position.lng + lngDelta, lat: position.lat + latDelta };
}

function isAreaClear(lng, lat, radiusMeters = 200) {
  if (!map) {
    return true;
  }

  const latDelta = radiusMeters / 111320;
  const lngDelta = radiusMeters / (111320 * Math.cos(lat * Math.PI / 180));
  const north = map.project([lng, lat + latDelta]);
  const south = map.project([lng, lat - latDelta]);
  const east = map.project([lng + lngDelta, lat]);
  const west = map.project([lng - lngDelta, lat]);
  const minX = Math.min(north.x, south.x, east.x, west.x);
  const maxX = Math.max(north.x, south.x, east.x, west.x);
  const minY = Math.min(north.y, south.y, east.y, west.y);
  const maxY = Math.max(north.y, south.y, east.y, west.y);
  const features = map.queryRenderedFeatures([[minX, minY], [maxX, maxY]]);
  return !features.some((feature) => feature.layer?.['source-layer'] === 'building');
}

function findSafePosition(start, distanceMeters = 0) {
  const angle = Math.random() * Math.PI * 2;
  let current = distanceMeters > 0
    ? offsetPosition(start, angle, distanceMeters)
    : { lng: start.lng, lat: start.lat };

  for (let attempt = 0; attempt < 100; attempt++) {
    if (isAreaClear(current.lng, current.lat)) {
      return current;
    }
    current = offsetPosition(current, angle, 200);
  }

  return current;
}

function relocatePlayerToSafePosition(distanceMeters = 0) {
  if (!playerMarker) {
    return;
  }

  const safe = findSafePosition(playerMarker.getLngLat(), distanceMeters);
  playerMarker.setLngLat([safe.lng, safe.lat]);
  debugLog('player', 'Spielfigur neu positioniert', {
    longitude: safe.lng,
    latitude: safe.lat,
    distanceMeters
  });
  isInsideBuilding = false;
  activeBuilding = null;
  updateLeaveBuildingButton();
  if (map) {
    map.flyTo({ center: [safe.lng, safe.lat], zoom: 14 });
  }
  renderDebugValues();
}

function renderInventory() {
  ui.inventoryFood.textContent = inventory.food;
  ui.inventoryWeapon.textContent = inventory.weapon;
  ui.movementUnits.textContent = `${movementUnits}/${MOVEMENT_UNITS_PER_FOOD}`;
  renderDebugValues();
}

function updateLeaveBuildingButton() {
  ui.leaveBuildingButton.disabled = !isInsideBuilding;
}

async function persistInventory() {
  if (!currentUser) {
    return;
  }

  try {
    await setDoc(
      doc(db, 'users', currentUser.uid, 'inventory', 'game'),
      { ...inventory, movementUnits },
      { merge: true }
    );
  } catch (error) {
    setStatus(`Inventar-Fehler: ${error.message}`, true);
  }
}

function registerMovement(units) {
  const result = consumeMovementUnits({ food: inventory.food, movementUnits }, units);
  inventory.food = result.food;
  movementUnits = result.movementUnits;
  renderInventory();
  debugLog('game', `Wegeneinheiten: +${units}`, {
    movementUnits,
    food: inventory.food,
    foodConsumed: result.foodConsumed,
    foodShortage: result.foodShortage
  });
  void persistInventory();
  return result;
}

function movementNotice(result) {
  if (!result) {
    return '';
  }
  if (result.foodShortage) {
    return ' Keine Nahrung mehr vorhanden.';
  }
  if (result.foodConsumed > 0) {
    return ' Eine Einheit Nahrung wurde verbraucht.';
  }
  return '';
}

async function loadInventory() {
  if (!currentUser) {
    return;
  }

  try {
    const inventoryRef = doc(db, 'users', currentUser.uid, 'inventory', 'game');
    const snapshot = await getDoc(inventoryRef);

    if (snapshot.exists()) {
      inventory = {
        food: snapshot.data().food || 0,
        weapon: snapshot.data().weapon || 0
      };
      movementUnits = snapshot.data().movementUnits || 0;
    } else {
      inventory = { food: 0, weapon: 0 };
      movementUnits = 0;
      await setDoc(inventoryRef, { ...inventory, movementUnits });
    }

    renderInventory();
    debugLog('inventory', 'Inventar geladen', { ...inventory, movementUnits });
  } catch (error) {
    setStatus(`Inventar-Fehler: ${error.message}`, true);
  }
}

async function addInventoryItem(type) {
  inventory[type] += 1;
  renderInventory();
  await persistInventory();
}

async function saveGame(slot) {
  if (!currentUser || !playerMarker) {
    return;
  }

  const position = playerMarker.getLngLat();

  try {
    await setDoc(doc(db, 'users', currentUser.uid, 'saves', slot), {
      longitude: position.lng,
      latitude: position.lat,
      food: inventory.food,
      weapon: inventory.weapon,
      movementUnits,
      savedAt: serverTimestamp()
    });
    debugLog('save', `Slot ${slot} gespeichert`, {
      slot,
      longitude: position.lng,
      latitude: position.lat,
      food: inventory.food,
      weapon: inventory.weapon,
      movementUnits
    });
    setStatus(`Slot ${slot} gespeichert.`);
  } catch (error) {
    setStatus(`Speichern fehlgeschlagen: ${error.message}`, true);
  }
}

async function loadGame(slot) {
  if (!currentUser) {
    return false;
  }

  try {
    const snapshot = await getDoc(doc(db, 'users', currentUser.uid, 'saves', slot));
    if (!snapshot.exists()) {
      setStatus(`Slot ${slot} ist leer.`, true);
      return false;
    }

    const data = snapshot.data();
    lastLoadedSaveSlot = slot;
    debugLog('load', `Slot ${slot} geladen`, {
      slot,
      longitude: data.longitude,
      latitude: data.latitude,
      food: data.food || 0,
      weapon: data.weapon || 0,
      movementUnits: data.movementUnits || 0
    });
    inventory = {
      food: data.food || 0,
      weapon: data.weapon || 0
    };
    movementUnits = data.movementUnits || 0;
    renderInventory();
    if (ui.combatDialog.open) {
      ui.combatDialog.close();
    }
    pendingHostileBuilding = null;

    if (playerMarker) {
      playerMarker.setLngLat([data.longitude, data.latitude]);
      map.flyTo({ center: [data.longitude, data.latitude], zoom: 14 });
    }

    isInsideBuilding = false;
    activeBuilding = null;
    updateLeaveBuildingButton();
    await setDoc(doc(db, 'users', currentUser.uid, 'inventory', 'game'), {
      ...inventory,
      movementUnits
    });
    setStatus(`Slot ${slot} geladen.`);
    return true;
  } catch (error) {
    setStatus(`Laden fehlgeschlagen: ${error.message}`, true);
    return false;
  }
}

function closeCombatDialog() {
  if (ui.combatDialog.open) {
    ui.combatDialog.close();
  }
  pendingHostileBuilding = null;
}

function fleeFromHostileBuilding(previousMovement = null) {
  debugLog('combat', 'Flucht eingeleitet', { cost: FLEE_MOVEMENT_COST });
  const result = registerMovement(FLEE_MOVEMENT_COST);
  closeCombatDialog();
  relocatePlayerToSafePosition();
  setStatus(
    `Du fliehst. ${FLEE_MOVEMENT_COST} Wegeneinheiten verbraucht.` +
    `${movementNotice(previousMovement)}${movementNotice(result)}`
  );
}

function handleHostileEncounter(building, movementResult) {
  isInsideBuilding = false;
  activeBuilding = building;
  updateLeaveBuildingButton();

  if (inventory.weapon > 0) {
    pendingHostileBuilding = building;
    if (!ui.combatDialog.open) {
      ui.combatDialog.showModal();
    }
    setStatus(`Feindliche Bewohner! Kämpfen oder fliehen?${movementNotice(movementResult)}`);
    return;
  }

  fleeFromHostileBuilding(movementResult);
}

async function resolveBuildingEntry(building, movementResult = null) {
  const outcome = selectBuildingOutcome(Math.random() * 100);
  debugLog('building', `Gebäude-Ereignis: ${outcome.id}`, {
    longitude: building.lng,
    latitude: building.lat
  });
  activeBuilding = building;

  if (outcome.id === 'hostile') {
    handleHostileEncounter(building, movementResult);
    return;
  }

  if (outcome.id === 'locked') {
    isInsideBuilding = false;
    activeBuilding = null;
    updateLeaveBuildingButton();
    if (building?.safe && playerMarker) {
      playerMarker.setLngLat([building.safe.lng, building.safe.lat]);
    }
    setStatus(`Das Gebäude ist verschlossen.${movementNotice(movementResult)}`);
    return;
  }

  isInsideBuilding = true;
  updateLeaveBuildingButton();

  if (outcome.id === 'food') {
    await addInventoryItem('food');
    setStatus(`Du findest Nahrung.${movementNotice(movementResult)}`);
    return;
  }

  if (outcome.id === 'weapon') {
    await addInventoryItem('weapon');
    setStatus(`Du findest eine Waffe.${movementNotice(movementResult)}`);
    return;
  }

  setStatus(`${outcome.label}.${movementNotice(movementResult)}`);
}

function handleMapClick(event) {
  if (!currentUser) {
    return;
  }

  if (movementFrame) {
    cancelAnimationFrame(movementFrame);
    movementFrame = null;
  }

  ui.menuPanel.classList.add('hidden');
  const destination = { lng: event.lngLat.lng, lat: event.lngLat.lat };
  debugLog('map', 'Kartenklick', { longitude: destination.lng, latitude: destination.lat });

  if (placementMode) {
    placementMode = false;
    setStatus('');
    openLocationDialog(null, destination);
    return;
  }

  ensurePlayerMarker();
  if (!playerMarker) {
    return;
  }

  if (isInsideBuilding) {
    const result = registerMovement(1);
    relocatePlayerToSafePosition();
    activeBuilding = null;
    setStatus(`Du verlässt das Gebäude.${movementNotice(result)}`);
    return;
  }

  const start = playerMarker.getLngLat();
  const buildingIndex = createFeatureIndex(getBuildingFeatures());
  const destinationBlocked = featureIndexContainsPoint(
    buildingIndex,
    destination.lng,
    destination.lat
  );

  if (destinationBlocked) {
    pendingBuilding = { ...destination, safe: start };
    if (!ui.buildingDialog.open) {
      ui.buildingDialog.showModal();
    }
    return;
  }

  const path = findPathAroundObstacles(
    start,
    destination,
    (lng, lat) => featureIndexContainsPoint(buildingIndex, lng, lat)
  );

  if (!path) {
    debugLog('path', 'Kein Weg gefunden');
    setStatus('Kein Weg um die Gebäude gefunden.', true);
    return;
  }

  debugLog('path', 'Weg berechnet', { waypoints: path.length });
  setStatus('Spielfigur sucht einen Weg …');
  movePlayerAlongPath(path, () => {
    const result = registerMovement(1);
    setStatus(`Du bist angekommen.${movementNotice(result)}`);
  });
}

function openLocationDialog(location = null, position = null) {
  editingId = location?.id ?? null;
  ui.dialogTitle.textContent = location ? 'Ort bearbeiten' : 'Ort hinzufügen';
  ui.locationName.value = location?.name ?? '';
  ui.locationNote.value = location?.note ?? '';
  ui.locationLatitude.value = location?.latitude ?? position?.lat ?? '';
  ui.locationLongitude.value = location?.longitude ?? position?.lng ?? '';
  ui.formError.textContent = '';
  clearDraftMarker();

  if (!location && position && map) {
    draftMarker = new window.maplibregl.Marker({ draggable: true })
      .setLngLat([position.lng, position.lat])
      .addTo(map);
    draftMarker.on('dragend', () => {
      const nextPosition = draftMarker.getLngLat();
      ui.locationLatitude.value = nextPosition.lat;
      ui.locationLongitude.value = nextPosition.lng;
    });
  }

  if (!ui.locationDialog.open) {
    ui.locationDialog.showModal();
  }
}

async function focusLocation(location) {
  await ensureMap();
  if (!map) {
    return;
  }

  map.flyTo({
    center: [location.longitude, location.latitude],
    zoom: Math.max(map.getZoom(), 12)
  });
}

async function handleMarkerDrag(id, marker) {
  if (!currentUser) {
    return;
  }

  const position = marker.getLngLat();
  setStatus('Position wird gespeichert …');

  try {
    await setDoc(
      doc(db, 'users', currentUser.uid, 'locations', id),
      { latitude: position.lat, longitude: position.lng, updatedAt: serverTimestamp() },
      { merge: true }
    );
    setStatus('Position gespeichert.');
  } catch (error) {
    setStatus(`Fehler: ${error.message}`, true);
  }
}

function syncMarkers() {
  if (!map || !window.maplibregl) {
    return;
  }

  const visibleIds = new Set(locations.map((location) => location.id));
  for (const [id, marker] of markers) {
    if (!visibleIds.has(id)) {
      marker.remove();
      markers.delete(id);
    }
  }

  for (const location of locations) {
    let marker = markers.get(location.id);
    if (!marker) {
      marker = new window.maplibregl.Marker({ draggable: true })
        .setLngLat([location.longitude, location.latitude])
        .addTo(map);
      marker.on('click', (event) => {
        event.originalEvent?.stopPropagation();
        const currentLocation = locations.find((item) => item.id === location.id);
        if (currentLocation) {
          openLocationDialog(currentLocation);
        }
      });
      marker.on('dragend', () => handleMarkerDrag(location.id, marker));
      markers.set(location.id, marker);
    } else {
      marker.setLngLat([location.longitude, location.latitude]);
    }
  }
}

function renderLocations() {
  const sortedLocations = sortLocations(locations);
  ui.locationList.replaceChildren();
  ui.emptyListText.classList.toggle('hidden', sortedLocations.length > 0);

  for (const location of sortedLocations) {
    const item = document.createElement('li');
    item.className = 'location-item';

    const nameButton = document.createElement('button');
    nameButton.type = 'button';
    nameButton.className = 'location-name';
    nameButton.textContent = location.name;
    nameButton.addEventListener('click', () => focusLocation(location));

    const note = document.createElement('p');
    note.className = 'location-note';
    note.textContent = location.note || 'Keine Notiz';

    const coordinates = document.createElement('p');
    coordinates.className = 'location-coordinates';
    coordinates.textContent = `${location.latitude}, ${location.longitude}`;

    const actions = document.createElement('div');
    actions.className = 'location-actions';

    const editButton = document.createElement('button');
    editButton.type = 'button';
    editButton.className = 'secondary';
    editButton.textContent = 'Bearbeiten';
    editButton.addEventListener('click', () => openLocationDialog(location));

    const deleteButton = document.createElement('button');
    deleteButton.type = 'button';
    deleteButton.textContent = 'Löschen';
    deleteButton.addEventListener('click', () => deleteLocation(location));

    actions.append(editButton, deleteButton);
    item.append(nameButton, note, coordinates, actions);
    ui.locationList.append(item);
  }

  syncMarkers();
}

async function deleteLocation(location) {
  if (!currentUser || !window.confirm(`Ort „${location.name}“ löschen?`)) {
    return;
  }

  try {
    await deleteDoc(doc(db, 'users', currentUser.uid, 'locations', location.id));
    setStatus('Ort gelöscht.');
  } catch (error) {
    setStatus(`Fehler: ${error.message}`, true);
  }
}

function subscribeToLocations() {
  if (unsubscribeLocations) {
    unsubscribeLocations();
  }

  const locationsCollection = collection(db, 'users', currentUser.uid, 'locations');
  unsubscribeLocations = onSnapshot(
    locationsCollection,
    (snapshot) => {
      locations = snapshot.docs.map((documentSnapshot) => ({
        id: documentSnapshot.id,
        ...documentSnapshot.data()
      }));
      renderLocations();
    },
    (error) => setStatus(`Firestore-Fehler: ${error.message}`, true)
  );
}

function clearLocations() {
  locations = [];
  for (const marker of markers.values()) {
    marker.remove();
  }
  markers.clear();
  ui.locationList.replaceChildren();
  ui.emptyListText.classList.remove('hidden');
}

function handleAuthStateChanged(user) {
  if (user && !isAllowedUser(user)) {
    ui.loginStatus.textContent = 'Zugriff nicht erlaubt. Bitte mit dem freigegebenen Google-Konto anmelden.';
    signOut(auth).catch(() => {});
    user = null;
  }

  currentUser = user;
  debugLog('auth', user ? `Angemeldet: ${user.email}` : 'Abgemeldet');

  if (user) {
    ui.loginStatus.textContent = '';
    ui.loginView.classList.add('hidden');
    ui.appView.classList.remove('hidden');
    ui.userEmail.textContent = user.email || user.uid;
    ensureMap();
    subscribeToLocations();
    loadInventory();
    return;
  }

  if (unsubscribeLocations) {
    unsubscribeLocations();
    unsubscribeLocations = null;
  }
  clearLocations();
  inventory = { food: 0, weapon: 0 };
  movementUnits = 0;
  lastLoadedSaveSlot = null;
  closeCombatDialog();
  renderInventory();
  isInsideBuilding = false;
  activeBuilding = null;
  gameStartInitialized = false;
  updateLeaveBuildingButton();
  if (movementFrame) {
    cancelAnimationFrame(movementFrame);
    movementFrame = null;
  }
  setStatus('');
  renderDebugValues();
  ui.appView.classList.add('hidden');
  ui.loginView.classList.remove('hidden');
}

ui.loginButton.addEventListener('click', async () => {
  if (!auth) {
    return;
  }

  ui.loginButton.disabled = true;
  try {
    await signInWithPopup(auth, new GoogleAuthProvider());
  } catch (error) {
    debugLog('auth', `Anmeldung fehlgeschlagen: ${error.message}`);
    ui.loginStatus.textContent = `Anmeldung fehlgeschlagen: ${error.message}`;
  } finally {
    ui.loginButton.disabled = false;
  }
});

ui.logoutButton.addEventListener('click', async () => {
  if (auth) {
    await signOut(auth);
  }
});

ui.addLocationButton.addEventListener('click', () => {
  if (!currentUser || !map) {
    return;
  }

  if (movementFrame) {
    cancelAnimationFrame(movementFrame);
    movementFrame = null;
  }
  clearDraftMarker();
  ui.menuPanel.classList.add('hidden');
  placementMode = true;
  setStatus('Klicke auf die Karte, um die Position des neuen Ortes zu wählen.');
});

ui.cancelDialogButton.addEventListener('click', () => ui.locationDialog.close());

ui.locationDialog.addEventListener('close', () => {
  editingId = null;
  placementMode = false;
  clearDraftMarker();
});

ui.buildingEnterButton.addEventListener('click', () => {
  if (!pendingBuilding) {
    return;
  }

  const building = pendingBuilding;
  activeBuilding = building;
  const destination = { lng: building.lng, lat: building.lat };
  ui.buildingDialog.close();
  setStatus('Spielfigur bewegt sich …');
  movePlayerTo(destination, async () => {
    const result = registerMovement(1);
    await resolveBuildingEntry(building, result);
  });
});

ui.buildingCancelButton.addEventListener('click', () => {
  ui.buildingDialog.close();
  setStatus('Du betrittst das Gebäude nicht.');
});

ui.buildingDialog.addEventListener('close', () => {
  pendingBuilding = null;
});

ui.fightButton.addEventListener('click', () => {
  const building = pendingHostileBuilding;
  if (!building || inventory.weapon < 1) {
    return;
  }

  const roll = rollCombatDice();
  const won = isCombatWon(roll);
  debugLog('combat', `Kampfwürfel: ${roll}`, { won });
  closeCombatDialog();

  if (won) {
    isInsideBuilding = true;
    activeBuilding = building;
    updateLeaveBuildingButton();
    setStatus(`Würfel: ${roll}. Du gewinnst den Kampf. Das Gebäude kann verlassen werden.`);
    return;
  }

  inventory = reduceInventory(inventory);
  renderInventory();
  debugLog('combat', 'Inventar nach Niederlage reduziert', { ...inventory });
  void persistInventory();
  relocatePlayerToSafePosition(5000);
  setStatus(
    `Würfel: ${roll}. Du verlierst den Kampf. ` +
    'Du wirst zufällig 5 km entfernt und verlierst 50 % deines Inventars.'
  );
});

ui.fleeButton.addEventListener('click', () => {
  if (!pendingHostileBuilding) {
    return;
  }
  fleeFromHostileBuilding();
});

ui.combatDialog.addEventListener('cancel', (event) => {
  event.preventDefault();
  debugLog('combat', 'Kampfdialog nicht mit Escape geschlossen');
});

ui.locationAllowButton.addEventListener('click', () => {
  debugLog('gps', 'Standortfreigabe im Dialog erlaubt');
  ui.locationPermissionDialog.close();
  requestGpsPosition();
});

ui.locationDenyButton.addEventListener('click', () => {
  gpsDebug.permission = 'denied';
  debugLog('gps', 'Standortfreigabe im Dialog verweigert');
  ui.locationPermissionDialog.close();
  setStatus('Standort nicht freigegeben. Starte in Berlin.');
});

ui.locationPermissionDialog.addEventListener('cancel', (event) => {
  event.preventDefault();
  gpsDebug.permission = 'denied';
  debugLog('gps', 'Standortfreigabe abgebrochen');
  ui.locationPermissionDialog.close();
  setStatus('Standort nicht freigegeben. Starte in Berlin.');
});

ui.menuButton.addEventListener('click', () => {
  ui.menuPanel.classList.toggle('hidden');
  debugLog('menu', ui.menuPanel.classList.contains('hidden') ? 'Menü geschlossen' : 'Menü geöffnet');
});
ui.menuCloseButton.addEventListener('click', () => {
  ui.menuPanel.classList.add('hidden');
  debugLog('menu', 'Menü geschlossen');
});

ui.debugButton.addEventListener('click', () => {
  setDebugPanelOpen(ui.debugPanel.classList.contains('hidden'));
});
ui.debugCloseButton.addEventListener('click', () => setDebugPanelOpen(false));
ui.debugGpsButton.addEventListener('click', requestGpsPosition);
ui.debugClearButton.addEventListener('click', () => {
  debugEvents.length = 0;
  renderDebugLog();
  renderDebugValues();
});

ui.leaveBuildingButton.addEventListener('click', () => {
  if (!isInsideBuilding) {
    return;
  }

  const result = registerMovement(1);
  relocatePlayerToSafePosition();
  activeBuilding = null;
  setStatus(`Du verlässt das Gebäude.${movementNotice(result)}`);
});

ui.saveSlot1Button.addEventListener('click', () => saveGame('1'));
ui.saveSlot2Button.addEventListener('click', () => saveGame('2'));
ui.loadSlot1Button.addEventListener('click', () => loadGame('1'));
ui.loadSlot2Button.addEventListener('click', () => loadGame('2'));

ui.locationForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!currentUser) {
    return;
  }

  const id = editingId;
  try {
    const data = normalizeLocationInput({
      name: ui.locationName.value,
      note: ui.locationNote.value,
      latitude: ui.locationLatitude.value,
      longitude: ui.locationLongitude.value
    });

    setStatus('Ort wird gespeichert …');
    if (id) {
      await setDoc(
        doc(db, 'users', currentUser.uid, 'locations', id),
        { ...data, updatedAt: serverTimestamp() },
        { merge: true }
      );
    } else {
      await addDoc(collection(db, 'users', currentUser.uid, 'locations'), {
        ...data,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });
    }

    ui.locationDialog.close();
    setStatus('Ort gespeichert.');
  } catch (error) {
    debugLog('location', `Ort konnte nicht gespeichert werden: ${error.message}`);
    ui.formError.textContent = error.message;
  }
});

window.addEventListener('error', (event) => {
  debugLog('error', event.message || 'Unbekannter JavaScript-Fehler');
});
window.addEventListener('unhandledrejection', (event) => {
  const message = event.reason?.message || String(event.reason || 'Unbekannter Promise-Fehler');
  debugLog('error', message);
});
void refreshGeolocationPermission();

const firebaseConfig = window.FIREBASE_CONFIG;
if (!isFirebaseConfigValid(firebaseConfig)) {
  debugLog('auth', 'Firebase-Konfiguration fehlt oder ist unvollständig');
  ui.loginStatus.textContent = 'Firebase-Konfiguration fehlt oder ist unvollständig. Bitte die Schritte in README.md befolgen.';
} else {
  const app = initializeApp(firebaseConfig);
  auth = getAuth(app);
  db = getFirestore(app);
  ui.loginButton.disabled = false;
  ui.loginStatus.textContent = '';
  onAuthStateChanged(auth, handleAuthStateChanged);
}
