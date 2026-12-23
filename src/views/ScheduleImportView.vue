<template>
  <ion-page>
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start">
          <ion-back-button default-href="/calendar"></ion-back-button>
        </ion-buttons>
        <ion-title>Dienstplan importieren</ion-title>
      </ion-toolbar>
    </ion-header>

    <ion-content>
      <!-- Schritt 1: Monat, Jahr & Bild wählen -->
      <div v-if="step === 'source'" class="ion-padding">
        <p class="intro">
          Fotografiere deinen Dienstplan oder wähle ein Bild aus. Im nächsten Schritt markierst du einfach deine
          eigene Zeile – nur dieser Streifen (ohne Kollegen) wird zur Auswertung an Google Gemini (EU)
          gesendet. Das Foto wird nicht gespeichert.
        </p>

        <ion-list :inset="true">
          <ion-item>
            <ion-select v-model="selectedMonth" label="Monat" interface="action-sheet">
              <ion-select-option v-for="(label, idx) in MONTHS" :key="idx + 1" :value="idx + 1">
                {{ label }}
              </ion-select-option>
            </ion-select>
          </ion-item>
          <ion-item>
            <ion-select v-model="selectedYear" label="Jahr" interface="action-sheet">
              <ion-select-option v-for="y in yearOptions" :key="y" :value="y">
                {{ y }}
              </ion-select-option>
            </ion-select>
          </ion-item>
          <ion-item>
            <ion-toggle
              :checked="overwriteMonth"
              label-placement="start"
              justify="space-between"
              @ionChange="onToggleOverwriteMonth"
            >
              <span class="overwrite-toggle-label">Alle vorhandenen Einträge für diesen Monat überschreiben</span>
            </ion-toggle>
          </ion-item>
        </ion-list>

        <ion-note v-if="!isOnline" class="hint warning">
          Du bist derzeit offline. Für die automatische KI-Erkennung wird eine aktive Internetverbindung benötigt.
        </ion-note>
        <ion-note v-else-if="!aiConfigured" class="hint warning">
          Hinweis: Die Firebase-KI-Konfiguration fehlt in dieser Umgebung noch. Du kannst den Zuschnitt bereits testen;
          für die Erkennung müssen die Firebase-Variablen eingerichtet sein.
        </ion-note>

        <ion-note v-if="!templates.length" class="hint warning">
          Es gibt noch keine Schicht-Vorlagen. Lege zuerst deine üblichen Schichten mit Uhrzeiten (und ggf. Kürzeln) an.
          <router-link to="/shift-types">Zu den Schicht-Vorlagen</router-link>
        </ion-note>
        <ion-note v-else-if="!templates.some(t => t.codes?.length)" class="hint">
          Tipp: Ohne Schichtkürzel ordnet die App anhand der Uhrzeiten im Plan zu. Für Abwesenheiten (z. B. Urlaub „U“)
          oder Pläne ohne Uhrzeiten empfiehlt es sich, ein Kürzel an der Vorlage zu hinterlegen (z. B. auch kurz „F“ für F01/F02).
          <router-link to="/shift-types">Zu den Schicht-Vorlagen</router-link>
        </ion-note>

        <div class="explain">
          <button type="button" class="explain-toggle" :aria-expanded="explainTemplates" aria-controls="explain-templates" @click="explainTemplates = !explainTemplates">
            <ion-icon :icon="informationCircleOutline" aria-hidden="true"></ion-icon>
            <span>Warum brauche ich Schicht-Vorlagen?</span>
            <ion-icon :icon="chevronDownOutline" class="chevron" :class="{ open: explainTemplates }" aria-hidden="true"></ion-icon>
          </button>
          <!-- Auf- und Zuklappen animiert: Zeilenhöhe des Rasters von 0fr auf 1fr -->
          <div id="explain-templates" class="explain-collapse" :class="{ open: explainTemplates }" :aria-hidden="!explainTemplates" :inert="!explainTemplates">
            <div class="explain-inner"><div class="explain-text">
              <p>
                Über deine Schicht-Vorlagen erkennt die App, welche Schicht zu einem Tag gehört – primär anhand der
                <strong>Uhrzeiten</strong> im Dienstplan und ergänzend über die <strong>Schichtkürzel</strong>.
              </p>
              <ul>
                <li><strong>Uhrzeiten zuerst:</strong> Stehen im Plan Anfang und Ende (z. B. 07:00–15:30), reicht oft schon die passende Vorlage – auch ganz ohne gepflegte Kürzel.</li>
                <li><strong>Kürzel als Ergänzung:</strong> Nützlich für Abwesenheiten ohne Uhrzeiten (z. B. „U“ für Urlaub), Pläne ohne Zeiten oder Vorlagen mit gleichen Zeiten. Es genügt auch ein kurzes Basis-Kürzel wie „F“ für F01/F02.</li>
                <li><strong>Kein stilles Raten:</strong> Weichen Plan-Zeiten ausnahmsweise ab oder ist etwas handschriftlich geändert, markiert die App den Tag mit „?!“.</li>
              </ul>
              <router-link to="/shift-types">Zu den Schicht-Vorlagen</router-link>
            </div></div>
          </div>
        </div>

        <ion-button expand="block" @click="cameraInput?.click()">
          <ion-icon slot="start" :icon="cameraOutline"></ion-icon>
          Foto aufnehmen
        </ion-button>
        <ion-button expand="block" fill="outline" @click="fileInput?.click()">
          <ion-icon slot="start" :icon="imageOutline"></ion-icon>
          Bild auswählen
        </ion-button>
        <input ref="cameraInput" type="file" accept="image/*" capture="environment" hidden @change="onFile" />
        <input ref="fileInput" type="file" accept="image/*,application/pdf" hidden @change="onFile" />
      </div>

      <!-- Schritt 2: Eigenen Streifen zuschneiden -->
      <div v-else-if="step === 'crop' && image" class="crop-step">
        <div class="ion-padding-horizontal crop-header">
          <p class="step-text">
            <strong>{{ monthLabel }}</strong> ({{ daysInMonth }} Tage) – tippe auf deine Zeile oder ziehe oben und unten passend.
            Links und rechts darf der Streifen bis zum Blattrand gehen.
            <span v-if="image.height > image.width">
              Das Foto liegt hochkant: drehe es zuerst waagerecht.
            </span>
          </p>
        </div>

        <strip-cropper
          v-model:crop="crop"
          v-model:angle="angle"
          :image="image"
          @rotate="rotate"
        ></strip-cropper>

        <div class="ion-padding">
          <ion-note class="privacy-note">
            Datenschutz: Nur der oben gezeigte Streifen deiner eigenen Zeile (ohne Kollegen und ohne EXIF-Daten) wird zur Erkennung an Google Gemini (EU) gesendet. Optional kannst du links deinen Namen wegschneiden.
          </ion-note>
          <ion-note v-if="!isOnline" class="hint warning inline-hint">
            Keine Internetverbindung – bitte verbinde dich, um den Streifen auswerten zu lassen.
          </ion-note>
          <ion-button expand="block" :disabled="busy || recognizing || !isOnline" @click="runRecognition">
            <ion-icon slot="start" :icon="sparklesOutline"></ion-icon>
            Streifen erkennen
          </ion-button>
          <ion-button expand="block" fill="clear" :disabled="busy || recognizing" @click="reset">Anderes Bild</ion-button>
        </div>
      </div>

      <!-- Laden beim Bild-Öffnen / Speichern -->
      <div v-if="busy" class="ion-padding busy">
        <p>{{ busyText }}</p>
        <ion-progress-bar type="indeterminate"></ion-progress-bar>
      </div>

      <!-- Freundliches Warte-Modal während der KI-Erkennung -->
      <ion-modal :is-open="recognizing" :backdrop-dismiss="false" class="recognition-modal">
        <div class="recognition-dialog">
          <div class="recognition-badge" aria-hidden="true">
            <ion-icon :icon="sparklesOutline"></ion-icon>
          </div>
          <h3>Dienstplan wird gelesen</h3>
          <div class="ping-pong-track" role="progressbar" aria-label="Erkennung läuft">
            <div class="ping-pong-bar"></div>
          </div>
          <div class="quip-box" aria-live="polite">
            <transition name="quip-fade" mode="out-in">
              <p :key="activeQuip" class="quip-text">{{ activeQuip }}</p>
            </transition>
          </div>
          <ion-button expand="block" fill="outline" color="medium" @click="cancelRecognition">
            Abbrechen
          </ion-button>
        </div>
      </ion-modal>

      <!-- Schritt 3: Bestätigen -->
      <div v-if="step === 'confirm' && !busy">
        <ion-note v-if="overwriteMonth" class="hint warning confirm-overwrite-hint">
          Achtung: Beim Speichern werden alle vorhandenen Einträge für <strong>{{ monthLabel }}</strong> gelöscht und durch diesen Plan ersetzt.
        </ion-note>
        <p class="ion-padding-horizontal step-text">
          <strong>{{ monthLabel }}</strong> – bitte prüfen. Gelb markierte Tage sind unsicher oder handschriftlich geändert:
          antippen und bestätigen oder korrigieren. Unbestätigte werden mit „?!“ gespeichert.
        </p>
        <ion-list>
          <ion-item
            v-for="(day, index) in proposals"
            :key="day.date"
            class="confirm-row"
            :class="{ 'even-row': index % 2 === 1, 'uncertain-row': dayIsUncertain(day) }"
            lines="full"
          >
            <div slot="start" class="date-cell">
              <span class="weekday">{{ weekdayOf(day.date) }}</span>
              <span>{{ day.date.slice(8, 10) }}.</span>
            </div>
            <div class="items">
              <span
                v-for="(carried, cIdx) in carriedInto(day.date)"
                :key="'c' + cIdx"
                class="chip carried"
                :style="carriedStyle(carried)"
                :title="`${carried.name} vom Vortag, ${carried.startTime}–${carried.endTime}`"
              >
                {{ carried.name }} <span class="carried-hint">{{ carriedHint(carried) }}</span>
              </span>
              <span v-if="day.consumedByPrevious && !carriedInto(day.date).length" class="muted">Folgetag (gehört zum Vortag)</span>
              <button
                v-for="(item, itemIndex) in day.items"
                :key="itemIndex"
                type="button"
                class="chip"
                :class="item.status"
                :style="chipStyle(item)"
                @click="openAssign(index, itemIndex)"
              >
                <span v-if="item.status !== 'ok' && item.status !== 'skipped'" class="flag">?!</span>
                {{ chipLabel(item) }}
              </button>
              <button v-if="!day.items.length && !day.consumedByPrevious" type="button" class="chip free" :class="{ uncertain: day.uncertainEmpty }" @click="openAssign(index, -1)">
                <span v-if="day.uncertainEmpty" class="flag">?!</span>
                frei
              </button>
              <div v-for="(note, nIdx) in reviewNotesOf(day)" :key="'r' + nIdx" class="review-note">
                {{ note }}
              </div>
              <div v-for="conflict in conflictsOf(day.date)" :key="conflict.shift.date + conflict.shift.name" class="conflict-warning">
                Manueller Eintrag vorhanden, wird zusätzlich importiert.
              </div>
              <div v-for="replaced in manuallyChangedOf(day.date)" :key="'m' + replaced.shift.date" class="conflict muted">
                Von Hand geänderte importierte Schicht wird überschrieben.
                <ion-checkbox :checked="replaced.include" label-placement="end" @ionChange="replaced.include = $event.detail.checked">überschreiben</ion-checkbox>
              </div>
            </div>
          </ion-item>
        </ion-list>

        <div v-if="!overwriteMonth && plan && plan.removals.length" class="ion-padding-horizontal removals-row">
          <ion-checkbox :checked="applyRemovals" label-placement="end" @ionChange="applyRemovals = $event.detail.checked">
            {{ plan.removals.length }} früher importierte Schicht(en) fehlen in dieser Fassung und werden entfernt
          </ion-checkbox>
        </div>

        <div class="ion-padding">
          <ion-button expand="block" :disabled="busy" @click="save">Speichern</ion-button>
          <ion-button expand="block" fill="clear" @click="step = 'crop'">Zurück zum Zuschnitt</ion-button>
        </div>
      </div>

      <!-- Zuordnung einer Zelle -->
      <ion-modal :is-open="assign !== null" :initial-breakpoint="0.75" :breakpoints="[0, 0.75, 1]" @didDismiss="assign = null">
        <ion-content class="ion-padding">
          <h3>{{ assignTitle }}</h3>
          <p v-if="assignItem?.planStartTime && assignItem?.planEndTime" class="plan-times-note">
            Uhrzeiten im Plan: <strong>{{ assignItem.planStartTime }}–{{ assignItem.planEndTime }}</strong>
          </p>
          <p v-if="assignItem?.review" class="review-modal-note">
            Hinweis: {{ assignItem.review }}
          </p>
          <ion-button
            v-if="canAdoptPlanTimes"
            expand="block"
            color="primary"
            size="small"
            class="adopt-times-btn"
            @click="adoptPlanTimes"
          >
            Plan-Zeiten ({{ assignItem!.planStartTime }}–{{ assignItem!.planEndTime }}) für diesen Tag übernehmen
          </ion-button>
          <p v-if="assignItem && isUnassigned(assignItem)" class="muted">
            Das Kürzel „{{ assignItem.code }}“ ist keiner Vorlage zugeordnet. Wähle unten eine Vorlage oder:
          </p>
          <div v-if="assignItem && isUnassigned(assignItem)" class="unknown-actions">
            <ion-button expand="block" fill="outline" size="small" @click="createTemplateFor(assignItem)">
              <ion-icon slot="start" :icon="addOutline"></ion-icon>
              {{ isTimeLabel(assignItem.code) ? `Neue Vorlage für ${assignItem.code}` : `Neue Vorlage mit Kürzel „${assignItem.code}“` }}
            </ion-button>
            <ion-button v-if="assignItem.status !== 'skipped'" expand="block" fill="outline" size="small" color="medium" @click="skipItem">
              Diesmal überspringen
            </ion-button>
            <ion-button v-if="!isCombo(assignItem.code) && !isTimeLabel(assignItem.code)" expand="block" fill="clear" size="small" color="medium" @click="ignoreAlways(assignItem.code)">
              Kürzel „{{ assignItem.code }}“ immer ignorieren
            </ion-button>
          </div>
          <ion-item v-if="assignItem && isUnassigned(assignItem) && !isCombo(assignItem.code) && !isTimeLabel(assignItem.code)" lines="none">
            <ion-checkbox v-model="rememberCode" label-placement="end">Kürzel „{{ assignItem.code }}“ an der gewählten Vorlage merken</ion-checkbox>
          </ion-item>
          <ion-list>
            <ion-item v-for="t in templates" :key="t.id" button @click="choose(t.id!)">
              <div slot="start" class="color-dot" :style="{ backgroundColor: t.color }"></div>
              <ion-label>
                <h2>{{ t.name }}</h2>
                <p>{{ t.kind === 'absence' ? 'Abwesenheit' : `${t.startTime} - ${t.endTime}` }} · {{ (t.codes ?? []).join(', ') || 'ohne Kürzel' }}</p>
              </ion-label>
            </ion-item>
            <ion-item button @click="choose(null)">
              <ion-label><h2>Kein Eintrag (frei)</h2></ion-label>
            </ion-item>
          </ion-list>
        </ion-content>
      </ion-modal>
    </ion-content>
  </ion-page>
</template>

<script setup lang="ts">
import {
  IonPage, IonHeader, IonToolbar, IonTitle, IonContent, IonButtons, IonBackButton, IonButton, IonIcon,
  IonList, IonItem, IonLabel, IonNote, IonSelect, IonSelectOption, IonProgressBar, IonModal, IonCheckbox, IonToggle,
  toastController, alertController, onIonViewWillEnter
} from '@ionic/vue';
import { addOutline, cameraOutline, chevronDownOutline, imageOutline, informationCircleOutline, sparklesOutline } from 'ionicons/icons';
import { computed, onMounted, onUnmounted, ref, shallowRef } from 'vue';
import { useRouter } from 'vue-router';
import { db, Shift, ShiftType } from '../db';
import { shiftsForDay } from '../utils/dayShifts';
import { nextDayPartLabel, reachesNextDay } from '../utils/shiftParts';
import StripCropper from '../components/import/StripCropper.vue';
import { getImportProfile, saveImportProfile } from '../services/importSettingsService';
import { markLocalModified } from '../services/googleDriveService';
import { Raster, rotate90 } from '../import/raster';
import { ImageInputError, loadImageFile, rasterToCanvas } from '../import/imageInput';
import { CropBox, DEFAULT_CROP, exportStripJpeg } from '../import/stripCrop';
import { formatMonthLabel, getDaysInMonth, getNextMonth } from '../import/aiPrompt';
import { AiRecognitionAbortedError, AiRecognitionError, isAiRecognitionConfigured, recognizeScheduleStrip } from '../import/aiRecognizer';
import { DayProposal, ProposalItem, ignoreCodeIn, rematchUnknown, resolveShifts, timeMatches } from '../import/resolveShifts';
import { ImportPlan, PlannedShift, planImport } from '../import/importPlan';
import { normalizeShiftCode, parseShiftCode, sameShiftCode } from '../utils/shiftCodes';
import { sameEntry } from '../utils/tagList';

const router = useRouter();

type Step = 'source' | 'crop' | 'confirm';
const step = ref<Step>('source');
const busy = ref(false);
const busyText = ref('');

// ---------- Online-Status & KI-Konfiguration ----------
const isOnline = ref(typeof navigator === 'undefined' ? true : navigator.onLine);
const aiConfigured = isAiRecognitionConfigured();
const updateOnline = () => { isOnline.value = navigator.onLine; };
onMounted(() => {
  window.addEventListener('online', updateOnline);
  window.addEventListener('offline', updateOnline);
});
onUnmounted(() => {
  window.removeEventListener('online', updateOnline);
  window.removeEventListener('offline', updateOnline);
  cancelRecognition();
});

// ---------- Monat & Jahr (immer vorausgewählt: Folgemonat) ----------
const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
const nextMonth = getNextMonth();
const selectedMonth = ref(nextMonth.month);
const selectedYear = ref(nextMonth.year);
const baseYear = new Date().getFullYear();
const yearOptions = Array.from({ length: 4 }, (_, i) => baseYear - 1 + i);

const monthKey = computed(() => `${selectedYear.value}-${String(selectedMonth.value).padStart(2, '0')}`);
const monthLabel = computed(() => formatMonthLabel(selectedYear.value, selectedMonth.value));
const daysInMonth = computed(() => getDaysInMonth(selectedYear.value, selectedMonth.value));
const overwriteMonth = ref(false);

const onToggleOverwriteMonth = async (event: CustomEvent) => {
  const checked = Boolean(event.detail.checked);
  if (!checked) {
    overwriteMonth.value = false;
    return;
  }
  if (overwriteMonth.value) return;
  const alert = await alertController.create({
    header: 'Alle Einträge überschreiben?',
    message: `Bist du sicher? Das löscht beim Speichern alle vorhandenen Daten für ${monthLabel.value}!`,
    buttons: [
      { text: 'Abbrechen', role: 'cancel' },
      { text: 'Ja, überschreiben', role: 'destructive', cssClass: 'alert-button-danger' }
    ]
  });
  await alert.present();
  const { role } = await alert.onDidDismiss();
  if (role === 'destructive') {
    overwriteMonth.value = true;
  } else {
    overwriteMonth.value = false;
    // Ionic-Toggle visuell zurücksetzen, da das DOM-Element bereits auf checked gesprungen ist
    const toggleEl = event.target as (HTMLElement & { checked: boolean }) | null;
    if (toggleEl) toggleEl.checked = false;
  }
};

// ---------- Einstellungen und Vorlagen ----------
const templates = ref<ShiftType[]>([]);
const ignoreCodes = ref<string[]>([]);
const explainTemplates = ref(false);

onIonViewWillEnter(async () => {
  templates.value = await db.shiftTypes.orderBy('order').toArray();
  const profile = await getImportProfile();
  ignoreCodes.value = profile.ignoreCodes;
  // Zurück vom Anlegen einer Vorlage: unbekannte Kürzel, die jetzt passen, zuordnen
  if (step.value === 'confirm' && rematchUnknown(proposals.value, templates.value)) await refreshPlan();
});

// ---------- Bild & Zuschnitt ----------
const cameraInput = ref<HTMLInputElement | null>(null);
const fileInput = ref<HTMLInputElement | null>(null);
const image = shallowRef<Raster | null>(null);
const crop = ref<CropBox>({ ...DEFAULT_CROP });
const angle = ref(0);

const toast = async (message: string, color = 'medium') => {
  const t = await toastController.create({ message, duration: 4000, color });
  await t.present();
};

const onFile = async (event: Event) => {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  try {
    busy.value = true;
    busyText.value = 'Bild wird geladen …';
    image.value = await loadImageFile(file);
    crop.value = { ...DEFAULT_CROP };
    angle.value = 0;
    step.value = 'crop';
  } catch (error) {
    await toast(error instanceof ImageInputError ? error.message : 'Das Bild konnte nicht verarbeitet werden.', 'danger');
  } finally {
    busy.value = false;
  }
};

const rotate = (direction: 'cw' | 'ccw') => {
  if (!image.value) return;
  image.value = rotate90(image.value, direction);
  crop.value = { ...DEFAULT_CROP };
  angle.value = 0;
};

const reset = () => {
  image.value = null;
  crop.value = { ...DEFAULT_CROP };
  angle.value = 0;
  step.value = 'source';
  proposals.value = [];
  plan.value = null;
};

// ---------- KI-Erkennung & Warte-Modal ----------
const proposals = ref<DayProposal[]>([]);
const plan = ref<ImportPlan | null>(null);
const applyRemovals = ref(true);

const RECOGNITION_QUIPS = [
  'Entziffere Früh-, Spät- und Nachtdienste\u00A0…',
  'Zähle die Wochenenden ganz genau durch\u00A0…',
  'Drücke die Daumen für ein freies Wochenende\u00A0…',
  'Brühe kurz einen virtuellen Kaffee für die Nachtschicht\u00A0…',
  'Prüfe, ob die Nachtschicht wieder um 23:57 endet\u00A0…',
  'Suche nach versteckten Urlaubstagen\u00A0…',
  'Schaue genau hin, ob da eine 0 oder ein O steht\u00A0…',
  'Bügle gedanklich die Papierfalten aus dem Plan\u00A0…',
  'Sortiere Spalten, Kürzel und Uhrzeiten\u00A0…',
  'Prüfe jede Spalte doppelt – von links und von rechts\u00A0…',
  'Enträtsle eventuelle Handschrift-Notizen\u00A0…',
  'Entziffere Kugelschreiber-Korrekturen mit kriminalistischem Spürsinn\u00A0…',
  'Übersetze handgekritzelte Änderungen aus der Dienstplan-Hieroglyphenschrift\u00A0…',
  'Schaue hinter Durchstreichungen und gelbe Textmarker-Spuren\u00A0…',
  'Rätsle kurz über die Handschrift – Unsicheres markiere ich dir direkt\u00A0…',
  'Prüfe, welches neue Geheimkürzel sich die Planung diesmal ausgedacht hat\u00A0…',
  'F01, F02, FXX … ich bleibe den neuesten Schichtkürzeln auf der Spur\u00A0…',
  'Sortiere spontane Plan-Updates und kreative Kürzel-Varianten\u00A0…',
  'Vergleiche die Uhrzeiten mit deinen Vorlagen\u00A0…',
  'Mache aus Papier-Salat saubere Kalendereinträge\u00A0…',
  'Noch einen Augenblick – fast alle Tage sind im Kasten\u00A0…'
];

const recognizing = ref(false);
const activeQuip = ref(RECOGNITION_QUIPS[0]);
let recognitionAbort: AbortController | null = null;
let quipTimer: ReturnType<typeof setInterval> | null = null;

const shuffleQuips = (): string[] => {
  const list = [...RECOGNITION_QUIPS];
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
};

const startQuipRotation = () => {
  stopQuipRotation();
  const order = shuffleQuips();
  let idx = 0;
  activeQuip.value = order[0];
  quipTimer = setInterval(() => {
    idx = (idx + 1) % order.length;
    activeQuip.value = order[idx];
  }, 5200);
};

const stopQuipRotation = () => {
  if (quipTimer !== null) {
    clearInterval(quipTimer);
    quipTimer = null;
  }
};

const cancelRecognition = () => {
  stopQuipRotation();
  if (recognitionAbort) {
    recognitionAbort.abort();
    recognitionAbort = null;
  }
  recognizing.value = false;
};

const runRecognition = async () => {
  if (!image.value || recognizing.value) return;
  const controller = new AbortController();
  recognitionAbort = controller;
  recognizing.value = true;
  startQuipRotation();
  try {
    const source = rasterToCanvas(image.value);
    const strip = exportStripJpeg(source, crop.value, angle.value);
    const days = await recognizeScheduleStrip(strip, {
      year: selectedYear.value,
      month: selectedMonth.value,
      templates: templates.value,
      ignoreCodes: ignoreCodes.value
    }, { signal: controller.signal });
    if (controller.signal.aborted) return;
    proposals.value = resolveShifts(days, {
      templates: templates.value,
      ignoreCodes: ignoreCodes.value,
      year: selectedYear.value,
      month: selectedMonth.value
    });
    await refreshPlan();
    if (controller.signal.aborted) return;
    step.value = 'confirm';
  } catch (error) {
    if (error instanceof AiRecognitionAbortedError || controller.signal.aborted) return;
    console.error(error);
    const message = error instanceof AiRecognitionError ? error.message : 'Die KI-Erkennung ist fehlgeschlagen. Bitte erneut versuchen.';
    await toast(message, 'danger');
  } finally {
    if (recognitionAbort === controller) {
      recognitionAbort = null;
      stopQuipRotation();
      recognizing.value = false;
    }
  }
};

const refreshPlan = async () => {
  const existing = await db.shifts.where('date').startsWith(monthKey.value).toArray();
  const previous = plan.value;
  plan.value = planImport(
    proposals.value,
    templates.value,
    existing,
    previous?.importId ?? `import-${Date.now()}`,
    undefined,
    { overwriteMonth: overwriteMonth.value }
  );
  // Entscheidungen zu manuell geänderten importierten Schichten beibehalten
  if (previous && !overwriteMonth.value) for (const p of plan.value.planned) {
    const old = previous.planned.find(o => o.shift.date === p.shift.date && o.shift.shiftTypeId === p.shift.shiftTypeId);
    if (old) p.include = old.include;
  }
};

// ---------- Bestätigungsansicht ----------
const WEEKDAYS = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
const weekdayOf = (date: string) => WEEKDAYS[new Date(`${date}T12:00:00`).getDay()];
const templateOf = (id?: number) => templates.value.find(t => t.id === id);
const chipLabel = (item: ProposalItem) => {
  if (item.status === 'skipped') return `„${item.code}“ übersprungen`;
  const base = templateOf(item.shiftTypeId)?.name ?? `„${item.code}“ zuordnen`;
  return item.overrideTimes ? `${base} (${item.overrideTimes.startTime}–${item.overrideTimes.endTime})` : base;
};
const chipStyle = (item: ProposalItem) => {
  const color = templateOf(item.shiftTypeId)?.color;
  return color ? { borderColor: color, backgroundColor: item.kind === 'absence' ? 'transparent' : `${color}22` } : {};
};
// Schichten des Vortags, die über Mitternacht in diesen Tag reichen: am Folgetag ausgegraut ein zweites Mal zeigen
const carriedInto = (date: string): Shift[] =>
  shiftsForDay((plan.value?.planned ?? []).map(p => p.shift), date, reachesNextDay)
    .filter(e => e.fromPreviousDay)
    .map(e => e.shift);
// Gleiche Begriffe wie in der Vorlagen-Verwaltung: „2. Schichthälfte“, sonst Hinweis auf den Vortag
const carriedHint = (shift: Shift) => (nextDayPartLabel(shift) === '2. Schichthälfte' ? '2. Schichthälfte' : 'vom Vortag');
const carriedStyle = (shift: Shift) => {
  const color = templateOf(shift.shiftTypeId)?.color;
  return color ? { borderColor: color } : {};
};
const dayIsUncertain = (day: DayProposal) => day.uncertainEmpty || day.items.some(i => i.status === 'uncertain' || i.status === 'unknown');
const reviewNotesOf = (day: DayProposal) =>
  [...new Set(day.items.filter(i => i.status !== 'ok' && i.status !== 'skipped' && i.review).map(i => i.review!))];
// Kürzel ohne Vorlage: unbekannt oder bewusst übersprungen
const isUnassigned = (item: ProposalItem) => item.status === 'unknown' || item.status === 'skipped';
const conflictsOf = (date: string): PlannedShift[] => plan.value?.planned.filter(p => p.shift.date === date && p.manualConflicts.length) ?? [];
const manuallyChangedOf = (date: string): PlannedShift[] => plan.value?.planned.filter(p => p.shift.date === date && p.manuallyChanged) ?? [];
const isCombo = (code: string) => parseShiftCode(code)?.type === 'combo';
const isTimeLabel = (code: string) => /^\d{2}:\d{2}–\d{2}:\d{2}$/.test(code);

const assign = ref<{ day: number; item: number } | null>(null);
const rememberCode = ref(true);
const assignItem = computed(() => assign.value && assign.value.item >= 0 ? proposals.value[assign.value.day].items[assign.value.item] : null);
const canAdoptPlanTimes = computed(() => {
  const item = assignItem.value;
  if (!item || !item.shiftTypeId || !item.planStartTime || !item.planEndTime || item.spansNextDay) return false;
  if (item.overrideTimes?.startTime === item.planStartTime && item.overrideTimes?.endTime === item.planEndTime) return false;
  const tpl = templateOf(item.shiftTypeId);
  if (!tpl || tpl.kind === 'absence' || tpl.isSplitShift || tpl.hasNightStandby) return false;
  return !timeMatches(tpl.startTime, item.planStartTime) || !timeMatches(tpl.endTime, item.planEndTime);
});
const adoptPlanTimes = async () => {
  const item = assignItem.value;
  if (!item || !item.planStartTime || !item.planEndTime) return;
  item.overrideTimes = { startTime: item.planStartTime, endTime: item.planEndTime };
  item.status = 'ok';
  item.review = undefined;
  assign.value = null;
  await refreshPlan();
};
const assignTitle = computed(() => {
  if (!assign.value) return '';
  const d = proposals.value[assign.value.day].date;
  return `${weekdayOf(d)} ${d.slice(8, 10)}.${d.slice(5, 7)}.: Zuordnung`;
});
const openAssign = (day: number, item: number) => { rememberCode.value = true; assign.value = { day, item }; };

const choose = async (shiftTypeId: number | null) => {
  if (!assign.value) return;
  const day = proposals.value[assign.value.day];
  const item = assignItem.value;
  if (shiftTypeId === null) {
    if (item) day.items.splice(assign.value.item, 1);
    day.uncertainEmpty = false;
  } else {
    const type = templateOf(shiftTypeId)!;
    let extraMatched = 0;
    if (item) {
      const rememberedCode = (item.status === 'unknown' || item.status === 'skipped') && rememberCode.value && !isCombo(item.code) && !isTimeLabel(item.code)
        ? item.code
        : null;
      if (rememberedCode) await rememberCodeAt(type, rememberedCode);
      Object.assign(item, { shiftTypeId, status: 'ok', kind: type.kind === 'absence' ? 'absence' : 'duty', review: undefined, overrideTimes: undefined });
      // Beim Merken eines Kürzels alle weiteren offenen Tage mit diesem Kürzel gleich mit zuordnen
      if (rememberedCode) extraMatched = rematchUnknown(proposals.value, templates.value);
    } else {
      day.items.push({ kind: type.kind === 'absence' ? 'absence' : 'duty', code: (type.codes ?? [])[0] ?? type.name, shiftTypeId, status: 'ok' });
      day.uncertainEmpty = false;
    }
    assign.value = null;
    await refreshPlan();
    if (extraMatched > 0) {
      await toast(`${extraMatched === 1 ? '1 weiterer Tag' : `${extraMatched} weitere Tage`} automatisch zugeordnet.`, 'success');
    }
    return;
  }
  assign.value = null;
  await refreshPlan();
};

// Diesmal nicht übernehmen (ohne Nachfrage beim Speichern); erneutes Antippen erlaubt doch eine Zuordnung
const skipItem = async () => {
  if (assignItem.value) assignItem.value.status = 'skipped';
  assign.value = null;
  await refreshPlan();
};

// Dauerhaft ignorieren: in die Ignorier-Liste der Einstellungen und an allen Tagen dieses Imports entfernen
const ignoreAlways = async (code: string) => {
  const profile = await getImportProfile();
  if (!profile.ignoreCodes.some(c => sameEntry(c, code))) {
    await saveImportProfile({ ...profile, ignoreCodes: [...profile.ignoreCodes, normalizeShiftCode(code)] });
  }
  ignoreCodes.value = (await getImportProfile()).ignoreCodes;
  const removed = ignoreCodeIn(proposals.value, code);
  assign.value = null;
  await refreshPlan();
  await toast(`„${code}“ wird ab jetzt ignoriert (${removed === 1 ? '1 Tag' : `${removed} Tage`} in diesem Plan). Rückgängig in Einstellungen → Dienstplan-Import.`);
};

// Neue Vorlage mit Kürzel / Art / Plan-Zeiten anlegen; beim Zurückkehren werden passende Einträge automatisch zugeordnet
const createTemplateFor = async (item: ProposalItem) => {
  assign.value = null;
  const query: Record<string, string> = {};
  if (!isTimeLabel(item.code)) query.code = item.code;
  if (item.kind === 'absence') query.kind = 'absence';
  if (item.planStartTime && item.planEndTime && item.kind !== 'absence') {
    query.startTime = item.planStartTime;
    query.endTime = item.planEndTime;
  }
  await router.push({ path: '/shift-types/new', query });
};

// "Kürzel merken": an der gewählten Vorlage speichern, sofern es nirgends sonst vergeben ist
const rememberCodeAt = async (type: ShiftType, code: string) => {
  const owner = templates.value.find(t => t.id !== type.id && (t.codes ?? []).some(c => sameShiftCode(c, code)));
  if (owner) { await toast(`„${code}“ ist bereits bei „${owner.name}“ hinterlegt und wurde nicht gemerkt.`, 'warning'); return; }
  const codes = [...(type.codes ?? []), code];
  await db.shiftTypes.update(type.id!, { codes });
  type.codes = codes;
  markLocalModified();
};

const save = async () => {
  if (!plan.value) return;
  const unknown = proposals.value.flatMap(d => d.items).filter(i => i.status === 'unknown').length;
  if (unknown) {
    const alert = await alertController.create({
      header: 'Nicht zugeordnete Kürzel',
      message: unknown === 1
        ? 'Ein Kürzel ist keiner Vorlage zugeordnet und wird nicht übernommen.'
        : `${unknown} Kürzel sind keiner Vorlage zugeordnet und werden nicht übernommen.`,
      buttons: [{ text: 'Zurück', role: 'cancel' }, { text: 'Trotzdem speichern', role: 'confirm' }]
    });
    await alert.present();
    if ((await alert.onDidDismiss()).role !== 'confirm') return;
  }
  busy.value = true;
  busyText.value = 'Wird gespeichert …';
  try {
    const current = plan.value;
    await db.transaction('rw', db.shifts, async () => {
      if (overwriteMonth.value && current.removals.length) {
        await db.shifts.bulkDelete(current.removals.map(s => s.id!));
      }
      for (const p of current.planned) {
        if (!p.include) continue;
        await db.shifts.put(JSON.parse(JSON.stringify(p.shift)));
      }
      if (!overwriteMonth.value && applyRemovals.value) {
        await db.shifts.bulkDelete(current.removals.map(s => s.id!));
      }
    });
    markLocalModified();
    const count = current.planned.filter(p => p.include).length;
    await toast(`${count} Einträge übernommen.`, 'success');
    image.value = null;
    router.replace({ path: '/calendar', query: { month: monthKey.value } });
  } catch (error) {
    console.error(error);
    await toast('Speichern fehlgeschlagen.', 'danger');
  } finally {
    busy.value = false;
  }
};
</script>

<style scoped>
.explain {
  margin: 0 16px 16px;
}

.explain-toggle {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  min-height: 44px;
  padding: 0;
  background: none;
  border: none;
  color: var(--ion-color-primary);
  font-size: 0.95rem;
  text-align: left;
  cursor: pointer;
}

.explain-toggle span {
  flex: 1;
}

.explain-toggle ion-icon {
  font-size: 1.2rem;
  flex-shrink: 0;
}

.explain-toggle .chevron {
  transition: transform 0.25s ease;
}

.explain-toggle .chevron.open {
  transform: rotate(180deg);
}

.explain-collapse {
  display: grid;
  grid-template-rows: 0fr;
  opacity: 0;
  transition: grid-template-rows 0.3s ease, opacity 0.3s ease;
}

.explain-collapse.open {
  grid-template-rows: 1fr;
  opacity: 1;
}

.explain-inner {
  overflow: hidden;
  min-height: 0;
}

@media (prefers-reduced-motion: reduce) {
  .explain-collapse, .explain-toggle .chevron {
    transition: none;
  }
}

.explain-text {
  padding: 4px 12px 12px;
  border-left: 3px solid var(--ion-color-primary);
  font-size: 0.9rem;
  line-height: 1.45;
  color: var(--ion-color-step-800, #333333);
}

.explain-text p {
  margin: 8px 0;
}

.explain-text ul {
  margin: 8px 0;
  padding-left: 20px;
}

.explain-text li {
  margin-bottom: 6px;
}

.intro, .step-text {
  color: var(--ion-color-step-700, #4d4d4d);
  font-size: 0.95rem;
}

.hint {
  display: block;
  margin: 8px 16px 16px;
  font-size: 0.85rem;
}

.hint.inline-hint {
  margin: 0 0 12px;
}

.hint.warning {
  color: var(--ion-color-warning-shade);
}

.crop-header .step-text {
  margin: 12px 0 8px;
}

.privacy-note {
  display: block;
  margin-bottom: 12px;
  font-size: 0.82rem;
  line-height: 1.4;
  color: var(--ion-color-step-600, #666666);
}

.busy p {
  margin-bottom: 8px;
}

.recognition-modal {
  --width: min(90vw, 340px);
  --height: auto;
  --border-radius: 18px;
  --box-shadow: 0 12px 32px rgba(0, 0, 0, 0.25);
}

.recognition-dialog {
  padding: 24px 20px 20px;
  text-align: center;
  background: var(--ion-background-color);
  color: var(--ion-text-color);
}

.recognition-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 48px;
  height: 48px;
  border-radius: 50%;
  margin-bottom: 12px;
  background: rgba(var(--ion-color-primary-rgb), 0.14);
  color: var(--ion-color-primary);
}

.recognition-badge ion-icon {
  font-size: 26px;
}

.recognition-dialog h3 {
  margin: 0 0 16px;
  font-size: 1.1rem;
  font-weight: 600;
}

/* Hin und her wandernder Fortschrittsbalken */
.ping-pong-track {
  position: relative;
  width: 100%;
  height: 8px;
  border-radius: 999px;
  background: rgba(var(--ion-color-primary-rgb), 0.16);
  overflow: hidden;
  margin-bottom: 16px;
}

.ping-pong-bar {
  position: absolute;
  top: 0;
  left: 0;
  width: 32%;
  height: 100%;
  border-radius: 999px;
  background: var(--ion-color-primary);
  will-change: transform;
  animation: ping-pong 1.25s ease-in-out infinite alternate;
}

@keyframes ping-pong {
  from { transform: translate3d(0%, 0, 0); }
  to { transform: translate3d(212.5%, 0, 0); }
}

@keyframes ping-pong-pulse {
  from { opacity: 0.35; }
  to { opacity: 1; }
}

.quip-box {
  min-height: 48px;
  display: flex;
  align-items: center;
  justify-content: center;
  margin-bottom: 18px;
}

.quip-text {
  margin: 0;
  font-size: 0.92rem;
  line-height: 1.4;
  color: var(--ion-color-step-700, #4d4d4d);
}

.quip-fade-enter-active,
.quip-fade-leave-active {
  transition: opacity 0.25s ease, transform 0.25s ease;
}

.quip-fade-enter-from {
  opacity: 0;
  transform: translateY(4px);
}

.quip-fade-leave-to {
  opacity: 0;
  transform: translateY(-4px);
}

@media (prefers-reduced-motion: reduce) {
  .ping-pong-bar {
    /* Bei „Bewegung reduzieren“ (z. B. iOS) sanft pulsieren statt eingefroren zu wirken */
    left: 34%;
    animation: ping-pong-pulse 1.6s ease-in-out infinite alternate;
  }
  .quip-fade-enter-active,
  .quip-fade-leave-active {
    transition: none;
  }
}

.date-cell {
  display: flex;
  flex-direction: column;
  align-items: center;
  align-self: flex-start;
  padding-top: 8px;
  width: 36px;
  font-size: 0.9rem;
}

.weekday {
  font-size: 0.75rem;
  color: var(--ion-color-step-600, #666666);
}

.items {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  padding: 6px 0;
  width: 100%;
}

.chip {
  border: 2px solid var(--ion-color-step-300, #c8c8c8);
  border-radius: 16px;
  padding: 6px 12px;
  min-height: 36px;
  background: var(--ion-background-color);
  color: var(--ion-text-color);
  font-size: 0.9rem;
}

.chip.uncertain {
  border-style: dashed;
  border-color: var(--ion-color-warning) !important;
}

.chip.unknown {
  border-color: var(--ion-color-danger) !important;
  color: var(--ion-color-danger);
}

/* Fortsetzung einer Schicht vom Vortag: nur Anzeige, nicht antippbar */
.chip.carried {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  border-style: dashed;
  /* 0.6 statt 0.5, damit der Text noch ausreichend Kontrast hat */
  opacity: 0.6;
  pointer-events: none;
}

.carried-hint {
  font-size: 0.8em;
}

.chip.skipped {
  border-style: dashed;
  color: var(--ion-color-step-500, #808080);
  text-decoration: line-through;
}

.unknown-actions {
  margin: 8px 0 12px;
}

.chip.free {
  color: var(--ion-color-step-500, #808080);
}

.flag {
  display: inline-block;
  margin-right: 4px;
  padding: 0 5px;
  border-radius: 8px;
  background: var(--ion-color-warning);
  color: var(--ion-color-warning-contrast);
  font-weight: bold;
  font-size: 0.75rem;
}

.confirm-row {
  --border-color: var(--ion-color-step-250, rgba(128, 128, 128, 0.35));
}

/* Jede zweite Zeile leicht abdunkeln, damit direkt aufeinanderfolgende Tage (auch gelb markierte) klar getrennt bleiben */
.confirm-row.even-row {
  --background: rgba(0, 0, 0, 0.045);
}

.confirm-row.uncertain-row {
  --background: rgba(255, 196, 9, 0.11);
}

.confirm-row.uncertain-row.even-row {
  --background: rgba(204, 152, 0, 0.19);
}

:global(html.dark) .confirm-row {
  --border-color: rgba(255, 255, 255, 0.16);
}

:global(html.dark) .confirm-row.even-row {
  --background: #121212;
}

:global(html.dark) .confirm-row.uncertain-row {
  --background: rgba(255, 196, 9, 0.14);
}

:global(html.dark) .confirm-row.uncertain-row.even-row {
  --background: rgba(255, 196, 9, 0.06);
}

.review-note {
  width: 100%;
  font-size: 0.8rem;
  color: var(--ion-color-warning-shade);
}

.plan-times-note {
  margin: 4px 0 8px;
  font-size: 0.9rem;
}

.adopt-times-btn {
  margin-bottom: 12px;
}

.review-modal-note {
  margin: 4px 0 12px;
  font-size: 0.88rem;
  color: var(--ion-color-warning-shade);
}

.removals-row {
  margin-top: 12px;
}

.conflict {
  width: 100%;
  font-size: 0.85rem;
}

.conflict-warning {
  width: 100%;
  margin-top: 4px;
  padding: 6px 8px;
  border-radius: 6px;
  background: rgba(var(--ion-color-warning-rgb), 0.16);
  border-left: 3px solid var(--ion-color-warning);
  color: var(--ion-text-color);
  font-size: 0.8rem;
  line-height: 1.35;
}

.overwrite-toggle-label {
  white-space: normal;
  font-size: 0.9rem;
  line-height: 1.3;
}

.confirm-overwrite-hint {
  margin: 12px 16px 4px;
}

.muted {
  color: var(--ion-color-step-600, #666666);
  font-size: 0.85rem;
}

.color-dot {
  width: 16px;
  height: 16px;
  border-radius: 50%;
}

/* Lange Checkbox-Texte umbrechen statt am Bildschirmrand abschneiden */
ion-checkbox::part(label) {
  white-space: normal;
}
</style>
