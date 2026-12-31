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
  getFirestore,
  onSnapshot,
  serverTimestamp,
  setDoc
} from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js';
import {
  findBuildingOnPath,
  isAllowedUser,
  isFirebaseConfigValid,
  normalizeLocationInput,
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
  buildingCancelButton: byId('buildingCancelButton')
};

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

function setStatus(message, isError = false) {
  ui.statusText.textContent = message;
  ui.statusText.classList.toggle('error', isError);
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
        ensurePlayerMarker();
        map.resize();
        syncMarkers();
      });
      map.on('error', (event) => {
        if (event?.error) {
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
  playerMarker = new window.maplibregl.Marker({ element })
    .setLngLat([13.405, 52.52])
    .addTo(map);
  setStatus('Klicke auf die Karte, um die Spielfigur zu bewegen.');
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

function isBuildingAt(lng, lat) {
  if (!map) {
    return false;
  }

  const point = map.project([lng, lat]);
  const features = map.queryRenderedFeatures(point);
  return features.some((feature) => feature.layer?.['source-layer'] === 'building');
}

function handleMapClick(event) {
  if (!currentUser) {
    return;
  }

  const destination = { lng: event.lngLat.lng, lat: event.lngLat.lat };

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

  const start = playerMarker.getLngLat();
  const hit = findBuildingOnPath(start, destination, isBuildingAt);

  if (hit) {
    playerMarker.setLngLat([hit.safe.lng, hit.safe.lat]);
    pendingBuilding = hit.building;
    if (!ui.buildingDialog.open) {
      ui.buildingDialog.showModal();
    }
    return;
  }

  setStatus('Spielfigur bewegt sich …');
  movePlayerTo(destination, () => setStatus('Du bist angekommen.'));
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

  if (user) {
    ui.loginStatus.textContent = '';
    ui.loginView.classList.add('hidden');
    ui.appView.classList.remove('hidden');
    ui.userEmail.textContent = user.email || user.uid;
    ensureMap();
    subscribeToLocations();
    return;
  }

  if (unsubscribeLocations) {
    unsubscribeLocations();
    unsubscribeLocations = null;
  }
  clearLocations();
  if (movementFrame) {
    cancelAnimationFrame(movementFrame);
    movementFrame = null;
  }
  setStatus('');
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

  const destination = pendingBuilding;
  ui.buildingDialog.close();
  setStatus('Spielfigur bewegt sich …');
  movePlayerTo(destination, () => setStatus('Du betrittst das Gebäude.'));
});

ui.buildingCancelButton.addEventListener('click', () => {
  ui.buildingDialog.close();
  setStatus('Du betrittst das Gebäude nicht.');
});

ui.buildingDialog.addEventListener('close', () => {
  pendingBuilding = null;
});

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
    ui.formError.textContent = error.message;
  }
});

const firebaseConfig = window.FIREBASE_CONFIG;
if (!isFirebaseConfigValid(firebaseConfig)) {
  ui.loginStatus.textContent = 'Firebase-Konfiguration fehlt oder ist unvollständig. Bitte die Schritte in README.md befolgen.';
} else {
  const app = initializeApp(firebaseConfig);
  auth = getAuth(app);
  db = getFirestore(app);
  ui.loginButton.disabled = false;
  ui.loginStatus.textContent = '';
  onAuthStateChanged(auth, handleAuthStateChanged);
}
