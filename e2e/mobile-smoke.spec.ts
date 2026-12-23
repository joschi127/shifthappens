import { test, expect, type Page } from '@playwright/test';

async function assertNoHorizontalOverflow(page: Page) {
  const { scrollWidth, clientWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth
  }));
  expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
}

test.describe('Mobile-First Smoke-Tests (390 × 844)', () => {
  test('Kernansichten laden fehlerfrei und ohne horizontalen Überhang', async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    for (const route of ['home', 'calendar', 'shift-types', 'settings']) {
      await page.goto(route, { waitUntil: 'networkidle' });
      await expect(page.locator('.ion-page').first()).toBeVisible();
      await assertNoHorizontalOverflow(page);
    }

    expect(pageErrors).toEqual([]);
  });

  test('Kalender (iOS-Modus): Monatstitel überlappt keine Knöpfe', async ({ page }) => {
    // Längster Monatsname, damit der Titel am meisten Platz braucht
    await page.clock.setFixedTime(new Date('2026-09-15T10:00:00'));
    await page.goto('calendar?ionic:mode=ios', { waitUntil: 'networkidle' });
    const title = page.locator('ion-title.month-title');
    await expect(title).toContainText('September 2026');
    await page.screenshot({ path: 'temp/ui-calendar-ios-toolbar.png', clip: { x: 0, y: 0, width: 390, height: 120 } });

    // Breite des tatsächlichen Textes, nicht des (ggf. breiteren) Titel-Elements
    const textBox = await title.evaluate((el) => {
      const inner = el.shadowRoot?.querySelector('.toolbar-title') ?? el;
      const range = document.createRange();
      range.selectNodeContents(el);
      const r = range.getBoundingClientRect();
      const clip = inner.getBoundingClientRect();
      return { left: r.left, right: Math.min(r.right, clip.right), fullRight: r.right };
    });
    const buttons = await page.locator('ion-toolbar ion-buttons ion-button, ion-toolbar ion-back-button').evaluateAll((els) =>
      els.map((el) => {
        const r = el.getBoundingClientRect();
        return { left: r.left, right: r.right };
      })
    );
    for (const b of buttons) {
      const overlaps = textBox.fullRight > b.left && textBox.left < b.right;
      expect(overlaps, `Titel (${textBox.left}–${textBox.fullRight}) überlappt Knopf (${b.left}–${b.right})`).toBe(false);
    }
  });

  test('Kalender: Nachtschicht und 2. Schichthälfte erscheinen am Folgetag', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-12-15T10:00:00'));
    await page.goto('calendar', { waitUntil: 'networkidle' });
    await expect(page.locator('ion-title.month-title')).toContainText('Dezember 2026');

    await page.evaluate(async () => {
      await new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('ShiftHappensDB');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction('shifts', 'readwrite');
          tx.objectStore('shifts').add({
            date: '2026-12-07',
            name: 'Nachtdienst',
            startTime: '21:00',
            endTime: '06:00',
            source: 'manual'
          });
          tx.objectStore('shifts').add({
            date: '2026-12-09',
            name: 'Geteilter Dienst',
            startTime: '18:00',
            endTime: '22:00',
            isSplitShift: true,
            splitStartTime: '06:00',
            splitEndTime: '09:00',
            source: 'manual'
          });
          tx.oncomplete = () => { db.close(); resolve(); };
          tx.onerror = () => reject(tx.error);
        };
      });
    });
    await page.reload({ waitUntil: 'networkidle' });

    await page.locator('.calendar-day:not(.other-month) .day-number', { hasText: /^8$/ }).click();
    const info = page.locator('.selected-day-info');
    await expect(info).toContainText('Nachtdienst');
    await expect(info).toContainText('Ende der Schicht, Schicht vom Mo., 7. Dez.');
    await expect(info).not.toContainText('Keine Schichten eingetragen');
    await page.screenshot({ path: 'temp/ui-calendar-night-continuation.png' });

    await page.locator('.calendar-day:not(.other-month) .day-number', { hasText: /^10$/ }).click();
    await expect(info).toContainText('Geteilter Dienst');
    await expect(info).toContainText('2. Schichthälfte, Schicht vom Mi., 9. Dez.');
    await page.screenshot({ path: 'temp/ui-calendar-split-continuation.png' });
  });

  test('Einstellungen: Arbeitsort wird gespeichert und nach Neuladen angezeigt', async ({ page }) => {
    await page.goto('settings', { waitUntil: 'networkidle' });
    const input = page.locator('ion-input.work-location-input input');
    await expect(input).toBeVisible();
    await input.fill('Klinikum Süd, Hauptstraße 1, 12345 Musterstadt');
    await input.blur();
    await page.screenshot({ path: 'temp/ui-settings-location.png', fullPage: false });
    await expect.poll(() => page.evaluate(() => new Promise((resolve) => {
      const req = indexedDB.open('ShiftHappensDB');
      req.onsuccess = () => {
        const get = req.result.transaction('importSettings').objectStore('importSettings').get('workplace');
        get.onsuccess = () => { req.result.close(); resolve(get.result?.value?.location ?? null); };
      };
    }))).toBe('Klinikum Süd, Hauptstraße 1, 12345 Musterstadt');

    await page.reload({ waitUntil: 'networkidle' });
    await expect(page.locator('ion-input.work-location-input input')).toHaveValue('Klinikum Süd, Hauptstraße 1, 12345 Musterstadt');
    await assertNoHorizontalOverflow(page);
  });

  test('Kalender: Schicht bearbeiten mit abweichender Pause, Ort und Vorlagenwechsel', async ({ page }) => {
    // setSystemTime statt setFixedTime: Bei stehender Uhr verwirft Vue Klicks, deren Zeitstempel nicht nach dem Anhängen des Handlers liegt
    await page.clock.setSystemTime(new Date('2026-12-15T10:00:00'));
    await page.goto('calendar', { waitUntil: 'networkidle' });
    await expect(page.locator('ion-title.month-title')).toContainText('Dezember 2026');

    await page.evaluate(async () => {
      await new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('ShiftHappensDB');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction(['shiftTypes', 'shifts'], 'readwrite');
          const common = { color: '#3880ff', isSplitShift: false, hasNightStandby: false };
          tx.objectStore('shiftTypes').add({ ...common, id: 101, name: 'Frühdienst', startTime: '06:00', endTime: '14:00', defaultPauseMinutes: 30, order: 0 });
          tx.objectStore('shiftTypes').add({ ...common, id: 102, name: 'Spätdienst', startTime: '14:00', endTime: '22:00', defaultPauseMinutes: 30, order: 1 });
          tx.objectStore('shifts').add({
            id: 501, date: '2026-12-16', kind: 'shift', shiftTypeId: 101, name: 'Frühdienst', startTime: '06:00', endTime: '14:00',
            pauseMinutes: 30, isNightStandby: false, notes: '', isSplitShift: false, source: 'manual'
          });
          tx.oncomplete = () => { db.close(); resolve(); };
          tx.onerror = () => reject(tx.error);
        };
      });
    });
    await page.reload({ waitUntil: 'networkidle' });

    const readShift = () => page.evaluate(() => new Promise<any>((resolve) => {
      const req = indexedDB.open('ShiftHappensDB');
      req.onsuccess = () => {
        const get = req.result.transaction('shifts').objectStore('shifts').get(501);
        get.onsuccess = () => { req.result.close(); resolve(get.result); };
      };
    }));

    await page.locator('.calendar-day:not(.other-month) .day-number', { hasText: /^16$/ }).click();
    await page.locator('.day-shift-item', { hasText: 'Frühdienst' }).tap();
    const modal = page.locator('ion-modal.shift-edit-modal');
    await expect(modal.getByText('Schicht bearbeiten')).toBeVisible();

    // Abweichende Pause -> gelber Hinweis im Dialog
    await modal.locator('ion-input.shift-pause-input input').fill('45');
    await expect(modal.getByText('Von Vorlage abweichende Zeiten')).toBeVisible();
    await modal.locator('ion-input.shift-location-input input').fill('Fortbildungszentrum, Ringstraße 5');
    await page.screenshot({ path: 'temp/ui-shift-edit.png' });
    await modal.getByRole('button', { name: 'Speichern' }).click();
    await expect(modal).toBeHidden();

    const info = page.locator('.selected-day-info');
    await expect(info).toContainText('Von Vorlage abweichende Zeiten');
    await expect(info).toContainText('Fortbildungszentrum, Ringstraße 5');
    await page.screenshot({ path: 'temp/ui-day-list-custom.png' });
    expect(await readShift()).toMatchObject({ pauseMinutes: 45, customTimes: true, location: 'Fortbildungszentrum, Ringstraße 5', lastChangeBy: 'manual' });

    // Andere Vorlage wählen: Werte der Vorlage, abweichende Zeiten entfallen, Ort bleibt
    await page.locator('.day-shift-item', { hasText: 'Frühdienst' }).tap();
    await expect(modal.getByText('Schicht bearbeiten')).toBeVisible();
    await modal.locator('ion-select').click();
    await page.locator('ion-action-sheet button', { hasText: 'Spätdienst' }).click();
    await expect(modal.getByText('Von Vorlage abweichende Zeiten')).toBeHidden();
    await modal.getByRole('button', { name: 'Speichern' }).click();
    await expect(modal).toBeHidden();
    await expect(info).toContainText('Spätdienst');
    await expect(info).not.toContainText('Von Vorlage abweichende Zeiten');
    const saved = await readShift();
    expect(saved).toMatchObject({ shiftTypeId: 102, name: 'Spätdienst', startTime: '14:00', endTime: '22:00', pauseMinutes: 30, location: 'Fortbildungszentrum, Ringstraße 5' });
    expect(saved.customTimes).toBeUndefined();
    await assertNoHorizontalOverflow(page);
  });

  test('Einstellungen: Kalender teilen (ICS) im Hell- und Dunkelmodus ohne Überhang', async ({ page }) => {
    // Aktiven Abo-Zustand simulieren, damit das vollständige Teilen-Layout geprüft werden kann
    await page.addInitScript(() => {
      localStorage.setItem('google_connected', 'true');
      localStorage.setItem('google_user_email', 'beispiel@example.com');
      localStorage.setItem('calendar_share_enabled', 'true');
      localStorage.setItem(
        'calendar_share_url',
        'https://firebasestorage.googleapis.com/v0/b/demo-project.firebasestorage.app/o/calendars%2Fuid123%2F0123456789abcdef0123456789abcdef.ics?alt=media'
      );
      localStorage.setItem('calendar_share_updated_at', '2026-12-15T19:30:00.000Z');
      // Verhindert, dass der Backup-Toast den Screenshot überlagert
      localStorage.setItem('google_last_sync_iso', new Date().toISOString());
    });

    await page.goto('settings', { waitUntil: 'networkidle' });

    const shareHeader = page.getByText('Kalender teilen (ICS)');
    await expect(shareHeader).toBeVisible();
    await shareHeader.scrollIntoViewIfNeeded();

    await expect(page.getByText('Abo-Link zurücksetzen')).toBeVisible();
    await expect(page.getByText('Dienstplan als .ics exportieren')).toBeVisible();
    await assertNoHorizontalOverflow(page);

    // Anleitung aufklappen und Screenshot im hellen Modus speichern
    await page.getByText('Anleitung zum Abonnieren').click();
    await expect(page.getByText('ICSx⁵')).toBeVisible();
    await assertNoHorizontalOverflow(page);
    await page.screenshot({ path: 'temp/ui-settings-share-light.png' });

    // Auf Dark Mode umschalten (wie themeService.ts) und prüfen, dass ion-item nicht weiß bleibt
    await page.evaluate(() => {
      document.documentElement.classList.add('dark', 'ion-palette-dark');
    });
    const itemBg = await page.locator('ion-item').first().evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(itemBg).not.toBe('rgb(255, 255, 255)');
    await page.screenshot({ path: 'temp/ui-settings-share-dark.png' });
  });

  test('3-Tage-Backup-Warnung erscheint als gelber Toast bei veraltetem Sync', async ({ page }) => {
    // Über /shift-types sicherstellen, dass Dexie ShiftHappensDB initialisiert hat
    await page.goto('shift-types', { waitUntil: 'networkidle' });
    await expect(page.locator('.ion-page').first()).toBeVisible();

    await page.evaluate(async () => {
      const fiveDaysAgo = new Date(Date.now() - 5 * 24 * 60 * 60 * 1000).toISOString();
      localStorage.setItem('google_last_sync_iso', fiveDaysAgo);
      localStorage.removeItem('shifthappens_last_manual_export_iso');
      localStorage.removeItem('shifthappens_backup_reminder_last_shown');

      await new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('ShiftHappensDB');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction('shiftTypes', 'readwrite');
          tx.objectStore('shiftTypes').add({
            name: 'Frühdienst',
            startTime: '07:00',
            endTime: '15:00',
            color: '#3880ff',
            order: 0,
            isSplitShift: false,
            hasNightStandby: false
          });
          tx.oncomplete = () => { db.close(); resolve(); };
          tx.onerror = () => reject(tx.error);
        };
      });
    });

    // Auf Startseite neu laden -> Backup-Erinnerung greift nach 2,5 s
    await page.goto('home', { waitUntil: 'networkidle' });
    const toast = page.locator('ion-toast');
    await expect(toast).toBeVisible({ timeout: 7000 });
    await expect(toast).toContainText('Seit mehr als 3 Tagen kein Backup oder Sync');
    await page.screenshot({ path: 'temp/ui-home-backup-toast.png' });
  });
});
