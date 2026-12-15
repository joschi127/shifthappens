# 0017: Kalender teilen als ICS-Abo über Firebase Storage mit Google-Login

- **Status:** Angenommen. Ersetzt [ADR 0011](0011-kalender-teilen-per-ics-im-drive.md).
- **Datum:** 15.12.2026
- **Feature:** [Kalender teilen](../prd/kalender-teilen.md)
- **Bezug:** [ADR 0005](0005-offline-first-ohne-backend.md) (kein eigenes Backend), [ADR 0008](0008-sync-ueber-google-drive-appdata.md) (Google-Anbindung), [ADR 0010](0010-google-token-mit-ablaufzeit-speichern.md) (Token-Ablauf), [ADR 0016](0016-ki-erkennung-ueber-firebase-ai-logic.md) (Firebase-Projekt)

## Kontext

In [ADR 0011](0011-kalender-teilen-per-ics-im-drive.md) wurde ursprünglich vorgeschlagen, die `.ics`-Datei im regulären Google Drive mit öffentlichem Freigabelink abzulegen. Eine technische Prüfung ergab zwei wesentliche Nachteile gegenüber einem dedizierten Dateihost:

1. **Unzuverlässige Auslieferung bei Google Drive:** Öffentliche Drive-Download-URLs (`uc?export=download`) leiten über `drive.usercontent.google.com` weiter, liefern `Content-Disposition: attachment` und sind von strikteren Kalender-Clients (Google Calendar Web, Outlook, mailbox.org/OX) nur unzuverlässig abonnierbar.
2. **Stündliches Token-Ablaufen ([ADR 0010](0010-google-token-mit-ablaufzeit-speichern.md)):** Das GIS-Access-Token für Drive läuft nach ca. einer Stunde ab, sodass Aktualisierungen der `.ics`-Datei erst nach erneutem Login-Klick stattfinden würden.

Gleichzeitig existiert seit [ADR 0016](0016-ki-erkennung-ueber-firebase-ai-logic.md) bereits ein Firebase-Projekt (EU-Region, Blaze-Tarif) mit `firebase`-Web-SDK in der App.

### Geprüfte Auth-Varianten für Firebase Storage

| Variante | Bewertung |
|---|---|
| Anonymous Auth | Kein Google-Konto nötig, aber beim Gerätewechsel oder geleertem Browser-Cache geht die Schreibberechtigung verloren; alte Dateien blieben verwaist liegen und alle Abos müssten einen neuen Link bekommen. **Verworfen.** |
| **Google-Login (bestehendes GIS-Token → Firebase Auth)** | Nutzt die bestehende Google-Anmeldung per `GoogleAuthProvider.credential(null, accessToken)` ohne zweites Popup und ohne zusätzlichen OAuth-Scope (`drive.file` entfällt). Dauerhafte Firebase-Session via Refresh-Token, geräteübergreifend dieselbe stabile `uid`, bestehende `.ics`-URL wird beim Gerätewechsel wiedergefunden. **Gewählt.** |

## Entscheidung

1. **Speicherort & URL-Aufbau:**
   - Die `.ics`-Datei wird in **Firebase Storage** (EU-Region) unter `calendars/{uid}/{32-hex-token}.ics` abgelegt (`Content-Type: text/calendar; charset=utf-8`, `Cache-Control: no-cache, max-age=300`).
   - Der Dateiname enthält ein kryptografisch zufälliges 128-Bit-Token (`^[a-f0-9]{32}\.ics$`).
   - Die Abo-URL ist die direkte Storage-Download-URL ohne rotierendes Download-Token:
     `https://firebasestorage.googleapis.com/v0/b/<bucket>/o/calendars%2F<uid>%2F<token>.ics?alt=media`.
   - Dadurch bleibt die URL bei jeder Aktualisierung und beim Gerätewechsel **stabil**; ein Zurücksetzen oder Deaktivieren löscht die Datei und liefert sofort `404`.
2. **Zugriffsregeln (Firebase Storage Security Rules):**
   - `get`: erlaubt für Pfade mit gültigem 32-Hex-Dateinamen (`^[a-f0-9]{32}\.ics$`), damit beliebige Kalender-Clients (z. B. ICSx⁵ unter Android, mailbox.org, Apple Kalender, Google Calendar) ohne Login und ohne App-Check-Token abonnieren können.
   - `list`, `delete`: nur für den angemeldeten Eigentümer (`request.auth != null && request.auth.uid == uid`).
   - `create`, `update`: nur für den Eigentümer, maximal 200 KB, nur `text/calendar*` und gültiges Dateinamen-Muster.
3. **Verknüpfung mit Google-Login:**
   - Voraussetzung für „Kalender teilen“ ist die bestehende Google-Verbindung (Drive-Sync).
   - Das bestehende GIS-Zugriffstoken wird per `signInWithCredential` einmalig in eine persistente Firebase-Auth-Session (mit Refresh-Token) umgewandelt.
   - Änderungen an Schichten (`markLocalModified`) und Drive-Syncs aktualisieren die `.ics`-Datei entprellt im Hintergrund (bei Offline-Zustand nachgeholt, sobald wieder online).
4. **Zusätzlicher manueller `.ics`-Export:**
   - Derselbe ICS-Generator (`src/utils/ics.ts`) wird zusätzlich für einen einmaligen Offline-Export („Als `.ics` exportieren“, Teilen-Menü bzw. Download) genutzt.
5. **Lazy Loading & Konfiguration:**
   - `firebase/auth` und `firebase/storage` werden erst bei Bedarf dynamisch geladen.
   - Der Bucket-Name wird über `VITE_FIREBASE_STORAGE_BUCKET` konfiguriert (Fallback: `<VITE_FIREBASE_PROJECT_ID>.firebasestorage.app`).

## Konsequenzen

- **Systemunabhängig & zuverlässig:** Saubere `text/calendar`-Auslieferung ohne Weiterleitungen; funktioniert u. a. lokal unter Android mit **ICSx⁵** (ohne Google-Kalender-Sync), in **mailbox.org**, Apple Kalender, Outlook und Google Calendar.
- **Kein zusätzlicher Drive-Scope:** `drive.file` wird nicht mehr benötigt; die Drive-Anbindung bleibt auf `drive.appdata` beschränkt.
- **Geräteübergreifend stabil:** Auf einem neuen Gerät findet die App per `listAll` auf `calendars/{uid}` die vorhandene `.ics`-Datei und schreibt sie weiter, statt verwaiste Dateien zu hinterlassen.
- **Datenhaltung:** Schichtnamen und Zeiten (niemals Notizen) liegen in Firebase Storage (EU) des App-Projekts statt im persönlichen Drive. Beim vollständigen Cloud-Reset („Alle Daten inkl. Cloud löschen“) wird die geteilte Kalenderdatei mitgelöscht; eine optionale Bucket-Lifecycle-Regel (z. B. Löschen nach 180 Tagen Inaktivität) verhindert dauerhafte Altlasten.
- **Einmaliges Konsolen-Setup:** In der Firebase Console müssen *Authentication (Google)* und *Storage (EU-Region + Security Rules)* aktiviert werden.
