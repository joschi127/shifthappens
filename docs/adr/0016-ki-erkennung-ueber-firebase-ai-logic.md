# 0016: KI-gestützte Dienstplan-Erkennung über Firebase AI Logic statt lokaler OCR

- **Status:** Angenommen. Ersetzt [ADR 0001](0001-texterkennung-lokal-vor-cloud.md).
- **Datum:** 14.12.2026
- **Feature:** [Dienstplan-Import](../prd/dienstplan-import.md)

## Kontext

In [ADR 0001](0001-texterkennung-lokal-vor-cloud.md) wurde für den Dienstplan-Import zunächst eine rein lokale Texterkennung mit `tesseract.js` beschlossen; eine Cloud-Erkennung über Firebase AI Logic war als Rückfall vorgesehen.

Die anschließende Umsetzung und Tests auf echten Smartphones (siehe [PRD Dienstplan-Import](../prd/dienstplan-import.md)) haben gezeigt:

- Die lokale Erkennung liefert auf echten Handyfotos trotz erheblicher Optimierungen (Gitterlinien-Einrasten, Perspektivkorrektur, Nachbarblöcke, Schutzregeln) keine verlässlich gute Qualität.
- Jede Verbesserung musste auf konkrete Eigenheiten eines einzelnen Planformats zugeschnitten werden (Anzahl Unterzeilen, Trennlinien, Namensspalte, Teilfüllung). Andere Einrichtungen mit anderen Planformaten würden damit kaum brauchbare Ergebnisse erhalten.
- `tesseract.js` samt WebAssembly-Kern und Sprachdaten brachte rund 7 MB Download, zusätzliche Drittanbieter-Lizenzen, mehrere Sekunden Wartezeit schon bei der Zeilensuche und komplexe Wartung mit sich.

Gleichzeitig gelten die Rahmenbedingungen aus [ADR 0005](0005-offline-first-ohne-backend.md) weiter: kein eigenes Backend, keine geheimen API-Schlüssel in der App, und strenger Datenschutz bei Dienstplänen mit Namen von Kollegen.

## Entscheidung

1. **Lokale OCR wird vollständig verworfen und entfernt:** `tesseract.js`, Sprachdaten, die lokale OCR-Pipeline (`src/import/`-OCR-Module) sowie die PoC-Skripte werden aus dem Projekt entfernt.
2. **Streifen der eigenen Zeile zuschneiden (volle Blattbreite als Standard):** Der Nutzer schneidet im Browser – wie in einer Foto-App (Zeile antippen ohne OCR, Kanten ziehen, Zoom/Schwenken, 90°-Drehung, Fein-Geraderichten) – seine **eigene Zeile** aus. Um die Bedienung auf kleinen Smartphones drastisch zu vereinfachen, reicht der Zuschnitt standardmäßig über die **volle Blattbreite** (links und rechts bis zum Seitenrand, inkl. eigener Namensspalte und Summenspalten – Kollegenzeilen bleiben ausgeschlossen). Der Nutzer muss damit praktisch nur noch vertikal treffen; wer möchte, kann links optional den eigenen Namen wegschneiden. Vor dem Versand sieht er exakt diesen zugeschnittenen Streifen als Vorschau. Foto und Streifen bleiben flüchtig im Arbeitsspeicher; EXIF-Metadaten werden beim Laden über das Canvas verworfen.
3. **Cloud-Erkennung über Firebase AI Logic (Web-SDK `firebase/ai`) mit App Check:**
   - **Backend:** Agent Platform Gemini API (früher Vertex AI, `AgentPlatformBackend`) mit konfigurierbarer EU-Region (Standard: `eu` – EU-Multiregion, da aktuelle Flash-Modelle wie `gemini-3.8-flash` und `gemini-3.5-flash-lite` in Europa über `eu` und nicht über einzelne Subregionen wie `europe-west1`/`europe-west3` bereitgestellt werden). Bei bezahlter Nutzung über Google Cloud werden Eingaben nicht zum Modelltraining verwendet.
   - **Schutz gegen Missbrauch und Kosten:** Firebase App Check mit reCAPTCHA Enterprise (erzwungen für Firebase AI Logic), Nutzer-Quota auf **15 Anfragen/Minute pro Nutzer** begrenzt sowie monatliche **5-€-Ausgabenobergrenze** für Vertex AI (pausiert den Dienst bei Erreichen) plus Benachrichtigungs-Budget. Firebase und App Check werden **erst beim Start der Erkennung dynamisch geladen** (kein Overhead und kein externes Skript beim normalen Nutzen der App).
   - **Konfiguration:** Modellname (`VITE_FIREBASE_AI_MODEL`) und Region (`VITE_FIREBASE_AI_LOCATION`) liegen als Standardwerte in `.env`, projektbezogene Firebase- und reCAPTCHA-Konfigurationswerte in `.env.local` bzw. als GitHub-Actions-Variablen (keine Geheimnisse, siehe [ADR 0009](0009-hosting-github-pages-und-konfiguration.md)).
4. **Prompt mit Kalender- und Kürzel-Kontext sowie striktem JSON-Schema:**
   - Der Nutzer wählt vor der Erkennung **Monat und Jahr** explizit selbst (immer vorausgewählt: der Folgemonat).
   - Der Prompt übergibt dem Modell Monat, Jahr, Tagesanzahl, alle Wochentage inkl. Wochenenden (als visuelle Spalten-Anker im Streifen) sowie die hinterlegten Schicht-, Abwesenheits- und Ignorier-Kürzel des Nutzers als Kontext.
   - Über `responseSchema` liefert Gemini für jeden Tag des Monats strukturiertes JSON (Dienstkürzel, Abwesenheitskürzel, Bereitschaft, Unsicherheit, Handschrift-Hinweis).
   - Die bestehende Auflösung (`resolveShifts.ts`), Bestätigungsansicht, Konfliktbehandlung (`importPlan.ts`) und Prüfhinweise (`?!`, [ADR 0014](0014-herkunft-und-pruefhinweis-an-schichten.md)) bleiben unverändert im Einsatz.

## Konsequenzen

- **Formatunabhängigkeit:** Unterschiedliche Planformate (einzeilig, mehrere Unterzeilen D/S/B/A/E, Pläne nur mit Kürzeln statt Namen, handschriftliche Korrekturen) funktionieren ohne formatspezifische Regeln. Einstellungen wie „Aufbau je Person“ oder „Name im Dienstplan“ werden für die Erkennung nicht mehr benötigt (die Felder im Datenmodell bleiben aus Rückwärtskompatibilität für bestehende Backups erhalten).
- **Deutlich schlankere App:** Keine ~7 MB Tesseract-Daten, keine lokalen OCR-Worker, kein langsamer lokaler Regressionstest.
- **Online-Voraussetzung für den Foto-Import:** Alle Kernfunktionen der App (Kalender, Vorlagen, manuelle Eingabe) bleiben vollständig offline-fähig. Nur die automatische Foto-Erkennung erfordert eine Internetverbindung und weist offline klar darauf hin.
- **Datenschutz & Transparenz:** Der zugeschnittene Streifen verlässt das Gerät Richtung Google Cloud (EU-Multiregion `eu`). Zeilen von Kollegen und EXIF-Daten sind nie enthalten. Bei Nutzung der vollen Blattbreite kann die eigene Namenszelle mit im Streifen liegen; der Nutzer sieht das exakte Bild vor dem Absenden und kann links seinen Namen bei Bedarf wegschneiden.
- **Betrieb & Kosten:** Es ist ein Firebase-Projekt mit Google-Cloud-Abrechnungskonto (Blaze-Tarif), aktiviertem Firebase AI Logic, App Check (reCAPTCHA Enterprise), Nutzerlimits und Budget-Warnungen nötig.
- **Offenes Risiko (im Praxistest zu prüfen):** Bei Plänen ohne farblich markierte Wochenenden und mit langen Reihen leerer Tage könnte sich das Modell bei reinen Streifen ohne Kopfzeile um ±1 Tag verzählen. Falls sich das in der Praxis zeigt, kann später optional die Kopfzeile mit aufgenommen werden.
