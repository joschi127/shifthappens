<template>
  <ion-page>
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start">
          <ion-back-button default-href="/home"></ion-back-button>
        </ion-buttons>
        <ion-title>Einstellungen</ion-title>
      </ion-toolbar>
    </ion-header>

    <ion-content>
      <ion-list :inset="true">
        <ion-list-header>
          <ion-label>Erscheinungsbild</ion-label>
        </ion-list-header>

        <ion-item button @click="toggleDarkMode">
          <ion-icon slot="start" :icon="isDarkMode ? moon : sunny"></ion-icon>
          <ion-label>
            <h2>Dark Mode</h2>
            <p>Zwischen hellem und dunklem Design umschalten.</p>
          </ion-label>
          <ion-toggle slot="end" :checked="isDarkMode" @click.stop @ionChange="onToggleDark"></ion-toggle>
        </ion-item>
      </ion-list>

      <ion-list :inset="true">
        <ion-list-header>
          <ion-label>Arbeitsplatz</ion-label>
        </ion-list-header>

        <ion-item>
          <ion-icon slot="start" :icon="locationOutline"></ion-icon>
          <ion-input
            v-model="workLocation"
            class="work-location-input"
            label="Arbeitsort"
            label-placement="stacked"
            placeholder="z. B. Klinikum, Hauptstraße 1, 12345 Musterstadt"
            helper-text="Adresse deines Arbeitsplatzes. Wird als Ort in den Schicht-Terminen des geteilten Kalenders und des .ics-Exports verwendet."
            autocomplete="street-address"
            :clear-input="true"
            @ionChange="handleSaveWorkLocation"
          ></ion-input>
        </ion-item>
      </ion-list>

      <ion-list :inset="true">
        <ion-list-header>
          <ion-label>Dienstplan-Import</ion-label>
        </ion-list-header>

        <ion-item>
          <div class="settings-field">
            <ion-label position="stacked">Kürzel ohne Eintrag</ion-label>
            <tag-list-input
              :model-value="importProfile.ignoreCodes"
              placeholder="z.B. X"
              @update:model-value="updateProfile({ ignoreCodes: $event })"
            ></tag-list-input>
            <ion-note class="field-help">
              Kürzel aus dem Papier-Dienstplan, für die nichts eingetragen werden soll, z. B. „X“.
              Urlaub, Krankheit oder Fortbildung (U, K, FB) legst du dagegen als Schicht-Vorlage
              der Art „Abwesenheit“ an, damit sie im Kalender erscheinen.
            </ion-note>
          </div>
        </ion-item>

        <ion-item button router-link="/shift-types">
          <ion-icon slot="start" :icon="pricetagsOutline"></ion-icon>
          <ion-label>
            <h2>Schichtkürzel</h2>
            <p>Werden an den Schicht-Vorlagen gepflegt.</p>
          </ion-label>
        </ion-item>
      </ion-list>

      <ion-list :inset="true">
        <ion-list-header>
          <ion-label>Google Drive Synchronisation</ion-label>
        </ion-list-header>

        <ion-item>
          <ion-icon slot="start" :icon="cloudDownloadOutline"></ion-icon>
          <ion-label>
            <h2>Verbindungsstatus</h2>
            <p>{{ connectionStatus }}</p>
          </ion-label>
          <ion-button v-if="isConnected && needsReauth" slot="end" color="warning" size="small" @click="reconnectAndSync">
            Anmelden
          </ion-button>
          <ion-button slot="end" :color="isConnected ? 'danger' : 'primary'" size="small" @click="handleGoogleAuth">
            {{ isConnected ? 'Trennen' : 'Verbinden' }}
          </ion-button>
        </ion-item>

        <ion-item>
          <ion-icon slot="start" :icon="syncOutline"></ion-icon>
          <ion-label>
            <h2>Automatische Synchronisierung</h2>
            <p>Regelmäßiger Sync im Hintergrund</p>
          </ion-label>
          <ion-toggle slot="end" :checked="autoSyncEnabled" @ionChange="onToggleAutoSync"></ion-toggle>
        </ion-item>

        <ion-item button @click="handleManualSync" :disabled="!isConnected">
          <ion-icon slot="start" :icon="refreshOutline"></ion-icon>
          <ion-label>
            <h2>Jetzt synchronisieren</h2>
            <p>Manuellen Sync mit Google Drive ausführen</p>
          </ion-label>
        </ion-item>

        <ion-item>
          <ion-label>
            <h2>Letzte Synchronisation</h2>
            <p>{{ lastSyncTime ? `${lastSyncTime} (${lastSyncDirection})` : 'Noch nie' }}</p>
          </ion-label>
        </ion-item>
      </ion-list>

      <ion-list :inset="true">
        <ion-list-header>
          <ion-label>Kalender teilen (ICS)</ion-label>
        </ion-list-header>


        <ion-item>
          <ion-icon slot="start" :icon="linkOutline"></ion-icon>
          <ion-label>
            <h2>Kalender-Abo (automatisch)</h2>
            <p>{{ shareStatusText }}</p>
          </ion-label>
          <ion-button
            v-if="!calendarShareEnabled"
            slot="end"
            size="small"
            :disabled="!isConnected || !shareConfigured || calendarShareBusy"
            @click="handleEnableShare"
          >
            Aktivieren
          </ion-button>
        </ion-item>

        <template v-if="calendarShareEnabled && calendarShareUrl">
          <ion-item>
            <div class="share-box">
              <ion-note class="field-help">
                Read-only Abo-Link (Schichtnamen, Zeiten und Arbeitsort, niemals Notizen). Wer diesen Link kennt, sieht den Plan und den Arbeitsort.
              </ion-note>
              <div class="share-url-preview">{{ calendarShareUrl }}</div>
              <div class="share-actions">
                <ion-button size="small" @click="handleCopyShareUrl">
                  <ion-icon slot="start" :icon="copyOutline"></ion-icon>
                  Kopieren
                </ion-button>
                <ion-button v-if="canWebShare" size="small" fill="outline" @click="handleWebShareUrl">
                  <ion-icon slot="start" :icon="shareSocialOutline"></ion-icon>
                  Teilen
                </ion-button>
                <ion-button
                  size="small"
                  fill="outline"
                  :disabled="calendarShareBusy"
                  @click="handlePublishShareNow"
                >
                  <ion-icon slot="start" :icon="refreshOutline"></ion-icon>
                  Aktualisieren
                </ion-button>
              </div>
              <details class="share-guide">
                <summary>Anleitung zum Abonnieren</summary>
                <ul>
                  <li><strong>Android (lokal ohne Google):</strong> App <em>ICSx⁵</em> (F-Droid / Play Store) → „+“ → Link einfügen. Erscheint schreibgeschützt in deiner Kalender-App.</li>
                  <li><strong>mailbox.org:</strong> Im Web-Kalender → „Von URL (iCal) abonnieren“ → Link einfügen.</li>
                  <li><strong>Apple Kalender:</strong> Kalender → „Kalender hinzufügen“ → „Kalenderabonnement“ → Link einfügen.</li>
                  <li><strong>Google Kalender / Outlook:</strong> Im Web unter „Weitere Kalender → Per URL“ bzw. „Aus dem Web abonnieren“.</li>
                </ul>
              </details>
            </div>
          </ion-item>

          <ion-item button :disabled="calendarShareBusy" @click="handleResetShareLink">
            <ion-icon slot="start" :icon="refreshOutline"></ion-icon>
            <ion-label>
              <h2>Abo-Link zurücksetzen</h2>
              <p>Löscht den alten Link und erstellt einen neuen.</p>
            </ion-label>
          </ion-item>

          <ion-item button :disabled="calendarShareBusy" @click="handleDisableShare">
            <ion-icon slot="start" color="danger" :icon="trashOutline"></ion-icon>
            <ion-label color="danger">
              <h2>Freigabe deaktivieren</h2>
              <p>Löscht die geteilte Kalenderdatei sofort.</p>
            </ion-label>
          </ion-item>
        </template>

        <ion-item v-if="calendarShareError">
          <ion-note color="danger" class="field-help">{{ calendarShareError }}</ion-note>
        </ion-item>

        <ion-item button @click="handleIcsExport">
          <ion-icon slot="start" :icon="calendarOutline"></ion-icon>
          <ion-label>
            <h2>Dienstplan als .ics exportieren</h2>
            <p>Einmalige Kalenderdatei teilen oder speichern (ohne Notizen, offline).</p>
          </ion-label>
        </ion-item>
      </ion-list>

      <ion-list :inset="true">
        <ion-list-header>
          <ion-label>Datensicherung (Lokal)</ion-label>
        </ion-list-header>

        <ion-item button @click="handleExport">
          <ion-icon slot="start" :icon="cloudDownloadOutline"></ion-icon>
          <ion-label>
            <h2>Backup exportieren</h2>
            <p>Speichert alle Schichten und Vorlagen als JSON-Datei.</p>
          </ion-label>
        </ion-item>

        <ion-item button @click="triggerFileInput">
          <ion-icon slot="start" :icon="cloudUploadOutline"></ion-icon>
          <ion-label>
            <h2>Backup importieren</h2>
            <p>Stellt Daten aus einer JSON-Datei wieder her (Überschreibt vorhandene Daten!).</p>
          </ion-label>
          <input
            type="file"
            ref="fileInput"
            style="display: none"
            accept=".json"
            @change="handleImport"
          />
        </ion-item>
      </ion-list>

      <ion-list :inset="true">
        <ion-list-header>
          <ion-label>Zurücksetzen</ion-label>
        </ion-list-header>

        <ion-item button @click="handleDeleteAll">
          <ion-icon slot="start" color="danger" :icon="trashOutline"></ion-icon>
          <ion-label color="danger">
            <h2>Alle Daten und Einstellungen löschen</h2>
            <p>Entfernt Schichten, Vorlagen, Einstellungen und die Google-Verbindung von diesem Gerät.</p>
          </ion-label>
        </ion-item>
      </ion-list>

      <ion-list :inset="true">
        <ion-list-header>
          <ion-label>Über die App</ion-label>
        </ion-list-header>

        <ion-item button router-link="/licenses">
          <ion-icon slot="start" :icon="documentTextOutline"></ion-icon>
          <ion-label>
            <h2>Open-Source-Lizenzen</h2>
            <p>Verwendete Bibliotheken und ihre Lizenztexte.</p>
          </ion-label>
        </ion-item>
      </ion-list>

      <div class="ion-padding">
        <p class="ion-text-center version-text">
          ShiftHappens v1.0.0
        </p>
      </div>
    </ion-content>
  </ion-page>
</template>

<script setup lang="ts">
import {
  IonContent,
  IonHeader,
  IonPage,
  IonTitle,
  IonToolbar,
  IonList,
  IonListHeader,
  IonItem,
  IonLabel,
  IonIcon,
  IonButtons,
  IonBackButton,
  IonToggle,
  IonButton,
  IonNote,
  IonInput,
  alertController,
  loadingController,
  toastController
} from '@ionic/vue';
import {
  cloudDownloadOutline,
  cloudUploadOutline,
  documentTextOutline,
  trashOutline,
  moon,
  sunny,
  syncOutline,
  refreshOutline,
  pricetagsOutline,
  linkOutline,
  copyOutline,
  shareSocialOutline,
  calendarOutline,
  locationOutline
} from 'ionicons/icons';
import { ref, computed, onMounted, onUnmounted } from 'vue';
import { liveQuery, Subscription } from 'dexie';
import { db, ImportProfile } from '../db';
import TagListInput from '../components/TagListInput.vue';
import {
  DEFAULT_IMPORT_PROFILE,
  findShiftTypeByCode,
  getImportProfile,
  profileFromEntry,
  saveImportProfile
} from '../services/importSettingsService';
import { exportDatabase, importDatabase } from '../services/dbExportService';
import { deleteAllLocalData } from '../services/resetService';
import { isDarkMode, toggleDarkMode } from '../services/themeService';
import {
  isConnected,
  needsReauth,
  userEmail,
  autoSyncEnabled,
  lastSyncTime,
  lastSyncDirection,
  setAutoSync,
  loginToGoogle,
  logoutFromGoogle,
  reconnectAndSync,
  syncNow,
  ensureGoogleAccessToken
} from '../services/googleDriveService';
import {
  calendarShareEnabled,
  calendarShareUrl,
  calendarShareUpdatedAt,
  calendarShareBusy,
  calendarShareError,
  isCalendarShareConfigured,
  enableCalendarShare,
  publishSharedCalendarNow,
  resetCalendarShareLink,
  disableCalendarShare
} from '../services/calendarShareService';
import { downloadOrShareIcs } from '../utils/ics';
import { getWorkLocation, saveWorkLocation } from '../services/workplaceService';

const shareConfigured = isCalendarShareConfigured();
const canWebShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

const shareStatusText = computed(() => {
  if (!shareConfigured) return 'In dieser App-Konfiguration nicht eingerichtet.';
  if (!isConnected.value) return 'Voraussetzung: oben zuerst mit Google verbinden.';
  if (!calendarShareEnabled.value) return 'Erzeugt einen read-only Abo-Link (Schichtnamen, Zeiten und Arbeitsort, keine Notizen). Wer den Link kennt, sieht auch den Arbeitsort.';
  if (calendarShareUpdatedAt.value) {
    const dt = new Date(calendarShareUpdatedAt.value);
    const formatted = Number.isNaN(dt.getTime()) ? calendarShareUpdatedAt.value : dt.toLocaleString('de-DE');
    return `Aktiv · zuletzt aktualisiert: ${formatted}`;
  }
  return 'Aktiv';
});

const connectionStatus = computed(() => {
  if (!isConnected.value) return 'Nicht verbunden';
  if (needsReauth.value) return `Anmeldung abgelaufen (${userEmail.value}). Der automatische Sync ist pausiert.`;
  return `Verbunden als ${userEmail.value}`;
});

const fileInput = ref<HTMLInputElement | null>(null);

// Import-Profil live beobachten, damit Änderungen durch Sync/Backup-Import sofort sichtbar sind
const importProfile = ref<ImportProfile>({ ...DEFAULT_IMPORT_PROFILE });
let importProfileSubscription: Subscription | null = null;

onMounted(async () => {
  importProfileSubscription = liveQuery(() => db.importSettings.get('profile')).subscribe({
    next: (entry) => { importProfile.value = profileFromEntry(entry); }
  });
  workLocation.value = await getWorkLocation();
});

onUnmounted(() => importProfileSubscription?.unsubscribe());

const updateProfile = async (changes: Partial<ImportProfile>) => {
  // Ein Kürzel ohne Eintrag darf nicht gleichzeitig Schichtkürzel einer Vorlage sein
  for (const code of changes.ignoreCodes ?? []) {
    const owner = await findShiftTypeByCode(code);
    if (owner) {
      const toast = await toastController.create({
        message: `Das Kürzel „${code}“ ist bereits bei der Vorlage „${owner.name}“ hinterlegt.`,
        duration: 3000,
        color: 'warning'
      });
      await toast.present();
      return;
    }
  }
  // Aktuellen Stand aus der DB lesen: liveQuery aktualisiert importProfile asynchron,
  // bei schnell aufeinanderfolgenden Änderungen ginge sonst eine verloren
  await saveImportProfile({ ...(await getImportProfile()), ...changes });
};

const onToggleDark = (event: CustomEvent) => {
  if (isDarkMode.value !== event.detail.checked) {
    toggleDarkMode();
  }
};

const onToggleAutoSync = (event: CustomEvent) => {
  setAutoSync(event.detail.checked);
};

const handleGoogleAuth = async () => {
  if (isConnected.value) {
    logoutFromGoogle();
    const toast = await toastController.create({
      message: 'Von Google Drive getrennt.',
      duration: 2000,
      color: 'medium'
    });
    await toast.present();
  } else {
    const success = await loginToGoogle(true);
    if (success) {
      const toast = await toastController.create({
        message: `Verbunden als ${userEmail.value}`,
        duration: 2000,
        color: 'success'
      });
      await toast.present();
    }
  }
};

const handleManualSync = async () => {
  const loading = await loadingController.create({
    message: 'Synchronisiere mit Google Drive...'
  });
  await loading.present();

  const result = await syncNow(true);
  await loading.dismiss().catch(() => {});

  const toast = await toastController.create({
    message: result.message,
    duration: 3000,
    color: result.success ? 'success' : 'danger'
  });
  await toast.present();
};

const handleEnableShare = async () => {
  const loading = await loadingController.create({
    message: 'Kalender-Abo wird eingerichtet …'
  });
  await loading.present();
  try {
    const { reusedExisting } = await enableCalendarShare(ensureGoogleAccessToken);
    await loading.dismiss().catch(() => {});
    const toast = await toastController.create({
      message: reusedExisting
        ? 'Bestehender Abo-Link wurde übernommen und aktualisiert.'
        : 'Kalender-Abo aktiviert.',
      duration: 3000,
      color: 'success'
    });
    await toast.present();
  } catch {
    await loading.dismiss().catch(() => {});
    const toast = await toastController.create({
      message: calendarShareError.value || 'Aktivierung fehlgeschlagen.',
      duration: 4000,
      color: 'danger'
    });
    await toast.present();
  }
};

const handleCopyShareUrl = async () => {
  if (!calendarShareUrl.value) return;
  try {
    await navigator.clipboard.writeText(calendarShareUrl.value);
    const toast = await toastController.create({
      message: 'Abo-Link in die Zwischenablage kopiert.',
      duration: 2000,
      color: 'success'
    });
    await toast.present();
  } catch {
    const toast = await toastController.create({
      message: 'Kopieren fehlgeschlagen – Link bitte manuell markieren.',
      duration: 3000,
      color: 'warning'
    });
    await toast.present();
  }
};

const handleWebShareUrl = async () => {
  if (!calendarShareUrl.value || !canWebShare) return;
  try {
    await navigator.share({
      title: 'Dienstplan (Kalender-Abo)',
      text: 'Hier ist mein aktueller Dienstplan als Kalender-Abo (read-only):',
      url: calendarShareUrl.value
    });
  } catch (err: any) {
    if (err?.name !== 'AbortError') {
      const toast = await toastController.create({
        message: 'Teilen fehlgeschlagen.',
        duration: 2000,
        color: 'danger'
      });
      await toast.present();
    }
  }
};

const handlePublishShareNow = async () => {
  try {
    await publishSharedCalendarNow(ensureGoogleAccessToken, false);
    const toast = await toastController.create({
      message: 'Geteilter Kalender wurde aktualisiert.',
      duration: 2500,
      color: 'success'
    });
    await toast.present();
  } catch {
    const toast = await toastController.create({
      message: calendarShareError.value || 'Aktualisierung fehlgeschlagen.',
      duration: 4000,
      color: 'danger'
    });
    await toast.present();
  }
};

const handleResetShareLink = async () => {
  const alert = await alertController.create({
    header: 'Abo-Link zurücksetzen?',
    message: 'Der bisherige Link funktioniert danach sofort nicht mehr. Alle bestehenden Kalender-Abos müssen mit dem neuen Link neu eingerichtet werden.',
    buttons: [
      { text: 'Abbrechen', role: 'cancel' },
      { text: 'Zurücksetzen', role: 'destructive' }
    ]
  });
  await alert.present();
  if ((await alert.onDidDismiss()).role !== 'destructive') return;

  const loading = await loadingController.create({ message: 'Neuer Link wird erstellt …' });
  await loading.present();
  try {
    await resetCalendarShareLink(ensureGoogleAccessToken);
    await loading.dismiss().catch(() => {});
    const toast = await toastController.create({
      message: 'Neuer Abo-Link wurde erstellt.',
      duration: 3000,
      color: 'success'
    });
    await toast.present();
  } catch {
    await loading.dismiss().catch(() => {});
    const toast = await toastController.create({
      message: calendarShareError.value || 'Zurücksetzen fehlgeschlagen.',
      duration: 4000,
      color: 'danger'
    });
    await toast.present();
  }
};

const handleDisableShare = async () => {
  const alert = await alertController.create({
    header: 'Freigabe deaktivieren?',
    message: 'Die geteilte Kalenderdatei wird gelöscht. Bestehende Kalender-Abos erhalten danach keine Termine mehr.',
    buttons: [
      { text: 'Abbrechen', role: 'cancel' },
      { text: 'Deaktivieren', role: 'destructive' }
    ]
  });
  await alert.present();
  if ((await alert.onDidDismiss()).role !== 'destructive') return;

  const loading = await loadingController.create({ message: 'Freigabe wird beendet …' });
  await loading.present();
  try {
    await disableCalendarShare(ensureGoogleAccessToken);
    await loading.dismiss().catch(() => {});
    const toast = await toastController.create({
      message: 'Kalender-Freigabe deaktiviert.',
      duration: 2500,
      color: 'medium'
    });
    await toast.present();
  } catch {
    await loading.dismiss().catch(() => {});
    const toast = await toastController.create({
      message: calendarShareError.value || 'Deaktivieren fehlgeschlagen.',
      duration: 4000,
      color: 'danger'
    });
    await toast.present();
  }
};

// Arbeitsort (allgemeine Einstellung); gespeichert beim Verlassen des Feldes bzw. Leeren
const workLocation = ref('');
const handleSaveWorkLocation = async () => {
  await saveWorkLocation(workLocation.value ?? '');
  workLocation.value = await getWorkLocation();
};

const handleIcsExport = async () => {
  try {
    const [shifts, location] = await Promise.all([db.shifts.toArray(), getWorkLocation()]);
    const mode = await downloadOrShareIcs(shifts, { location });
    const toast = await toastController.create({
      message: mode === 'shared' ? 'Dienstplan (.ics) geteilt.' : 'Dienstplan (.ics) heruntergeladen.',
      duration: 2500,
      color: 'success'
    });
    await toast.present();
  } catch (err: any) {
    if (err?.name === 'AbortError') return;
    const toast = await toastController.create({
      message: 'ICS-Export fehlgeschlagen.',
      duration: 2500,
      color: 'danger'
    });
    await toast.present();
  }
};

const triggerFileInput = () => {
  fileInput.value?.click();
};

const handleExport = async () => {
  try {
    await exportDatabase();
    const toast = await toastController.create({
      message: 'Export erfolgreich gestartet.',
      duration: 2000,
      color: 'success'
    });
    await toast.present();
  } catch (error) {
    const toast = await toastController.create({
      message: 'Export fehlgeschlagen.',
      duration: 2000,
      color: 'danger'
    });
    await toast.present();
  }
};

// Alles löschen: zweistufig bestätigen, vorher Backup anbieten, danach App neu laden
const handleDeleteAll = async () => {
  // Mit Google Drive verbunden: ausdrücklich fragen, ob auch die Sicherung im Drive gelöscht werden soll
  // (standardmäßig nicht, sie ist das Sicherheitsnetz für einen Neuanfang)
  const connected = isConnected.value;
  const first = await alertController.create({
    header: 'Alle Daten löschen?',
    message: connected
      ? 'Alle Schichten, Schicht-Vorlagen und Einstellungen auf diesem Gerät werden endgültig gelöscht, die Verbindung '
        + 'zu Google Drive wird getrennt. Die Sicherung in deinem Google Drive bleibt erhalten, außer du hakst unten das Löschen an. '
        + 'Tipp: Exportiere vorher ein Backup.'
      : 'Alle Schichten, Schicht-Vorlagen und Einstellungen auf diesem Gerät werden endgültig gelöscht. '
        + 'Eine frühere Sicherung in Google Drive bleibt bestehen. Um auch sie zu löschen, verbinde dich vorher mit Google Drive '
        + 'oder entferne den Zugriff von ShiftHappens in deinem Google-Konto. Tipp: Exportiere vorher ein Backup.',
    inputs: connected
      ? [{ type: 'checkbox', label: 'Auch die Sicherung in Google Drive löschen', value: 'cloud', checked: false }]
      : [],
    buttons: [
      { text: 'Abbrechen', role: 'cancel' },
      { text: 'Backup exportieren', role: 'backup' },
      { text: 'Weiter', role: 'destructive', cssClass: 'alert-button-danger' }
    ]
  });
  await first.present();
  const { role, data } = await first.onDidDismiss();
  if (role === 'backup') { await handleExport(); return; }
  if (role !== 'destructive') return;
  const includeCloud = connected && Array.isArray(data?.values) && data.values.includes('cloud');

  const second = await alertController.create({
    header: 'Wirklich alles löschen?',
    message: includeCloud
      ? 'Die Daten auf diesem Gerät und die Sicherung in Google Drive werden gelöscht. Das kann nicht rückgängig gemacht werden.'
      : 'Das kann nicht rückgängig gemacht werden.',
    buttons: [
      { text: 'Abbrechen', role: 'cancel' },
      { text: 'Endgültig löschen', role: 'destructive', cssClass: 'alert-button-danger' }
    ]
  });
  await second.present();
  if ((await second.onDidDismiss()).role !== 'destructive') return;

  const loading = await loadingController.create({ message: 'Daten werden gelöscht …' });
  await loading.present();
  try {
    await deleteAllLocalData({ includeCloud });
    // Neu laden, damit alle Dienste mit leerem Zustand starten
    window.location.replace(import.meta.env.BASE_URL);
  } catch (error) {
    console.error(error);
    await loading.dismiss();
    const toast = await toastController.create({
      message: includeCloud
        ? 'Die Sicherung in Google Drive konnte nicht gelöscht werden. Es wurde nichts gelöscht, bitte erneut versuchen.'
        : 'Löschen fehlgeschlagen. Bitte erneut versuchen.',
      duration: 4000, color: 'danger'
    });
    await toast.present();
  }
};

const handleImport = async (event: Event) => {
  const target = event.target as HTMLInputElement;
  const file = target.files?.[0];
  if (!file) return;

  const alert = await alertController.create({
    header: 'Daten importieren?',
    message: 'Alle aktuellen Daten werden gelöscht und durch die Daten aus dem Backup ersetzt. Dieser Vorgang kann nicht rückgängig gemacht werden.',
    buttons: [
      {
        text: 'Abbrechen',
        role: 'cancel'
      },
      {
        text: 'Importieren',
        role: 'destructive',
        handler: async () => {
          const loading = await loadingController.create({
            message: 'Importiere Daten...'
          });
          await loading.present();

          const reader = new FileReader();
          reader.onload = async (e) => {
            const content = e.target?.result as string;
            const result = await importDatabase(content);

            await loading.dismiss();

            if (result.success) {
              const toast = await toastController.create({
                message: 'Daten erfolgreich importiert.',
                duration: 2000,
                color: 'success'
              });
              await toast.present();
              target.value = '';
            } else {
              const errorAlert = await alertController.create({
                header: 'Fehler',
                message: 'Der Import ist fehlgeschlagen. Bitte stellen Sie sicher, dass die Datei ein gültiges ShiftHappens-Backup ist.',
                buttons: ['OK']
              });
              await errorAlert.present();
            }
          };
          reader.readAsText(file);
        }
      }
    ]
  });

  await alert.present();
};
</script>

<style scoped>
.settings-field {
  width: 100%;
  padding-bottom: 8px;
}

.field-help {
  display: block;
  font-size: 0.8rem;
  line-height: 1.3;
}

.share-box {
  width: 100%;
  padding: 8px 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.share-url-preview {
  font-family: monospace;
  font-size: 0.75rem;
  line-height: 1.35;
  padding: 8px 10px;
  border-radius: 8px;
  background: var(--ion-color-light);
  color: var(--ion-text-color);
  word-break: break-all;
  user-select: all;
}

.share-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.share-guide {
  font-size: 0.82rem;
  line-height: 1.4;
  color: var(--ion-color-medium-shade);
}

.share-guide summary {
  cursor: pointer;
  font-weight: 500;
  color: var(--ion-color-primary);
  padding: 4px 0;
}

.share-guide ul {
  margin: 6px 0 0;
  padding-left: 18px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.version-text {
  color: var(--ion-color-medium);
  font-size: 0.8rem;
  margin-top: 20px;
}
</style>
