import { describe, expect, it } from 'vitest';
import { createRaster } from './raster';
import {
  DEFAULT_CROP,
  MIN_CROP_HEIGHT,
  MIN_CROP_WIDTH,
  clampCrop,
  moveCropVertically,
  resizeCropEdge,
  snapRowBand,
  stepRowBand
} from './stripCrop';

describe('clampCrop', () => {
  it('begrenzt Werte außerhalb [0..1] und wahrt Mindestgröße', () => {
    const c = clampCrop({ top: -0.2, bottom: 0.01, left: 0.95, right: 1.5 });
    expect(c.top).toBe(0);
    expect(c.bottom - c.top).toBeCloseTo(MIN_CROP_HEIGHT);
    expect(c.right).toBe(1);
    expect(c.right - c.left).toBeCloseTo(MIN_CROP_WIDTH);
  });
});

describe('moveCropVertically', () => {
  it('verschiebt die Zeile mittig auf die angetippte Höhe und behält Höhe sowie links/rechts bei', () => {
    const moved = moveCropVertically({ top: 0.1, bottom: 0.24, left: 0.15, right: 0.92 }, 0.6);
    expect(moved.top).toBeCloseTo(0.53);
    expect(moved.bottom).toBeCloseTo(0.67);
    expect(moved.left).toBe(0.15);
    expect(moved.right).toBe(0.92);
  });

  it('stößt am oberen und unteren Bildrand sauber an', () => {
    const top = moveCropVertically(DEFAULT_CROP, 0.01);
    expect(top.top).toBe(0);
    expect(top.bottom).toBeCloseTo(DEFAULT_CROP.bottom - DEFAULT_CROP.top);

    const bottom = moveCropVertically(DEFAULT_CROP, 0.99);
    expect(bottom.bottom).toBe(1);
    expect(bottom.top).toBeCloseTo(1 - (DEFAULT_CROP.bottom - DEFAULT_CROP.top));
  });
});

describe('resizeCropEdge', () => {
  it('lässt Kanten nicht über die gegenüberliegende Kante hinaus ziehen', () => {
    const base = { top: 0.3, bottom: 0.5, left: 0.2, right: 0.8 };
    expect(resizeCropEdge(base, 'top', 0.9).top).toBeCloseTo(0.5 - MIN_CROP_HEIGHT);
    expect(resizeCropEdge(base, 'bottom', 0.1).bottom).toBeCloseTo(0.3 + MIN_CROP_HEIGHT);
    expect(resizeCropEdge(base, 'left', 0.95).left).toBeCloseTo(0.8 - MIN_CROP_WIDTH);
    expect(resizeCropEdge(base, 'right', 0.05).right).toBeCloseTo(0.2 + MIN_CROP_WIDTH);
  });
});

describe('snapRowBand', () => {
  it('rastet beim Antippen zwischen zwei waagerechten Tabellenlinien in der Namensspalte ein', () => {
    const img = createRaster(400, 300, 250);
    // Drei waagerechte dunkle Linien bei y = 90, 140, 190 (Personenblöcke à 50 px)
    for (const y of [90, 140, 190]) {
      for (let x = 10; x < 390; x++) {
        const i = (y * img.width + x) * 4;
        img.data[i] = 30; img.data[i + 1] = 30; img.data[i + 2] = 30;
      }
    }
    const snapped = snapRowBand(img, 160 / 300, DEFAULT_CROP);
    expect(snapped.top).toBeCloseTo(140 / 300 - 0.004, 2);
    expect(snapped.bottom).toBeCloseTo(190 / 300 + 0.004, 2);
    expect(snapped.left).toBe(DEFAULT_CROP.left);
    expect(snapped.right).toBe(DEFAULT_CROP.right);
  });

  it('verschiebt den Streifen einfach auf die angetippte Höhe, wenn keine Linien da sind', () => {
    const blank = createRaster(400, 300, 250);
    const result = snapRowBand(blank, 0.7, DEFAULT_CROP);
    expect((result.top + result.bottom) / 2).toBeCloseTo(0.7, 2);
    expect(result.bottom - result.top).toBeCloseTo(DEFAULT_CROP.bottom - DEFAULT_CROP.top, 2);
  });
});

describe('stepRowBand', () => {
  it('springt per Hoch/Runter sauber in die nächste bzw. vorherige Tabellenzeile', () => {
    const img = createRaster(400, 300, 250);
    // Vier waagerechte Linien bei y = 60, 110, 160, 210 (3 Zeilen à 50 px)
    for (const y of [60, 110, 160, 210]) {
      for (let x = 10; x < 390; x++) {
        const i = (y * img.width + x) * 4;
        img.data[i] = 30; img.data[i + 1] = 30; img.data[i + 2] = 30;
      }
    }
    const middle = snapRowBand(img, 135 / 300, DEFAULT_CROP);
    const up = stepRowBand(img, middle, 'up', true);
    expect(up.top).toBeCloseTo(60 / 300 - 0.004, 2);
    expect(up.bottom).toBeCloseTo(110 / 300 + 0.004, 2);

    const down = stepRowBand(img, middle, 'down', true);
    expect(down.top).toBeCloseTo(160 / 300 - 0.004, 2);
    expect(down.bottom).toBeCloseTo(210 / 300 + 0.004, 2);
  });

  it('verschiebt ohne Linien sauber um eine Streifenhöhe nach oben bzw. unten', () => {
    const blank = createRaster(400, 300, 250);
    const base = { top: 0.4, bottom: 0.5, left: 0, right: 1 };
    const up = stepRowBand(blank, base, 'up', false);
    expect(up.top).toBeCloseTo(0.3, 2);
    expect(up.bottom).toBeCloseTo(0.4, 2);

    const down = stepRowBand(blank, base, 'down', false);
    expect(down.top).toBeCloseTo(0.5, 2);
    expect(down.bottom).toBeCloseTo(0.6, 2);
  });
});
