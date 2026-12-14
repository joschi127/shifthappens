/**
 * Geometrie, Einrasten ohne OCR und Export für den Zuschnitt der eigenen Dienstplan-Zeile.
 * Alle Koordinaten sind normiert (0..1 bezogen auf Bildbreite bzw. -höhe).
 */
import { Raster, luminanceAt } from './raster';

export interface CropBox {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

export interface ExportedStrip {
  dataUrl: string;
  base64: string;
  mimeType: 'image/jpeg';
  width: number;
  height: number;
}

export const MIN_CROP_WIDTH = 0.1;
export const MIN_CROP_HEIGHT = 0.03;

// Start-Zuschnitt: waagerechter Streifen über die volle Blattbreite (links/rechts optional kürzbar)
export const DEFAULT_CROP: CropBox = {
  top: 0.36,
  bottom: 0.50,
  left: 0,
  right: 1
};

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

/** Begrenzt einen Zuschnitt auf [0..1] und stellt Mindestbreite/-höhe sicher. */
export function clampCrop(box: CropBox, minW = MIN_CROP_WIDTH, minH = MIN_CROP_HEIGHT): CropBox {
  let left = clamp(box.left, 0, 1 - minW);
  let right = clamp(box.right, left + minW, 1);
  if (right - left < minW) left = clamp(right - minW, 0, 1 - minW);

  let top = clamp(box.top, 0, 1 - minH);
  let bottom = clamp(box.bottom, top + minH, 1);
  if (bottom - top < minH) top = clamp(bottom - minH, 0, 1 - minH);

  return { top, bottom, left, right };
}

/** Verschiebt den Zuschnitt senkrecht auf die angetippte Höhe, ohne Höhe oder Breite zu verändern. */
export function moveCropVertically(box: CropBox, centerY: number): CropBox {
  const height = clamp(box.bottom - box.top, MIN_CROP_HEIGHT, 1);
  const top = clamp(centerY - height / 2, 0, 1 - height);
  return { ...box, top, bottom: top + height };
}

/** Verschiebt eine einzelne Kante des Zuschnitts mit Einhaltung der Mindestgröße. */
export function resizeCropEdge(box: CropBox, edge: 'top' | 'bottom' | 'left' | 'right', value: number): CropBox {
  const next = { ...box };
  if (edge === 'top') next.top = clamp(value, 0, box.bottom - MIN_CROP_HEIGHT);
  if (edge === 'bottom') next.bottom = clamp(value, box.top + MIN_CROP_HEIGHT, 1);
  if (edge === 'left') next.left = clamp(value, 0, box.right - MIN_CROP_WIDTH);
  if (edge === 'right') next.right = clamp(value, box.left + MIN_CROP_WIDTH, 1);
  return next;
}

/**
 * Rein bildbasiertes Einrasten auf die angetippte Zeile (ohne OCR):
 * Sucht nach kräftigen, durchgängigen waagerechten Tabellenlinien ober- und unterhalb von tapY.
 * Bevorzugt zunächst die linke Namensspalte (dort trennen waagerechte Linien nur ganze Personenblöcke,
 * auch bei Plänen mit mehreren Unterzeilen D/S/B/A/E). Findet sie keine klaren Grenzen, wird der
 * bestehende Zuschnitt einfach auf die angetippte Höhe verschoben.
 */
export function snapRowBand(image: Raster, tapYNorm: number, current: CropBox): CropBox {
  const tapY = clamp(tapYNorm, 0, 1);
  const { width, height } = image;
  if (width < 40 || height < 40) return moveCropVertically(current, tapY);

  // Zuerst im linken Namensbereich (5 % .. 10,5 % Breite) suchen, wo nur Grenzen zwischen Personen liegen
  // (ab ~12 % beginnen oft bereits Unterzeilen D/S/B/A/E bzw. Tag 1), sonst über den Hauptbereich
  const band = findHorizontalBorders(image, tapY, 0.05, 0.105)
    ?? findHorizontalBorders(image, tapY, 0.2, 0.8);

  if (!band) return moveCropVertically(current, tapY);

  // Kleiner Sicherheitsrand, damit Schrift nah an der Gitterlinie nicht abgeschnitten wird
  const pad = 0.004;
  return clampCrop({
    ...current,
    top: band.top - pad,
    bottom: band.bottom + pad
  });
}

/**
 * Verschiebt den Streifen um eine Zeile nach oben oder unten.
 * Bei aktivem Einrasten sucht sie die Nachbarzeile anhand der Tabellenlinien;
 * falls dort keine klaren Linien liegen, wird einfach um eine Streifenhöhe verschoben.
 */
export function stepRowBand(
  image: Raster,
  current: CropBox,
  direction: 'up' | 'down',
  snap = true
): CropBox {
  const height = clamp(current.bottom - current.top, MIN_CROP_HEIGHT, 1);
  const currentCenter = (current.top + current.bottom) / 2;
  const targetY = direction === 'up'
    ? clamp(current.top - height * 0.5, 0, 1)
    : clamp(current.bottom + height * 0.5, 0, 1);

  if (snap) {
    const snapped = snapRowBand(image, targetY, current);
    const snappedCenter = (snapped.top + snapped.bottom) / 2;
    const movedInDirection = direction === 'up'
      ? snappedCenter < currentCenter - height * 0.25
      : snappedCenter > currentCenter + height * 0.25;
    if (movedInDirection) return snapped;
  }

  return moveCropVertically(current, targetY);
}

function findHorizontalBorders(
  image: Raster,
  tapYNorm: number,
  xFromFrac: number,
  xToFrac: number
): { top: number; bottom: number } | null {
  const { width, height } = image;
  const x0 = Math.max(2, Math.round(width * xFromFrac));
  const x1 = Math.min(width - 3, Math.round(width * xToFrac));
  if (x1 - x0 < 12) return null;

  const samples = 10;
  const xs = Array.from({ length: samples }, (_, i) => Math.round(x0 + ((x1 - x0) * (i + 0.5)) / samples));
  const tapPx = Math.round(tapYNorm * height);
  const minH = Math.max(10, Math.round(height * 0.025));
  const maxH = Math.round(height * 0.24);
  const yStart = Math.max(3, tapPx - maxH);
  const yEnd = Math.min(height - 4, tapPx + maxH);

  // Linien-Stärke pro Bildzeile: Median des lokalen Hell-Dunkel-Kontrasts über alle x-Stichproben
  // (einzelne Buchstaben betreffen nur wenige Stichproben, echte Tabellenlinien alle)
  const scores: { y: number; s: number }[] = [];
  for (let y = yStart; y <= yEnd; y++) {
    const vals: number[] = [];
    for (const x of xs) {
      const above = luminanceAt(image, x, y - 2);
      const below = luminanceAt(image, x, y + 2);
      const center = luminanceAt(image, x, y);
      vals.push((above + below) / 2 - center);
    }
    vals.sort((a, b) => a - b);
    scores.push({ y, s: vals[vals.length >> 1] });
  }

  const maxScore = Math.max(0, ...scores.map(p => p.s));
  // Mindestens klar erkennbarer Kontrast (kein Rauschen auf weißem Papier)
  if (maxScore < 18) return null;

  const threshold = Math.max(16, maxScore * 0.45);
  const peaks = scores.filter((p, i) =>
    p.s >= threshold &&
    i >= 2 && i < scores.length - 2 &&
    scores.slice(i - 2, i + 3).every(q => q.s <= p.s)
  );

  // Doppellinien (dicker Rand) innerhalb von 6 px zusammenfassen
  const lines: number[] = [];
  for (const p of peaks) {
    if (!lines.length || p.y - lines[lines.length - 1] > 6) lines.push(p.y);
  }

  const above = lines.filter(y => y <= tapPx - 2).pop();
  const below = lines.find(y => y >= tapPx + 2);
  if (above === undefined || below === undefined) return null;

  const span = below - above;
  if (span < minH || span > maxH) return null;

  return { top: above / height, bottom: below / height };
}

/**
 * Zeichnet den zugeschnittenen und fein gedrehten Streifen auf ein neues Canvas.
 * Die Drehung (angleDeg) erfolgt um die Bildmitte, exakt wie in der Vorschau von StripCropper.vue.
 */
export function renderStripCanvas(
  source: HTMLCanvasElement,
  crop: CropBox,
  angleDeg = 0,
  maxWidth = 2200
): HTMLCanvasElement {
  const c = clampCrop(crop);
  const w = source.width;
  const h = source.height;
  const sx = c.left * w;
  const sy = c.top * h;
  const sw = (c.right - c.left) * w;
  const sh = (c.bottom - c.top) * h;

  const scale = Math.min(1, maxWidth / Math.max(1, sw));
  const outW = Math.max(1, Math.round(sw * scale));
  const outH = Math.max(1, Math.round(sh * scale));

  const out = document.createElement('canvas');
  out.width = outW;
  out.height = outH;
  const ctx = out.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, outW, outH);

  ctx.save();
  ctx.scale(scale, scale);
  ctx.translate(-sx, -sy);
  if (angleDeg !== 0) {
    ctx.translate(w / 2, h / 2);
    ctx.rotate((angleDeg * Math.PI) / 180);
    ctx.translate(-w / 2, -h / 2);
  }
  ctx.drawImage(source, 0, 0);
  ctx.restore();

  return out;
}

/** Exportiert den zugeschnittenen Streifen als JPEG (ohne EXIF) inkl. Base64 für die KI. */
export function exportStripJpeg(
  source: HTMLCanvasElement,
  crop: CropBox,
  angleDeg = 0,
  maxWidth = 2200,
  quality = 0.88
): ExportedStrip {
  const canvas = renderStripCanvas(source, crop, angleDeg, maxWidth);
  const dataUrl = canvas.toDataURL('image/jpeg', quality);
  const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
  return {
    dataUrl,
    base64,
    mimeType: 'image/jpeg',
    width: canvas.width,
    height: canvas.height
  };
}
