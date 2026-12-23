<template>
  <ion-modal
    :is-open="shift !== null"
    :initial-breakpoint="1"
    :breakpoints="[0, 1]"
    class="shift-edit-modal"
    @didDismiss="onDidDismiss"
  >
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start">
          <ion-button aria-label="Abbrechen" @click="emit('close')">
            <ion-icon slot="icon-only" :icon="closeOutline"></ion-icon>
          </ion-button>
        </ion-buttons>
        <ion-title>Schicht bearbeiten</ion-title>
        <ion-buttons slot="end">
          <ion-button :strong="true" :disabled="!form" @click="save">Speichern</ion-button>
        </ion-buttons>
      </ion-toolbar>
    </ion-header>

    <ion-content v-if="form" class="ion-padding-bottom">
      <p class="ion-padding-horizontal date-line">{{ dateLabel }}</p>

      <ion-list>
        <ion-item>
          <ion-select
            :value="form.shiftTypeId"
            label="Vorlage"
            label-placement="stacked"
            interface="action-sheet"
            cancel-text="Abbrechen"
            :placeholder="form.name"
            @ionChange="onTypeChange($event.detail.value)"
          >
            <ion-select-option v-for="type in shiftTypes" :key="type.id" :value="type.id">{{ type.name }}</ion-select-option>
          </ion-select>
        </ion-item>

        <template v-if="!isAbsenceForm">
          <ion-item>
            <ion-label position="stacked">Beginn</ion-label>
            <ion-datetime-button datetime="shiftEditStart"></ion-datetime-button>
            <ion-modal :keep-contents-mounted="true">
              <ion-datetime id="shiftEditStart" presentation="time" hour-cycle="h23" v-model="form.startTime"></ion-datetime>
            </ion-modal>
          </ion-item>

          <ion-item>
            <ion-label position="stacked">Ende</ion-label>
            <ion-datetime-button datetime="shiftEditEnd"></ion-datetime-button>
            <ion-modal :keep-contents-mounted="true">
              <ion-datetime id="shiftEditEnd" presentation="time" hour-cycle="h23" v-model="form.endTime"></ion-datetime>
            </ion-modal>
          </ion-item>

          <ion-item>
            <ion-input
              v-model.number="form.pauseMinutes"
              class="shift-pause-input"
              type="number"
              inputmode="numeric"
              min="0"
              label="Pause (Minuten)"
              label-placement="stacked"
            ></ion-input>
          </ion-item>

          <template v-if="form.isNightStandby">
            <ion-item>
              <ion-label position="stacked">Bereitschaft Beginn</ion-label>
              <ion-datetime-button datetime="shiftEditStandbyStart"></ion-datetime-button>
              <ion-modal :keep-contents-mounted="true">
                <ion-datetime id="shiftEditStandbyStart" presentation="time" hour-cycle="h23" v-model="form.nightStandbyStartTime"></ion-datetime>
              </ion-modal>
            </ion-item>
            <ion-item>
              <ion-label position="stacked">Bereitschaft Ende</ion-label>
              <ion-datetime-button datetime="shiftEditStandbyEnd"></ion-datetime-button>
              <ion-modal :keep-contents-mounted="true">
                <ion-datetime id="shiftEditStandbyEnd" presentation="time" hour-cycle="h23" v-model="form.nightStandbyEndTime"></ion-datetime>
              </ion-modal>
            </ion-item>
          </template>

          <template v-if="form.isSplitShift">
            <ion-item>
              <ion-label position="stacked">2. Teil Beginn</ion-label>
              <ion-datetime-button datetime="shiftEditSplitStart"></ion-datetime-button>
              <ion-modal :keep-contents-mounted="true">
                <ion-datetime id="shiftEditSplitStart" presentation="time" hour-cycle="h23" v-model="form.splitStartTime"></ion-datetime>
              </ion-modal>
            </ion-item>
            <ion-item>
              <ion-label position="stacked">2. Teil Ende</ion-label>
              <ion-datetime-button datetime="shiftEditSplitEnd"></ion-datetime-button>
              <ion-modal :keep-contents-mounted="true">
                <ion-datetime id="shiftEditSplitEnd" presentation="time" hour-cycle="h23" v-model="form.splitEndTime"></ion-datetime>
              </ion-modal>
            </ion-item>
          </template>

          <div v-if="differsFromType" class="custom-times-note">
            <p>
              <ion-icon :icon="timeOutline" aria-hidden="true"></ion-icon>
              Von Vorlage abweichende Zeiten
            </p>
            <ion-button size="small" fill="outline" color="dark" @click="resetTimes">
              Zeiten der Vorlage übernehmen
            </ion-button>
          </div>

          <ion-item>
            <ion-icon slot="start" :icon="locationOutline"></ion-icon>
            <ion-input
              v-model="form.location"
              class="shift-location-input"
              label="Ort"
              label-placement="stacked"
              :placeholder="workLocation ? `Arbeitsort: ${workLocation}` : 'Kein Arbeitsort eingestellt'"
              helper-text="Nur ausfüllen, wenn diese Schicht woanders stattfindet. Leer = Arbeitsort aus den Einstellungen."
              :clear-input="true"
            ></ion-input>
          </ion-item>
        </template>
      </ion-list>

      <div class="ion-padding">
        <ion-button expand="block" fill="outline" color="danger" @click="emit('delete', form.id!)">
          <ion-icon slot="start" :icon="trashOutline"></ion-icon>
          Schicht löschen
        </ion-button>
      </div>
    </ion-content>
  </ion-modal>
</template>

<script setup lang="ts">
/**
 * Bearbeiten einer eingetragenen Schicht (PRD schicht-bearbeiten, ADR 0018):
 * andere Vorlage wählen, von der Vorlage abweichende Zeiten und einen abweichenden Ort eintragen.
 */
import {
  IonButton, IonButtons, IonContent, IonDatetime, IonDatetimeButton, IonHeader, IonIcon, IonInput, IonItem,
  IonLabel, IonList, IonModal, IonSelect, IonSelectOption, IonTitle, IonToolbar
} from '@ionic/vue';
import { closeOutline, locationOutline, timeOutline, trashOutline } from 'ionicons/icons';
import { computed, ref, watch } from 'vue';
import { db, Shift, ShiftType } from '../db';
import { markLocalModified } from '../services/googleDriveService';
import { applyShiftType, isAbsence, timesDifferFromType } from '../utils/shiftFactory';
import { formatToHHmm } from '../utils/timeUtils';

const props = defineProps<{
  shift: Shift | null;
  shiftTypes: ShiftType[];
  workLocation: string;
}>();

const emit = defineEmits<{
  (e: 'close'): void;
  (e: 'delete', id: number): void;
}>();

// Arbeitskopie; erst beim Speichern in die Datenbank
const form = ref<Shift | null>(null);
watch(() => props.shift, (shift) => {
  form.value = shift ? { ...shift, location: shift.location ?? '' } : null;
}, { immediate: true });

const typeOfForm = computed(() => props.shiftTypes.find(t => t.id === form.value?.shiftTypeId));
const isAbsenceForm = computed(() => (form.value ? isAbsence(form.value) : false));
const differsFromType = computed(() => {
  if (!form.value || !typeOfForm.value) return false;
  return timesDifferFromType(normalized(form.value), typeOfForm.value);
});

const dateLabel = computed(() => {
  if (!form.value) return '';
  const [y, m, d] = form.value.date.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('de-DE', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' });
});

// ion-datetime liefert je nach Plattform auch ISO-Zeitpunkte: einheitlich als HH:mm speichern
function normalized(shift: Shift): Shift {
  const hhmm = (t?: string) => (t ? formatToHHmm(t).slice(0, 5) : t);
  return {
    ...shift,
    startTime: isAbsence(shift) ? '' : hhmm(shift.startTime) ?? '',
    endTime: isAbsence(shift) ? '' : hhmm(shift.endTime) ?? '',
    nightStandbyStartTime: hhmm(shift.nightStandbyStartTime),
    nightStandbyEndTime: hhmm(shift.nightStandbyEndTime),
    splitStartTime: hhmm(shift.splitStartTime),
    splitEndTime: hhmm(shift.splitEndTime),
    pauseMinutes: Math.max(0, Number(shift.pauseMinutes) || 0)
  };
}

// Nur auf das eigene Schließen reagieren: didDismiss der eingebetteten Zeit-Auswahl (ion-modal) steigt sonst bis hierher auf
const onDidDismiss = (event: Event) => {
  if (event.target === event.currentTarget) emit('close');
};

const onTypeChange = (typeId: number) => {
  const type = props.shiftTypes.find(t => t.id === typeId);
  if (!form.value || !type || type.id === form.value.shiftTypeId) return;
  form.value = { ...applyShiftType(form.value, type), location: isAbsence(type) ? '' : form.value.location };
};

const resetTimes = () => {
  if (!form.value || !typeOfForm.value) return;
  form.value = { ...applyShiftType(form.value, typeOfForm.value), location: form.value.location };
};

const save = async () => {
  if (!form.value?.id) return;
  const shift = normalized(form.value);
  const type = typeOfForm.value;
  const location = shift.location?.trim();
  const updated: Shift = {
    ...shift,
    location: !isAbsence(shift) && location ? location : undefined,
    customTimes: type && timesDifferFromType(shift, type) ? true : undefined,
    updatedAt: new Date().toISOString(),
    lastChangeBy: 'manual'
  };
  // Dexie speichert keine Vue-Proxies: als einfaches Objekt schreiben
  await db.shifts.put(JSON.parse(JSON.stringify(updated)));
  markLocalModified();
  emit('close');
};
</script>

<style scoped>
.date-line {
  margin: 12px 0 0;
  color: var(--ion-color-medium);
  font-size: 0.9rem;
}

.custom-times-note {
  margin: 12px 16px;
  padding: 10px 12px;
  border-radius: 10px;
  background: rgba(var(--ion-color-warning-rgb), 0.18);
  border: 1px solid rgba(var(--ion-color-warning-rgb), 0.6);
}

.custom-times-note p {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 0 0 8px;
  font-size: 0.9rem;
  font-weight: 600;
}

.custom-times-note ion-icon {
  flex: none;
  font-size: 1.2em;
  color: var(--ion-color-warning-shade);
}
</style>
