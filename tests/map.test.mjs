import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync(new URL('../app.mjs', import.meta.url), 'utf8');

test('verwendet beschriftungsfreie Kacheln ohne API-Key', () => {
  assert.match(app, /tile\.mierune\.co\.jp\/mierune_mono/);
  assert.doesNotMatch(app, /basemaps\.cartocdn\.com/);
});

test('enthält keine Karten-Tooltips', () => {
  assert.doesNotMatch(app, /bindTooltip|setTooltipContent|openTooltip/);
});
