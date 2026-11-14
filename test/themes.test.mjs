import assert from 'node:assert/strict';
import test from 'node:test';
import { THEMES, DEFAULT_THEME, resolveTheme } from '../src/lib/themes.js';

function luminance(hex) {
  const channels = hex.match(/[a-f\d]{2}/gi).map((channel) => {
    const value = parseInt(channel, 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
}

function contrast(first, second) {
  const values = [luminance(first), luminance(second)].sort((a, b) => b - a);
  return (values[0] + 0.05) / (values[1] + 0.05);
}

test('theme registry provides twelve complete, uniquely identified palettes', () => {
  assert.equal(THEMES.length, 12);
  assert.equal(new Set(THEMES.map((theme) => theme.id)).size, THEMES.length);
  for (const theme of THEMES) {
    assert.ok(theme.name);
    assert.ok(['light', 'dark'].includes(theme.colorScheme));
    for (const token of [
      'background',
      'foreground',
      'muted',
      'surface',
      'border',
      'canvas',
      'canvasAccent',
      'grid',
      'accent',
      'onAccent',
    ]) {
      assert.match(theme[token], /^#[a-f\d]{6}$/i, `${theme.id}.${token}`);
    }
  }
  for (const id of ['new-year', 'winter', 'spring', 'summer', 'autumn']) {
    assert.ok(resolveTheme(id).decoration, `${id} needs seasonal decoration`);
  }
});

test('every palette keeps interface labels, buttons and existing canvas text readable', () => {
  for (const theme of THEMES) {
    for (const background of [theme.background, theme.surface]) {
      assert.ok(contrast(theme.foreground, background) >= 4.5, `${theme.id} foreground`);
      assert.ok(contrast(theme.muted, background) >= 4.5, `${theme.id} muted`);
    }
    assert.ok(contrast(theme.accent, theme.onAccent) >= 4.5, `${theme.id} button`);
    assert.ok(contrast('#1f2937', theme.canvas) >= 4.5, `${theme.id} canvas text`);
    assert.ok(contrast(theme.canvasAccent, theme.canvas) >= 3, `${theme.id} selection`);
  }
});

test('unknown or unavailable saved preferences fall back to the default theme', () => {
  for (const value of [undefined, null, '', 'removed-theme', {}, 123]) {
    assert.equal(resolveTheme(value), DEFAULT_THEME);
  }
  for (const theme of THEMES) assert.equal(resolveTheme(theme.id), theme);
});
