# PRD: Kalender teilen (ICS-Abo)

Ziel: Die eigenen Schichten erscheinen automatisch in beliebigen Kalender-Apps, bei mir selbst und bei anderen Personen wie Familie oder Partner. Die Lösung soll **systemunabhängig** sein: Android lokal ohne Google-Sync (z. B. über **ICSx⁵**), **mailbox.org**, Apple Kalender, Outlook, Google Calendar und alle anderen Apps, die Kalender per URL abonnieren können.

Technischer Ansatz und Abwägung: [ADR 0017](../adr/0017-kalender-teilen-ueber-firebase-storage.md) (ersetzt [ADR 0011](../adr/0011-kalender-teilen-per-ics-im-drive.md)).

## Zielgruppe

- **Ich selbst:** Anzeige der Schichten in den eigenen Kalender-Apps neben anderen Terminen.
- **Andere Personen** (Familie, Partner): sehen, wann ich arbeite. Sie brauchen dafür weder die App noch ein Google-Konto.

Alle abonnieren **denselben Link**.

## Funktionsumfang

1. **Freigabe aktivieren:** in den Einstellungen unter „Kalender teilen (ICS)“. Voraussetzung ist die bestehende Google-Anmeldung (ohne zusätzlichen Drive-Scope; Anmeldung an Firebase Auth erfolgt automatisch über das vorhandene Google-Token).
2. **Link anzeigen und weitergeben:** kopieren oder über das Teilen-Menü versenden, mit einer kurzen Anleitung zum Abonnieren in Android (ICSx⁵), mailbox.org, Apple Kalender, Google Calendar und Outlook.
3. **Automatische Aktualisierung:** Nach Änderungen an Schichten sowie beim Drive-Sync wird die `.ics`-Datei in Firebase Storage entprellt im Hintergrund neu geschrieben (dank Firebase-Refresh-Token auch ohne erneutes Login-Popup). Offline-Änderungen werden nachgeholt, sobald wieder eine Verbindung besteht.
4. **Link zurücksetzen:** Die alte Datei wird gelöscht (sofort 404), eine neue mit neuem 128-Bit-Token angelegt. Alle Abos müssen danach neu eingerichtet werden.
5. **Freigabe deaktivieren:** Die Datei wird sofort gelöscht, der Link funktioniert nicht mehr.
6. **Einmaliger manueller `.ics`-Export:** Offline nutzbarer Export (Teilen-Menü oder Download) auf Basis desselben Generators.

## Inhalt der Termine

- **Nur Schichtname, Zeiten und Arbeitsort.** Notizen werden nie geteilt. Der Arbeitsort ist eine allgemeine Einstellung (Abschnitt „Arbeitsplatz“) und steht als `LOCATION` in jedem Schicht-Termin, nicht bei Abwesenheiten.
- **Abwesenheiten** (z. B. Urlaub, [ADR 0012](../adr/0012-abwesenheiten-als-vorlagen-art.md)) erscheinen als ganztägige Termine mit dem Namen der Vorlage. Sie sind im geteilten Kalender sichtbar.
- **Ein Termin pro Schicht**, Titel = Schichtname.
  - **Zeitspanne:** vom Beginn bis zum Ende inklusive anschließender Nachtbereitschaft, damit erkennbar ist, wann man weg ist.
  - **Geteilte Schicht:** Der zweite Teil wird ein eigener Termin, damit die Lücke dazwischen sichtbar bleibt.
  - **Aufteilung an Mitternacht:** Ein Termin über Mitternacht wird in zwei Termine geteilt.
    - **Tag 1:** Beginn bis 23:59, Titel = Schichtname.
    - **Tag 2:** 00:00 bis Ende, Titel = „Schichtname (Ende der Schicht)“; liegt die 2. Schichthälfte einer geteilten Schicht am Folgetag: „Schichtname (2. Schichthälfte)“ (gleiche Begriffe wie Kalenderansicht und Vorlagen-Verwaltung; früher „(Fortsetzung)“).
    - **Grund:** Mehrere Kalender-Apps zeigen Termine über Mitternacht oben im Bereich für ganztägige Termine statt im Stundenraster, darunter Outlook teils und laut Nutzerberichten auch iOS-Apps. Google Calendar zeigt sie im Raster.
    - **Warum 23:59:** Der erste Teil endet bewusst nicht um 00:00, denn Termine mit Ende genau um Mitternacht landen in Outlook teils ebenfalls bei den ganztägigen Terminen.
    - **Beispiel:** Spätdienst 14:00–22:00 mit Nachtbereitschaft bis 06:00 → „Spätdienst“ 14:00–23:59 und „Spätdienst (Ende der Schicht)“ 00:00–06:00.
    - **Im PoC prüfen:** Ob die Aufteilung in Google Calendar, Apple Kalender und Outlook tatsächlich besser aussieht als ein durchgehender Termin, wird mit beiden Varianten verglichen.
- **Format:**
  - iCalendar (RFC 5545), Zeiten mit Zeitzone `Europe/Berlin` (Umrechnung der Strings aus [ADR 0007](../adr/0007-zeiten-und-datum-als-strings.md)).
  - Bei Schichten über Mitternacht liegt der Fortsetzungs-Termin am Folgetag (Datum aus `Shift.date` + 1).
  - Stabile `UID` pro Termin (Schicht-ID plus Teil, z. B. Hauptteil, Fortsetzung, 2. Teil), damit Kalender-Apps Änderungen als Aktualisierung erkennen statt doppelte Termine anzulegen.
- **Zeitraum:** die letzten 2 Monate und alle künftigen Schichten. Ältere Schichten sind für Empfänger uninteressant, und die Datei bleibt klein.

## Nicht-Ziele

- Schreiben in Kalender bestimmter Anbieter, z. B. über die Google Calendar API. Das wurde verworfen, weil es nicht systemunabhängig ist.
- Mehrere Links pro Empfänger mit einzelnem Widerruf.
- Freigabe ohne Google-Login (anonyme Sitzungen könnten bei Gerätewechsel/Cache-Verlust verwaiste Dateien hinterlassen).

## Bekannte Einschränkungen (akzeptiert)

- **Verzögerung:** Kalender-Apps rufen abonnierte Links in eigenem Takt ab, Google Calendar teils nur alle 12–24 Stunden. Zusätzlich wird die Datei nur aktualisiert, wenn die App läuft und die Google-Anmeldung gültig ist (siehe [ADR 0010](../adr/0010-google-token-mit-ablaufzeit-speichern.md)).
- **Öffentlicher Link:** Wer den Link kennt, sieht Schichtnamen und Zeiten. Ein Widerruf ist nur über einen neuen Link möglich.

## Umsetzungsschritte

1. ~~ICS-Generator (`src/utils/ics.ts`) inkl. `VTIMEZONE Europe/Berlin`, Mitternachts-Aufteilung, Abwesenheiten und Unit-Tests~~ *(umgesetzt)*.
2. ~~Firebase-Storage-Anbindung (`src/services/calendarShareService.ts`) mit Google-Auth-Verknüpfung, stabiler URL über Gerätewechsel hinweg, Hintergrund-Update, Zurücksetzen und Löschen~~ *(umgesetzt)*.
3. ~~Einstellungen „Kalender teilen (ICS)“ mit Abo-Link, Teilen/Kopieren, Anleitung (Android ICSx⁵, mailbox.org, Apple, Google/Outlook) und manuellem `.ics`-Export~~ *(umgesetzt)*.
4. ~~Einmaliges Setup in der Firebase Console (Authentication Google, autorisierte Domain `joschi127.github.io`, Standard-Bucket `schichtator.firebasestorage.app` in `europe-west3`, Security Rules aus `storage.rules`)~~ *(erledigt 2026-12-23; `VITE_FIREBASE_STORAGE_BUCKET` nicht nötig, da der Fallback auf den Standard-Bucket passt)*.
5. ~~Live-Test: Abo-Link in Google Kalender abonniert und darüber im Android-Kalender angezeigt~~ *(erfolgreich am 23.12.2026; ICSx⁵ und mailbox.org noch nicht getestet)*.
