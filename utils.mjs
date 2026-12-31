const REQUIRED_CONFIG_KEYS = ['apiKey', 'authDomain', 'projectId', 'appId'];

export const ALLOWED_EMAIL = 'simon.walk78@gmail.com';

export function isAllowedUser(user) {
  return Boolean(
    user?.emailVerified &&
    String(user?.email || '').trim().toLowerCase() === ALLOWED_EMAIL
  );
}

export function isFirebaseConfigValid(config) {
  if (!config || typeof config !== 'object') {
    return false;
  }

  return REQUIRED_CONFIG_KEYS.every((key) => {
    const value = config[key];
    return typeof value === 'string' && value.trim() !== '' && !value.startsWith('YOUR_');
  });
}

export function normalizeLocationInput(input) {
  const name = String(input.name ?? '').trim();
  const note = String(input.note ?? '').trim();
  const latitudeValue = String(input.latitude ?? '').trim();
  const longitudeValue = String(input.longitude ?? '').trim();

  if (!name) {
    throw new Error('Bitte einen Namen für den Ort eingeben.');
  }

  if (!latitudeValue || !longitudeValue) {
    throw new Error('Bitte eine Position auf der Karte wählen.');
  }

  const latitude = Number(latitudeValue);
  const longitude = Number(longitudeValue);

  if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90) {
    throw new Error('Der Breitengrad muss zwischen -90 und 90 liegen.');
  }

  if (!Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
    throw new Error('Der Längengrad muss zwischen -180 und 180 liegen.');
  }

  return { name, note, latitude, longitude };
}

export function sortLocations(locations) {
  return [...locations].sort((a, b) =>
    String(a.name ?? '').localeCompare(String(b.name ?? ''), 'de', { sensitivity: 'base' })
  );
}

export function findBuildingOnPath(start, destination, isBuilding, steps = 20) {
  let safe = { lng: start.lng, lat: start.lat };

  for (let i = 1; i <= steps; i++) {
    const progress = i / steps;
    const lng = start.lng + (destination.lng - start.lng) * progress;
    const lat = start.lat + (destination.lat - start.lat) * progress;

    if (isBuilding(lng, lat)) {
      return { building: { lng, lat }, safe };
    }

    safe = { lng, lat };
  }

  return null;
}
