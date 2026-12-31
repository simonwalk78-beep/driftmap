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

export function getGeolocationErrorMessage(error) {
  if (error?.code === 1) {
    return 'Standortfreigabe verweigert. Erlaube den Standortzugriff in den Browser-Einstellungen und versuche es erneut.';
  }
  if (error?.code === 2) {
    return 'GPS-Position nicht verfügbar. Prüfe GPS-Empfang und sichere Verbindung.';
  }
  if (error?.code === 3) {
    return 'GPS-Zeitüberschreitung. Prüfe den GPS-Empfang und versuche es erneut.';
  }
  return error?.message ? `GPS-Fehler: ${error.message}` : 'Unbekannter GPS-Fehler.';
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

export const BUILDING_OUTCOMES = [
  { id: 'food', label: 'Nahrung gefunden', probability: 17.39 },
  { id: 'weapon', label: 'Waffe gefunden', probability: 4.35 },
  { id: 'nothing', label: 'Nichts gefunden', probability: 43.48 },
  { id: 'friendly', label: 'Bewohnt und freundlich', probability: 8.7 },
  { id: 'hostile', label: 'Bewohnt und feindlich', probability: 4.35 },
  { id: 'locked', label: 'Verschlossen', probability: 21.73 }
];

export function selectBuildingOutcome(roll) {
  let cumulative = 0;

  for (const outcome of BUILDING_OUTCOMES) {
    cumulative += outcome.probability;
    if (roll < cumulative) {
      return outcome;
    }
  }

  return BUILDING_OUTCOMES[BUILDING_OUTCOMES.length - 1];
}

export const MOVEMENT_UNITS_PER_FOOD = 20;
export const FLEE_MOVEMENT_COST = 5;

export function consumeMovementUnits(state, units) {
  const food = Math.max(0, Number(state.food) || 0);
  const movementUnits = Math.max(0, Number(state.movementUnits) || 0);
  const totalUnits = movementUnits + units;
  const requiredFood = Math.floor(totalUnits / MOVEMENT_UNITS_PER_FOOD);
  const foodConsumed = Math.min(food, requiredFood);

  return {
    food: food - foodConsumed,
    movementUnits: totalUnits % MOVEMENT_UNITS_PER_FOOD,
    foodConsumed,
    foodShortage: requiredFood > food
  };
}

export function reduceInventory(inventory) {
  return {
    ...inventory,
    food: Math.floor(Math.max(0, Number(inventory.food) || 0) / 2),
    weapon: Math.floor(Math.max(0, Number(inventory.weapon) || 0) / 2)
  };
}

export function rollCombatDice(random = Math.random) {
  return Math.min(6, Math.floor(random() * 6) + 1);
}

export function isCombatWon(roll) {
  return roll >= 4;
}

export function pointInRing(point, ring) {
  const [lng, lat] = point;
  let inside = false;

  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    const intersects = ((yi > lat) !== (yj > lat)) &&
      (lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi);

    if (intersects) {
      inside = !inside;
    }
  }

  return inside;
}

export function pointInPolygon(point, polygon) {
  if (!polygon?.length || !pointInRing(point, polygon[0])) {
    return false;
  }

  return !polygon.slice(1).some((ring) => pointInRing(point, ring));
}

export function featureContainsPoint(feature, lng, lat) {
  const geometry = feature?.geometry;
  if (!geometry) {
    return false;
  }

  const point = [lng, lat];
  if (geometry.type === 'Polygon') {
    return pointInPolygon(point, geometry.coordinates);
  }

  if (geometry.type === 'MultiPolygon') {
    return geometry.coordinates.some((polygon) => pointInPolygon(point, polygon));
  }

  return false;
}

export function findPathAroundObstacles(start, destination, isBlocked, options = {}) {
  const maxCells = options.maxCells ?? 40;
  const minCellSize = options.minCellSize ?? 0.0002;
  const distance = Math.max(
    Math.abs(destination.lng - start.lng),
    Math.abs(destination.lat - start.lat)
  );
  const cellSize = Math.max(distance / maxCells, minCellSize);
  const padding = cellSize * 2;
  const minLng = Math.min(start.lng, destination.lng) - padding;
  const maxLng = Math.max(start.lng, destination.lng) + padding;
  const minLat = Math.min(start.lat, destination.lat) - padding;
  const maxLat = Math.max(start.lat, destination.lat) + padding;
  const cols = Math.max(1, Math.ceil((maxLng - minLng) / cellSize));
  const rows = Math.max(1, Math.ceil((maxLat - minLat) / cellSize));

  if (cols * rows > 10000) {
    return null;
  }

  const key = (row, col) => `${row},${col}`;
  const inBounds = (row, col) => row >= 0 && row < rows && col >= 0 && col < cols;
  const position = (row, col) => ({
    lng: minLng + (col + 0.5) * cellSize,
    lat: minLat + (row + 0.5) * cellSize
  });
  const blocked = (row, col) => {
    if (!inBounds(row, col)) {
      return true;
    }
    const pos = position(row, col);
    return isBlocked(pos.lng, pos.lat);
  };
  const nearest = (pos) => ({
    row: Math.max(0, Math.min(rows - 1, Math.floor((pos.lat - minLat) / cellSize))),
    col: Math.max(0, Math.min(cols - 1, Math.floor((pos.lng - minLng) / cellSize)))
  });
  const nearestFree = (pos) => {
    const base = nearest(pos);

    for (let radius = 0; radius <= 4; radius++) {
      for (let dr = -radius; dr <= radius; dr++) {
        for (let dc = -radius; dc <= radius; dc++) {
          if (Math.max(Math.abs(dr), Math.abs(dc)) !== radius) {
            continue;
          }
          const row = base.row + dr;
          const col = base.col + dc;
          if (inBounds(row, col) && !blocked(row, col)) {
            return { row, col };
          }
        }
      }
    }

    return null;
  };
  const startNode = nearestFree(start);
  const goalNode = nearestFree(destination);

  if (!startNode || !goalNode) {
    return null;
  }

  const heuristic = (node) => {
    const pos = position(node.row, node.col);
    return Math.hypot(pos.lng - destination.lng, pos.lat - destination.lat);
  };
  const distanceBetween = (a, b) => {
    const posA = position(a.row, a.col);
    const posB = position(b.row, b.col);
    return Math.hypot(posA.lng - posB.lng, posA.lat - posB.lat);
  };
  const directions = [
    [-1, -1], [-1, 0], [-1, 1],
    [0, -1], [0, 1],
    [1, -1], [1, 0], [1, 1]
  ];
  const open = [{ ...startNode, g: 0, f: heuristic(startNode) }];
  const cameFrom = new Map();
  const gScore = new Map([[key(startNode.row, startNode.col), 0]]);
  const closed = new Set();

  while (open.length) {
    open.sort((a, b) => a.f - b.f);
    const current = open.shift();
    const currentKey = key(current.row, current.col);

    if (closed.has(currentKey)) {
      continue;
    }
    closed.add(currentKey);

    if (current.row === goalNode.row && current.col === goalNode.col) {
      const path = [];
      let cursor = currentKey;

      while (cursor) {
        const [row, col] = cursor.split(',').map(Number);
        path.push(position(row, col));
        cursor = cameFrom.get(cursor);
      }

      path.reverse();
      return [start, ...path, destination];
    }

    for (const [dr, dc] of directions) {
      const row = current.row + dr;
      const col = current.col + dc;

      if (!inBounds(row, col) || blocked(row, col)) {
        continue;
      }

      if (dr !== 0 && dc !== 0 &&
        (blocked(current.row + dr, current.col) || blocked(current.row, current.col + dc))) {
        continue;
      }

      const neighborKey = key(row, col);
      if (closed.has(neighborKey)) {
        continue;
      }

      const tentativeG = gScore.get(currentKey) + distanceBetween(current, { row, col });
      if (tentativeG < (gScore.get(neighborKey) ?? Infinity)) {
        cameFrom.set(neighborKey, currentKey);
        gScore.set(neighborKey, tentativeG);
        open.push({ row, col, g: tentativeG, f: tentativeG + heuristic({ row, col }) });
      }
    }
  }

  return null;
}
