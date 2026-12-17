<template>
  <div ref="rootRef" class="strip-cropper">
    <!-- Interaktive Bildfläche mit Zoom, Schwenken und 4-Kanten-Zuschnitt -->
    <div
      ref="stageRef"
      class="stage"
      :style="{ aspectRatio: stageAspect }"
      @pointerdown="onPointerDown"
      @pointermove="onPointerMove"
      @pointerup="onPointerUp"
      @pointercancel="onPointerUp"
    >
      <div class="viewport" :style="viewportStyle">
        <canvas ref="imageCanvas" class="image-canvas" :style="imageTransformStyle"></canvas>

        <!-- Abgedunkelte Bereiche außerhalb des Zuschnitts (zeigen klar, was abgeschnitten wird) -->
        <div class="mask" :style="{ top: 0, left: 0, right: 0, height: pct(crop.top) }"></div>
        <div class="mask" :style="{ top: pct(crop.bottom), left: 0, right: 0, bottom: 0 }"></div>
        <div class="mask" :style="{ top: pct(crop.top), height: pct(crop.bottom - crop.top), left: 0, width: pct(crop.left) }"></div>
        <div class="mask" :style="{ top: pct(crop.top), height: pct(crop.bottom - crop.top), left: pct(crop.right), right: 0 }"></div>

        <!-- Zuschnitt-Rahmen -->
        <div
          class="crop-box"
          :class="{ active: dragMode !== null || adjustingAngle }"
          :style="cropBoxStyle"
        >
          <!-- Hilfslinien beim Ausrichten -->
          <div class="guide-h" style="top: 33.33%"></div>
          <div class="guide-h" style="top: 66.66%"></div>

          <!-- 4 Kanten-Griffe (große Touch-Ziele für Smartphones) -->
          <div class="edge-handle top" role="slider" aria-label="Obere Kante" data-edge="top"><span></span></div>
          <div class="edge-handle bottom" role="slider" aria-label="Untere Kante" data-edge="bottom"><span></span></div>
          <div class="edge-handle left" role="slider" aria-label="Linke Kante" data-edge="left"><span></span></div>
          <div class="edge-handle right" role="slider" aria-label="Rechte Kante" data-edge="right"><span></span></div>
        </div>
      </div>
    </div>

    <!-- Werkzeuge: Drehen, Zeile hoch/runter, Zeile antippen (Zoom per Zwei-Finger-Geste) -->
    <div class="toolbar">
      <div class="tool-group">
        <ion-button fill="outline" size="small" aria-label="90 Grad gegen den Uhrzeigersinn drehen" @click="emit('rotate', 'ccw')">
          <ion-icon slot="icon-only" :icon="refreshOutline" class="mirror"></ion-icon>
        </ion-button>
        <ion-button fill="outline" size="small" aria-label="90 Grad im Uhrzeigersinn drehen" @click="emit('rotate', 'cw')">
          <ion-icon slot="icon-only" :icon="refreshOutline"></ion-icon>
        </ion-button>
      </div>

      <div class="tool-group">
        <ion-button
          fill="outline"
          size="small"
          :disabled="crop.top <= 0.005"
          aria-label="Eine Zeile hoch"
          @click="stepRow('up')"
        >
          <ion-icon slot="icon-only" :icon="arrowUpOutline"></ion-icon>
        </ion-button>
        <span class="row-step-label">Zeile</span>
        <ion-button
          fill="outline"
          size="small"
          :disabled="crop.bottom >= 0.995"
          aria-label="Eine Zeile runter"
          @click="stepRow('down')"
        >
          <ion-icon slot="icon-only" :icon="arrowDownOutline"></ion-icon>
        </ion-button>
      </div>

      <button
        type="button"
        class="tap-toggle"
        :class="{ active: tapToSelect }"
        :aria-pressed="tapToSelect"
        @click="tapToSelect = !tapToSelect"
      >
        Zeile antippen: {{ tapToSelect ? 'An' : 'Aus' }}
      </button>
    </div>

    <!-- Fein-Geraderichten (-10° bis +10°) -->
    <div class="straighten-row">
      <label class="straighten-label" for="straighten-range">Geraderichten</label>
      <input
        id="straighten-range"
        type="range"
        min="-10"
        max="10"
        step="0.2"
        :value="angle"
        class="straighten-slider"
        @pointerdown="adjustingAngle = true"
        @pointerup="adjustingAngle = false"
        @pointercancel="adjustingAngle = false"
        @input="onAngleInput"
      />
      <button
        type="button"
        class="angle-value"
        :disabled="angle === 0"
        title="Auf 0° zurücksetzen"
        @click="emit('update:angle', 0)"
      >
        {{ angle > 0 ? '+' : '' }}{{ angle.toFixed(1) }}°
      </button>
    </div>

    <!-- Datenschutz-Vorschau: exakt der Streifen, der an das KI-Modell gesendet wird -->
    <div class="preview-card">
      <div class="preview-header">
        <span class="preview-title">Ausschnitt für die Erkennung</span>
        <span class="preview-hint">Zum Prüfen nach links/rechts schieben</span>
      </div>
      <div class="preview-frame-wrap" :class="{ scrollable: canScrollPreview, 'at-end': previewAtEnd }">
        <div
          ref="previewFrameRef"
          class="preview-frame"
          :class="{ dragging: previewDragging }"
          @scroll="updatePreviewScroll"
          @pointerdown="onPreviewPointerDown"
          @pointermove="onPreviewPointerMove"
          @pointerup="onPreviewPointerUp"
          @pointercancel="onPreviewPointerUp"
        >
          <canvas ref="previewCanvas" class="preview-canvas" :style="previewCanvasStyle"></canvas>
        </div>
        <div v-if="canScrollPreview" class="preview-drag-hint" aria-hidden="true">
          <ion-icon :icon="swapHorizontalOutline"></ion-icon>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { IonButton, IonIcon } from '@ionic/vue';
import { arrowDownOutline, arrowUpOutline, refreshOutline, swapHorizontalOutline } from 'ionicons/icons';
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';
import type { Raster } from '../../import/raster';
import { rasterToCanvas } from '../../import/imageInput';
import {
  CropBox,
  clampCrop,
  renderStripCanvas,
  resizeCropEdge,
  snapRowBand,
  stepRowBand
} from '../../import/stripCrop';

const props = defineProps<{
  image: Raster;
  crop: CropBox;
  angle: number;
}>();

const emit = defineEmits<{
  (e: 'update:crop', value: CropBox): void;
  (e: 'update:angle', value: number): void;
  (e: 'rotate', direction: 'cw' | 'ccw'): void;
}>();

const MAX_ZOOM = 4;
const rootRef = ref<HTMLDivElement | null>(null);
const stageRef = ref<HTMLDivElement | null>(null);
const imageCanvas = ref<HTMLCanvasElement | null>(null);
const previewFrameRef = ref<HTMLDivElement | null>(null);
const previewCanvas = ref<HTMLCanvasElement | null>(null);
const previewCanvasStyle = ref<Record<string, string>>({});
const canScrollPreview = ref(false);
const previewAtEnd = ref(false);
const previewDragging = ref(false);

const zoom = ref(1);
const panX = ref(0); // Pixel-Versatz der Stage (nach Zoom)
const panY = ref(0);
const tapToSelect = ref(true);
const adjustingAngle = ref(false);

let sourceCanvas: HTMLCanvasElement | null = null;

const stageAspect = computed(() => `${props.image.width} / ${Math.max(1, props.image.height)}`);

const pct = (v: number) => `${(v * 100).toFixed(3)}%`;

const cropBoxStyle = computed(() => ({
  top: pct(props.crop.top),
  left: pct(props.crop.left),
  width: pct(props.crop.right - props.crop.left),
  height: pct(props.crop.bottom - props.crop.top)
}));

const viewportStyle = computed(() => ({
  transform: `translate(${panX.value}px, ${panY.value}px) scale(${zoom.value})`,
  transformOrigin: '0 0'
}));

const imageTransformStyle = computed(() => ({
  transform: props.angle !== 0 ? `rotate(${props.angle}deg)` : 'none'
}));

const clampPan = (nx: number, ny: number, z = zoom.value) => {
  const rect = stageRef.value?.getBoundingClientRect();
  if (!rect || z <= 1) return { x: 0, y: 0 };
  const minX = rect.width * (1 - z);
  const minY = rect.height * (1 - z);
  return {
    x: Math.max(minX, Math.min(0, nx)),
    y: Math.max(minY, Math.min(0, ny))
  };
};

const stepRow = (direction: 'up' | 'down') => {
  emit('update:crop', stepRowBand(props.image, props.crop, direction, tapToSelect.value));
};

const resetView = () => {
  zoom.value = 1;
  panX.value = 0;
  panY.value = 0;
};

const onAngleInput = (event: Event) => {
  const val = Number((event.target as HTMLInputElement).value);
  emit('update:angle', Math.abs(val) < 0.15 ? 0 : val);
};

// ---------- Bild und Vorschau zeichnen ----------
const drawImage = () => {
  sourceCanvas = rasterToCanvas(props.image);
  if (!imageCanvas.value) return;
  imageCanvas.value.width = props.image.width;
  imageCanvas.value.height = props.image.height;
  imageCanvas.value.getContext('2d')!.drawImage(sourceCanvas, 0, 0);
  drawPreview();
};

const PREVIEW_ZOOM_FACTOR = 3;
const PREVIEW_MAX_HEIGHT_PX = 180;

const updatePreviewScroll = () => {
  const frame = previewFrameRef.value;
  if (!frame) return;
  const maxScroll = frame.scrollWidth - frame.clientWidth;
  canScrollPreview.value = maxScroll > 8;
  previewAtEnd.value = maxScroll <= 8 || frame.scrollLeft >= maxScroll - 6;
};

let previewDragStart: { pointerId: number; x: number; scrollLeft: number } | null = null;
const onPreviewPointerDown = (event: PointerEvent) => {
  // Touch scrollt nativ über overflow-x; am Desktop direktes Ziehen mit der Maus erlauben
  if (event.pointerType !== 'mouse' || !previewFrameRef.value || !canScrollPreview.value) return;
  previewFrameRef.value.setPointerCapture(event.pointerId);
  previewDragStart = { pointerId: event.pointerId, x: event.clientX, scrollLeft: previewFrameRef.value.scrollLeft };
  previewDragging.value = true;
};
const onPreviewPointerMove = (event: PointerEvent) => {
  if (!previewDragStart || previewDragStart.pointerId !== event.pointerId || !previewFrameRef.value) return;
  previewFrameRef.value.scrollLeft = previewDragStart.scrollLeft - (event.clientX - previewDragStart.x);
};
const onPreviewPointerUp = (event: PointerEvent) => {
  if (!previewDragStart || previewDragStart.pointerId !== event.pointerId) return;
  previewDragStart = null;
  previewDragging.value = false;
};

const drawPreview = () => {
  if (!sourceCanvas || !previewCanvas.value) return;
  const strip = renderStripCanvas(sourceCanvas, props.crop, props.angle, 1800);
  previewCanvas.value.width = strip.width;
  previewCanvas.value.height = strip.height;
  previewCanvas.value.getContext('2d')!.drawImage(strip, 0, 0);

  // Ca. 3× breiter als der Rahmen darstellen (proportional, Höhe auf 180 px begrenzt), damit Kürzel & Zeiten klar lesbar sind
  const frameWidth = previewFrameRef.value?.clientWidth || 340;
  const aspect = strip.width / Math.max(1, strip.height);
  const desiredWidth = frameWidth * PREVIEW_ZOOM_FACTOR;
  const maxWidthByHeight = PREVIEW_MAX_HEIGHT_PX * aspect;
  const displayWidth = Math.max(frameWidth, Math.min(desiredWidth, maxWidthByHeight));
  const displayHeight = displayWidth / aspect;
  previewCanvasStyle.value = {
    width: `${Math.round(displayWidth)}px`,
    height: `${Math.round(displayHeight)}px`
  };
  nextTick(updatePreviewScroll);
};

// Verhindert versehentlichen Seiten-Pinch-Zoom auf iOS Safari (ignoriert user-scalable=no teils)
const preventIosPageZoom = (event: Event) => {
  event.preventDefault();
};
const preventMultiTouchPageZoom = (event: TouchEvent) => {
  if (event.touches.length > 1) {
    event.preventDefault();
  }
};

onMounted(() => {
  drawImage();
  const root = rootRef.value;
  if (!root) return;
  root.addEventListener('gesturestart', preventIosPageZoom, { passive: false });
  root.addEventListener('gesturechange', preventIosPageZoom, { passive: false });
  root.addEventListener('gestureend', preventIosPageZoom, { passive: false });
  root.addEventListener('touchmove', preventMultiTouchPageZoom, { passive: false });
});

onUnmounted(() => {
  const root = rootRef.value;
  if (!root) return;
  root.removeEventListener('gesturestart', preventIosPageZoom);
  root.removeEventListener('gesturechange', preventIosPageZoom);
  root.removeEventListener('gestureend', preventIosPageZoom);
  root.removeEventListener('touchmove', preventMultiTouchPageZoom);
});
watch(() => props.image, () => {
  resetView();
  nextTick(drawImage);
});
watch([() => props.crop, () => props.angle], () => {
  nextTick(drawPreview);
}, { deep: true });

// ---------- Touch- & Maus-Interaktion (Kanten, Verschieben, Pan, Pinch-Zoom, Tap) ----------
type DragMode = 'top' | 'bottom' | 'left' | 'right' | 'move' | 'pan' | 'pinch' | null;
const dragMode = ref<DragMode>(null);

const activePointers = new Map<number, { x: number; y: number }>();
let startNorm = { x: 0, y: 0 };
let startClient = { x: 0, y: 0 };
let startCrop: CropBox = { ...props.crop };
let startPan = { x: 0, y: 0 };
let pinchStart: { dist: number; zoom: number; midX: number; midY: number; panX: number; panY: number } | null = null;
let tapCandidate: { x: number; y: number; normY: number } | null = null;

const clientToNorm = (clientX: number, clientY: number) => {
  const rect = stageRef.value!.getBoundingClientRect();
  const vx = (clientX - rect.left - panX.value) / zoom.value;
  const vy = (clientY - rect.top - panY.value) / zoom.value;
  return {
    x: vx / rect.width,
    y: vy / rect.height
  };
};

const startPinch = () => {
  const pts = [...activePointers.values()];
  if (pts.length < 2 || !stageRef.value) return;
  const rect = stageRef.value.getBoundingClientRect();
  const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
  const midX = (pts[0].x + pts[1].x) / 2 - rect.left;
  const midY = (pts[0].y + pts[1].y) / 2 - rect.top;
  dragMode.value = 'pinch';
  tapCandidate = null;
  pinchStart = { dist: Math.max(10, dist), zoom: zoom.value, midX, midY, panX: panX.value, panY: panY.value };
};

const onPointerDown = (event: PointerEvent) => {
  if (!stageRef.value) return;
  stageRef.value.setPointerCapture(event.pointerId);
  activePointers.set(event.pointerId, { x: event.clientX, y: event.clientY });

  if (activePointers.size === 2) {
    startPinch();
    return;
  }
  if (activePointers.size > 2) return;

  const target = event.target as HTMLElement | null;
  const edgeAttr = target?.closest('[data-edge]')?.getAttribute('data-edge') as 'top' | 'bottom' | 'left' | 'right' | null;

  startClient = { x: event.clientX, y: event.clientY };
  startNorm = clientToNorm(event.clientX, event.clientY);
  startCrop = { ...props.crop };
  startPan = { x: panX.value, y: panY.value };
  tapCandidate = null;

  if (edgeAttr) {
    dragMode.value = edgeAttr;
    return;
  }

  const insideCrop =
    startNorm.x >= props.crop.left &&
    startNorm.x <= props.crop.right &&
    startNorm.y >= props.crop.top &&
    startNorm.y <= props.crop.bottom;

  if (insideCrop) {
    dragMode.value = 'move';
  } else {
    // Außerhalb des Rahmens: bei Zoom schwenken, bei kurzem Tipp auf Zeile springen
    dragMode.value = zoom.value > 1 ? 'pan' : null;
    if (tapToSelect.value) {
      tapCandidate = { x: event.clientX, y: event.clientY, normY: startNorm.y };
    }
  }
};

const onPointerMove = (event: PointerEvent) => {
  if (!activePointers.has(event.pointerId)) return;
  activePointers.set(event.pointerId, { x: event.clientX, y: event.clientY });

  if (dragMode.value === 'pinch' && pinchStart && activePointers.size >= 2 && stageRef.value) {
    const pts = [...activePointers.values()];
    const rect = stageRef.value.getBoundingClientRect();
    const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
    const midX = (pts[0].x + pts[1].x) / 2 - rect.left;
    const midY = (pts[0].y + pts[1].y) / 2 - rect.top;
    const nextZ = Math.max(1, Math.min(MAX_ZOOM, pinchStart.zoom * (dist / pinchStart.dist)));
    const ratio = nextZ / pinchStart.zoom;
    const clamped = clampPan(
      midX - (pinchStart.midX - pinchStart.panX) * ratio,
      midY - (pinchStart.midY - pinchStart.panY) * ratio,
      nextZ
    );
    zoom.value = nextZ;
    panX.value = clamped.x;
    panY.value = clamped.y;
    return;
  }

  if (tapCandidate && Math.hypot(event.clientX - tapCandidate.x, event.clientY - tapCandidate.y) > 10) {
    tapCandidate = null;
  }

  if (!dragMode.value) return;

  if (dragMode.value === 'pan') {
    const clamped = clampPan(
      startPan.x + (event.clientX - startClient.x),
      startPan.y + (event.clientY - startClient.y)
    );
    panX.value = clamped.x;
    panY.value = clamped.y;
    return;
  }

  const cur = clientToNorm(event.clientX, event.clientY);
  if (dragMode.value === 'move') {
    const dx = cur.x - startNorm.x;
    const dy = cur.y - startNorm.y;
    const w = startCrop.right - startCrop.left;
    const h = startCrop.bottom - startCrop.top;
    const left = Math.max(0, Math.min(1 - w, startCrop.left + dx));
    const top = Math.max(0, Math.min(1 - h, startCrop.top + dy));
    emit('update:crop', clampCrop({ left, right: left + w, top, bottom: top + h }));
    return;
  }

  if (dragMode.value === 'top' || dragMode.value === 'bottom') {
    emit('update:crop', resizeCropEdge(startCrop, dragMode.value, cur.y));
  } else if (dragMode.value === 'left' || dragMode.value === 'right') {
    emit('update:crop', resizeCropEdge(startCrop, dragMode.value, cur.x));
  }
};

const onPointerUp = (event: PointerEvent) => {
  activePointers.delete(event.pointerId);
  if (activePointers.size < 2) pinchStart = null;
  if (activePointers.size === 0) {
    if (tapCandidate && event.type === 'pointerup') {
      const snapped = snapRowBand(props.image, tapCandidate.normY, props.crop);
      emit('update:crop', snapped);
    }
    tapCandidate = null;
    dragMode.value = null;
  }
};
</script>

<style scoped>
.strip-cropper {
  padding: 0 12px;
  /* Verhindert Doppeltipp-Zoom auf iOS Safari rund um Bild, Buttons und Slider */
  touch-action: manipulation;
  -webkit-user-select: none;
}

.stage {
  position: relative;
  width: 100%;
  max-width: 100%;
  max-height: 58vh;
  margin: 0 auto;
  overflow: hidden;
  border-radius: 10px;
  background: #1f1f1f;
  touch-action: none;
  user-select: none;
  -webkit-touch-callout: none;
}

.viewport {
  position: relative;
  width: 100%;
  height: 100%;
}

.image-canvas {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: fill;
  pointer-events: none;
}

.mask {
  position: absolute;
  background: rgba(0, 0, 0, 0.52);
  pointer-events: none;
}

.crop-box {
  position: absolute;
  border: 1px solid var(--ion-color-primary);
  box-shadow: 0 0 0 0.5px rgba(255, 255, 255, 0.7);
  box-sizing: border-box;
  cursor: move;
}

.guide-h {
  position: absolute;
  left: 0;
  right: 0;
  height: 1px;
  background: rgba(255, 255, 255, 0.45);
  opacity: 0;
  transition: opacity 0.15s ease;
  pointer-events: none;
}

.crop-box.active .guide-h {
  opacity: 1;
}

/* Große unsichtbare Touch-Ziele an den 4 Kanten mit sichtbarer Griffleiste */
.edge-handle {
  position: absolute;
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 3;
}

.edge-handle span {
  display: block;
  background: #ffffff;
  border: 1.5px solid var(--ion-color-primary);
  border-radius: 999px;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.4);
}

.edge-handle.top,
.edge-handle.bottom {
  left: 50%;
  transform: translateX(-50%);
  width: 64px;
  height: 36px;
  cursor: ns-resize;
}

/* Schlanke Griff-Leiste knapp außerhalb der Schnittkante, damit kein Dienstplan-Text verdeckt wird */
.edge-handle.top {
  top: -22px;
  align-items: flex-start;
  padding-top: 16px;
}

.edge-handle.bottom {
  bottom: -22px;
  align-items: flex-end;
  padding-bottom: 16px;
}

.edge-handle.top span,
.edge-handle.bottom span {
  width: 30px;
  height: 4px;
}

.edge-handle.left,
.edge-handle.right {
  top: 50%;
  transform: translateY(-50%);
  width: 30px;
  height: 54px;
  cursor: ew-resize;
}

/* Griffe an den Seitenkanten innen bündig halten, damit sie bei voller Blattbreite (0 % / 100 %) nie abgeschnitten werden */
.edge-handle.left {
  left: 0;
  justify-content: flex-start;
  padding-left: 2px;
}

.edge-handle.right {
  right: 0;
  justify-content: flex-end;
  padding-right: 2px;
}

.edge-handle.left span,
.edge-handle.right span {
  width: 4px;
  height: 24px;
}

.toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 10px;
}

.tool-group {
  display: flex;
  align-items: center;
  gap: 4px;
}

.mirror {
  transform: scaleX(-1);
}

.row-step-label {
  font-size: 0.8rem;
  color: var(--ion-color-medium);
  padding: 0 2px;
}

.tap-toggle {
  border: 1px solid var(--ion-color-medium);
  border-radius: 999px;
  background: transparent;
  color: var(--ion-text-color);
  font-size: 0.78rem;
  padding: 6px 10px;
  cursor: pointer;
}

.tap-toggle.active {
  border-color: var(--ion-color-primary);
  background: rgba(var(--ion-color-primary-rgb), 0.12);
  color: var(--ion-color-primary);
  font-weight: 600;
}

.straighten-row {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: 10px;
}

.straighten-label {
  font-size: 0.85rem;
  color: var(--ion-color-medium);
  white-space: nowrap;
}

.straighten-slider {
  flex: 1;
  accent-color: var(--ion-color-primary);
}

.angle-value {
  min-width: 48px;
  border: none;
  background: transparent;
  color: var(--ion-color-primary);
  font-size: 0.85rem;
  font-variant-numeric: tabular-nums;
  text-align: right;
  padding: 4px 2px;
  cursor: pointer;
}

.angle-value:disabled {
  color: var(--ion-color-medium);
  cursor: default;
}

.preview-card {
  margin-top: 12px;
  padding: 10px;
  border-radius: 10px;
  background: var(--ion-color-light);
  border: 1px solid rgba(var(--ion-color-medium-rgb), 0.25);
}

.preview-header {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: 8px;
  margin-bottom: 8px;
  flex-wrap: wrap;
}

.preview-title {
  font-size: 0.82rem;
  font-weight: 600;
}

.preview-hint {
  font-size: 0.75rem;
  color: var(--ion-color-medium);
}

.preview-frame-wrap {
  position: relative;
  border-radius: 6px;
  overflow: hidden;
  border: 1px solid rgba(var(--ion-color-medium-rgb), 0.3);
  background: #ffffff;
}

/* Dezenter rechter Schatten-Fade als Hinweis, dass der Ausschnitt horizontal weitergeht */
.preview-frame-wrap.scrollable:not(.at-end)::after {
  content: '';
  position: absolute;
  top: 0;
  right: 0;
  bottom: 0;
  width: 44px;
  background: linear-gradient(to right, rgba(255, 255, 255, 0), rgba(0, 0, 0, 0.14));
  pointer-events: none;
}

.preview-frame {
  width: 100%;
  overflow-x: auto;
  overflow-y: hidden;
  -webkit-overflow-scrolling: touch;
  touch-action: pan-x;
  cursor: grab;
  user-select: none;
}

.preview-frame.dragging {
  cursor: grabbing;
}

.preview-canvas {
  display: block;
  max-width: none;
  pointer-events: none;
}

/* Verschiebe-Symbol im rechten Bildbereich zeigt sofort an, dass man horizontal draggen kann */
.preview-drag-hint {
  position: absolute;
  right: 8px;
  top: 50%;
  transform: translateY(-50%);
  display: flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  border-radius: 999px;
  background: rgba(var(--ion-color-primary-rgb), 0.88);
  color: #ffffff;
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.28);
  pointer-events: none;
  z-index: 2;
}

.preview-drag-hint ion-icon {
  font-size: 18px;
}
</style>
