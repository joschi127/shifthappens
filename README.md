# ShiftHappens

Eine mobile Progressive Web App (PWA) zur Verwaltung von persönlichen Dienst- und Schichtplänen.

🔗 **Live-App:** [https://joschi127.github.io/shifthappens/](https://joschi127.github.io/shifthappens/)

## Tech-Stack
- **Framework:** [Vue.js 3](https://vuejs.org/)
- **UI-Bibliothek:** [Ionic Framework (Vue)](https://ionicframework.com/docs/vue/overview)
- **Build-Tool:** [Vite](https://vitejs.dev/)
- **PWA:** [vite-plugin-pwa](https://vite-pwa-org.netlify.app/)
- **Datenbank:** [Dexie.js](https://dexie.org/) (IndexedDB für Offline-Support)

## Features
- Komfortable Eingabe von Schichtplänen.
- Offline-Modus (PWA).
- Mobile-first Design.

## Dokumentation
- [Changelog](docs/changelog.md)
- [Roadmap](docs/roadmap.md)
- [Guidelines](docs/guidelines.md)
- [Anforderungen (PRDs)](docs/prd/)
- [Architekturentscheidungen (ADRs)](docs/adr/)

## Entwicklung
1. Abhängigkeiten installieren: `npm install`
2. Entwicklungs-Server starten: `npm run dev`
3. Produktions-Build erstellen: `npm run build`
4. Tests ausführen: `npm test` (bzw. `npm run test:watch` während der Entwicklung)

## Deployment (GitHub Pages)

Das Deployment erfolgt automatisch per GitHub Actions (`.github/workflows/deploy.yml`) bei jedem Push auf den `main`-Branch. Die App wird anschließend unter `https://joschi127.github.io/shifthappens/` bereitgestellt.

Der Workflow nutzt das **offizielle GitHub-Pages-Deployment** (`actions/upload-pages-artifact` + `actions/deploy-pages` mit OIDC-Token). Es wird **kein** `gh-pages`-Branch mehr benötigt.

### Einmalige manuelle Aktivierung
1. Projekt zu GitHub pushen (z. B. `git push -u origin main`).
2. Unter **Settings → Pages** bei **Source** *GitHub Actions* auswählen.
3. Push auslösen (oder unter **Actions** den Workflow *Deploy to GitHub Pages* manuell starten).
4. Nach 1–2 Minuten ist die App unter `https://joschi127.github.io/shifthappens/` erreichbar.

> Hinweis: Die für das Deployment nötigen Berechtigungen (`pages: write`, `id-token: write`) sind bereits im Workflow gesetzt. Ein separates Setzen der *Workflow permissions* auf *Read and write* ist damit nicht mehr erforderlich.

> Hinweis: Der Base-Pfad ist in `vite.config.ts` auf `/shifthappens/` gesetzt. Wird das Repository umbenannt, muss dieser Wert entsprechend angepasst werden.

## Konfiguration (Google Drive Sync)

Für die Google-Drive-Synchronisation wird eine OAuth-Client-ID benötigt.

**Konzept der Umgebungsvariablen:**
- Die Datei `.env` wird **mit ins Git eingecheckt** und enthält ausschließlich nicht-geheime Standard-/Platzhalterwerte (keine Secrets, keine Client-IDs).
- Geheime bzw. lokale Werte (z. B. die konkrete Client-ID) gehören in die Datei `.env.local`, die über `.gitignore` **nicht** eingecheckt wird.

Lege dazu lokal eine Datei `.env.local` mit folgendem Inhalt an:

```
VITE_GOOGLE_CLIENT_ID=deine-client-id.apps.googleusercontent.com
```

Die zugehörige `client_secret_*.json` sowie der Ordner `backup_files/` werden über `.gitignore` bewusst **nicht** eingecheckt.

### Client-ID für das GitHub-Pages-Deployment

Vite bäckt `VITE_GOOGLE_CLIENT_ID` **zur Build-Zeit** in die App ein. Da `.env.local` nicht eingecheckt wird und `.env` keinen Wert enthält, muss die Client-ID dem GitHub-Actions-Build separat bereitgestellt werden – sonst hat die deployte App eine leere Client-ID und die Google-Drive-Synchronisation funktioniert online nicht.

Die OAuth-Client-ID ist kein Geheimnis, daher genügt eine **Repository-Variable** (kein Secret nötig):
1. Im GitHub-Repo unter **Settings → Secrets and variables → Actions → Tab "Variables"** auf **New repository variable** klicken.
2. **Name:** `VITE_GOOGLE_CLIENT_ID`, **Value:** die konkrete Client-ID (`...apps.googleusercontent.com`).
3. Speichern. Der Workflow liest den Wert über `${{ vars.VITE_GOOGLE_CLIENT_ID }}` und setzt ihn beim Build.

> Hinweis: In der Google Cloud Console müssen für den OAuth-Client zusätzlich die autorisierten JavaScript-Ursprünge bzw. Redirect-URIs um `https://joschi127.github.io` ergänzt werden, damit der Login von der GitHub-Pages-Domain aus funktioniert.

## Konfiguration (Dienstplan-Import per KI / Firebase AI Logic)

Die automatische Erkennung des zugeschnittenen Dienstplan-Streifens nutzt **Firebase AI Logic** (Agent Platform / Vertex AI in einer EU-Region) mit **Firebase App Check** (reCAPTCHA Enterprise), siehe [ADR 0016](docs/adr/0016-ki-erkennung-ueber-firebase-ai-logic.md).

### Einmalige Einrichtung in Firebase / Google Cloud
1. In der [Firebase Console](https://console.firebase.google.com/) ein Projekt anlegen (oder das bestehende Google-Cloud-Projekt verbinden) und auf den **Blaze-Tarif** (Pay-as-you-go) umstellen – inkl. Budget-Warnung.
2. Eine **Web-App** im Projekt registrieren (`apiKey`, `projectId`, `appId` notieren).
3. **Firebase AI Logic** aktivieren und als Anbieter **Agent Platform Gemini API** (ehemals Vertex AI) wählen. Als Standort **`eu`** (EU-Multiregion) nutzen – aktuelle Flash-Modelle wie `gemini-3.8-flash` und `gemini-3.5-flash-lite` sind in Europa über `eu` verfügbar (nicht in einzelnen Subregionen wie `europe-west1`). Pro-Nutzer-Quota (z. B. 15 Anfragen/Min.) sowie eine monatliche Ausgabenobergrenze für Vertex AI setzen.
4. **Firebase App Check** für die Web-App mit **reCAPTCHA Enterprise** einrichten (Site Key notieren; autorisierte Domains: `joschi127.github.io` sowie für lokale Tests ein Debug-Token in App Check hinterlegen) und App Check für Firebase AI Logic erzwingen.

### Umgebungsvariablen (`.env.local` und GitHub Actions)
Lokal in `.env.local` eintragen (und für das GitHub-Pages-Deployment als Repository-Variablen unter **Settings → Secrets and variables → Actions → Variables** anlegen):

```
VITE_FIREBASE_API_KEY=...
VITE_FIREBASE_PROJECT_ID=...
VITE_FIREBASE_APP_ID=...
VITE_FIREBASE_RECAPTCHA_SITE_KEY=...
# Optional (Standardwerte stehen in .env):
VITE_FIREBASE_AI_LOCATION=eu
VITE_FIREBASE_AI_MODEL=gemini-3.8-flash
# Nur lokal für localhost-Tests mit App Check:
VITE_FIREBASE_APP_CHECK_DEBUG_TOKEN=true
```
