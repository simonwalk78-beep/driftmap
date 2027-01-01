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

export function createFeatureIndex(features, cellSize = 0.001) {
  const size = Math.max(0.000001, cellSize);
  const cells = new Map();
  const large = [];

  for (const feature of features || []) {
    const geometry = feature?.geometry;
    if (!geometry) {
      continue;
    }

    const polygons = geometry.type === 'Polygon'
      ? [geometry.coordinates]
      : geometry.type === 'MultiPolygon'
        ? geometry.coordinates
        : null;
    if (!polygons?.length) {
      continue;
    }

    let minLng = Infinity;
    let maxLng = -Infinity;
    let minLat = Infinity;
    let maxLat = -Infinity;
    for (const polygon of polygons) {
      for (const ring of polygon) {
        for (const [lng, lat] of ring) {
          minLng = Math.min(minLng, lng);
          maxLng = Math.max(maxLng, lng);
          minLat = Math.min(minLat, lat);
          maxLat = Math.max(maxLat, lat);
        }
      }
    }

    if (![minLng, maxLng, minLat, maxLat].every(Number.isFinite)) {
      continue;
    }

    const item = { polygons, minLng, maxLng, minLat, maxLat };
    const minCellLng = Math.floor(minLng / size);
    const maxCellLng = Math.floor(maxLng / size);
    const minCellLat = Math.floor(minLat / size);
    const maxCellLat = Math.floor(maxLat / size);
    const cellCount = (maxCellLng - minCellLng + 1) * (maxCellLat - minCellLat + 1);

    if (!Number.isFinite(cellCount) || cellCount > 64) {
      large.push(item);
      continue;
    }

    for (let cellLng = minCellLng; cellLng <= maxCellLng; cellLng++) {
      for (let cellLat = minCellLat; cellLat <= maxCellLat; cellLat++) {
        const key = `${cellLng},${cellLat}`;
        if (!cells.has(key)) {
          cells.set(key, []);
        }
        cells.get(key).push(item);
      }
    }
  }

  return { cellSize: size, cells, large };
}

function featureIndexItemContainsPoint(item, lng, lat) {
  if (lng < item.minLng || lng > item.maxLng || lat < item.minLat || lat > item.maxLat) {
    return false;
  }
  const point = [lng, lat];
  return item.polygons.some((polygon) => pointInPolygon(point, polygon));
}

export function featureIndexContainsPoint(index, lng, lat) {
  if (!index?.cells) {
    return false;
  }

  const cellKey = `${Math.floor(lng / index.cellSize)},${Math.floor(lat / index.cellSize)}`;
  if (index.large.some((item) => featureIndexItemContainsPoint(item, lng, lat))) {
    return true;
  }
  return (index.cells.get(cellKey) || [])
    .some((item) => featureIndexItemContainsPoint(item, lng, lat));
}

function heapPush(heap, value) {
  let index = heap.length;
  heap.push(value);

  while (index > 0) {
    const parent = Math.floor((index - 1) / 2);
    if (heap[parent].f <= value.f) {
      break;
    }
    heap[index] = heap[parent];
    index = parent;
  }
  heap[index] = value;
}

function heapPop(heap) {
  const first = heap[0];
  const last = heap.pop();
  if (!heap.length || !last) {
    return first;
  }

  let index = 0;
  while (true) {
    const left = index * 2 + 1;
    if (left >= heap.length) {
      break;
    }
    const right = left + 1;
    const child = right < heap.length && heap[right].f < heap[left].f ? right : left;
    if (heap[child].f >= last.f) {
      break;
    }
    heap[index] = heap[child];
    index = child;
  }
  heap[index] = last;
  return first;
}

function hasClearLine(start, end, isBlocked, cellSize) {
  const distance = Math.hypot(end.lng - start.lng, end.lat - start.lat);
  const steps = Math.max(1, Math.ceil(distance / (cellSize / 2)));
  if (steps > 64) {
    return false;
  }

  for (let step = 1; step < steps; step++) {
    const progress = step / steps;
    const lng = start.lng + (end.lng - start.lng) * progress;
    const lat = start.lat + (end.lat - start.lat) * progress;
    if (isBlocked(lng, lat)) {
      return false;
    }
  }
  return !isBlocked(end.lng, end.lat);
}

function simplifyPath(path, isBlocked, cellSize) {
  if (path.length <= 2) {
    return path;
  }

  const simplified = [path[0]];
  let anchor = 0;
  while (anchor < path.length - 1) {
    const maxNext = Math.min(path.length - 1, anchor + 12);
    let next = maxNext;
    for (; next > anchor + 1; next--) {
      if (hasClearLine(path[anchor], path[next], isBlocked, cellSize)) {
        break;
      }
    }
    simplified.push(path[next]);
    anchor = next;
  }
  return simplified;
}

export function findPathAroundObstacles(start, destination, isBlocked, options = {}) {
  const maxCells = Math.max(1, options.maxCells ?? 80);
  const minCellSize = Math.max(0.000001, options.minCellSize ?? 0.0001);
  const maxGridCells = Math.max(1, options.maxGridCells ?? 20000);
  const nearestRadius = Math.max(0, options.nearestRadius ?? 8);
  const distance = Math.max(
    Math.abs(destination.lng - start.lng),
    Math.abs(destination.lat - start.lat)
  );
  const cellSize = Math.max(distance / maxCells, minCellSize);
  const padding = Math.max(cellSize * 8, distance * 0.25);
  const minLng = Math.min(start.lng, destination.lng) - padding;
  const maxLng = Math.max(start.lng, destination.lng) + padding;
  const minLat = Math.min(start.lat, destination.lat) - padding;
  const maxLat = Math.max(start.lat, destination.lat) + padding;
  const cols = Math.max(1, Math.ceil((maxLng - minLng) / cellSize));
  const rows = Math.max(1, Math.ceil((maxLat - minLat) / cellSize));

  if (cols * rows > maxGridCells) {
    return null;
  }

  const key = (row, col) => `${row},${col}`;
  const inBounds = (row, col) => row >= 0 && row < rows && col >= 0 && col < cols;
  const positionCache = new Map();
  const position = (row, col) => {
    const cellKey = key(row, col);
    if (!positionCache.has(cellKey)) {
      positionCache.set(cellKey, {
        lng: minLng + (col + 0.5) * cellSize,
        lat: minLat + (row + 0.5) * cellSize
      });
    }
    return positionCache.get(cellKey);
  };
  const pointBlockedCache = new Map();
  const pointBlocked = (lng, lat) => {
    const pointKey = `${lng},${lat}`;
    if (!pointBlockedCache.has(pointKey)) {
      pointBlockedCache.set(pointKey, Boolean(isBlocked(lng, lat)));
    }
    return pointBlockedCache.get(pointKey);
  };
  const blocked = (row, col) => {
    if (!inBounds(row, col)) {
      return true;
    }
    const pos = position(row, col);
    return pointBlocked(pos.lng, pos.lat);
  };
  const nearest = (pos) => ({
    row: Math.max(0, Math.min(rows - 1, Math.floor((pos.lat - minLat) / cellSize))),
    col: Math.max(0, Math.min(cols - 1, Math.floor((pos.lng - minLng) / cellSize)))
  });
  const nearestFree = (pos) => {
    const base = nearest(pos);

    for (let radius = 0; radius <= nearestRadius; radius++) {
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
  const open = [];
  heapPush(open, { ...startNode, g: 0, f: heuristic(startNode) });
  const cameFrom = new Map();
  const gScore = new Map([[key(startNode.row, startNode.col), 0]]);
  const closed = new Set();

  while (open.length) {
    const current = heapPop(open);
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
      return simplifyPath([start, ...path, destination], pointBlocked, cellSize);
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

      const neighbor = { row, col };
      const tentativeG = gScore.get(currentKey) + distanceBetween(current, neighbor);
      if (tentativeG < (gScore.get(neighborKey) ?? Infinity)) {
        cameFrom.set(neighborKey, currentKey);
        gScore.set(neighborKey, tentativeG);
        heapPush(open, { row, col, g: tentativeG, f: tentativeG + heuristic(neighbor) });
      }
    }
  }

  return null;
}
