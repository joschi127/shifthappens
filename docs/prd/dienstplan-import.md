# PRD: Dienstplan-Import per Foto

Ziel: Der Nutzer fotografiert einen Dienstplan oder lädt ein Bild hoch (JPG, PNG), markiert seine **eigene Zeile** (standardmäßig über die volle Blattbreite – nur vertikal ausrichten, horizontal kein genaues Zielen nötig) und lässt diesen Streifen von einem KI-Modell in der Cloud auswerten. Die App schlägt daraus die Schichten des gewählten Monats vor und trägt sie nach Bestätigung ein.

## Grundsätze

- **Datenschutz durch Zuschnitt:** Nur der vom Nutzer gewählte Zeilenstreifen verlässt das Gerät – ohne Zeilen von Kollegen und ohne EXIF-Metadaten. Für einfache Smartphone-Bedienung darf der Streifen links und rechts bis zum Blattrand reichen (eigene Namensspalte und Summenspalten ignoriert das Modell); wer seinen eigenen Namen nicht mitsenden möchte, kann die linke Kante optional nach rechts ziehen. Vor dem Absenden sieht der Nutzer exakt diesen Streifen als Vorschau.
- **Das Foto bleibt flüchtig:** Originalfoto und Streifen liegen nur im Arbeitsspeicher, nie in IndexedDB, im Export oder im Drive-Sync. Nur bestätigte Schichten werden gespeichert.
- **Kein eigenes Backend, keine Geheimnisse in der App:** Die KI-Anbindung läuft über **Firebase AI Logic** (Vertex AI / Agent Platform in einer EU-Region) mit **Firebase App Check** (reCAPTCHA Enterprise), siehe [ADR 0016](../adr/0016-ki-erkennung-ueber-firebase-ai-logic.md).
- **Offline First für die Kern-App:** Alle Kernfunktionen (Kalender, Vorlagen, manuelle Eingabe) bleiben offline nutzbar. Nur die automatische Foto-Erkennung benötigt eine Internetverbindung und weist offline klar darauf hin.
- **Lieber unsicher als falsch:** Was das Modell nicht sicher lesen kann (z. B. durchgestrichen, handschriftlich geändert, abgeschnitten oder unscharf), wird als unsicher bzw. „zu prüfen“ markiert und nie stillschweigend geraten.

## Architekturentscheidungen

| ADR | Inhalt |
|---|---|
| [0001](../adr/0001-texterkennung-lokal-vor-cloud.md) | ~~Texterkennung lokal (Tesseract.js)~~ – ersetzt durch ADR 0016 |
| [0002](../adr/0002-schichtkuerzel-an-schicht-vorlage.md) | Schichtkürzel an der Schicht-Vorlage |
| [0003](../adr/0003-import-einstellungen-in-dexie-mit-sync.md) | Import-Einstellungen in Dexie, mit Backup und Sync |
| [0012](../adr/0012-abwesenheiten-als-vorlagen-art.md) | Abwesenheiten (z. B. Urlaub) als eigene Art von Schicht-Vorlage |
| [0013](../adr/0013-kombinierte-schichtkuerzel-ueber-zwei-tage.md) | Kombinierte Schichtkürzel über zwei Tage (Nachtdienste) |
| [0014](../adr/0014-herkunft-und-pruefhinweis-an-schichten.md) | Herkunft, Änderungsverlauf und Prüfhinweis an Schichten; erneuter Import überschreibt |
| [0016](../adr/0016-ki-erkennung-ueber-firebase-ai-logic.md) | KI-gestützte Dienstplan-Erkennung über Firebase AI Logic statt lokaler OCR |

## Referenz-Beispiele

Fünf Dummy-Dienstpläne mit erwarteten Werten liegen in [`docs/beispiele/dienstplaene/`](../beispiele/dienstplaene/README.md) (ergänzt durch private Testfotos in `local/dienstplaene/`). Sie dienen als Maßstab für Prompt und Erkennungsqualität.

| Variante | Format | Rolle |
|---|---|---|
| 1 | eine Zeile pro Person, Namens- und Kürzelspalte, Legende | Standardfall einzeilig |
| 2 | wie 1, nur Kürzelspalte | Pläne ohne Namensspalte |
| **3** | **realistisch:** 5 Unterzeilen pro Person (D/S/B/A/E), farbige dreistellige Kürzel, Foto um 90° gedreht mit Falz | **Hauptfall** |
| 4 | wie 3, mit handschriftlichen Korrekturen und Notizen | Handschrift & Prüfhinweise |
| 5 | wie 3, echte Handyfotos (Querformat, Hochformat/gewölbt, Kopfstand, Dokumentenmodus) | Praxistest |
| 6 | 31 Tage (August 2026), vollständig anonymisierte Version eines echten Fotos (`F03`, `N05`, `N07`, `RB`/`RB2`, Kopfnotizen, zweites Blatt unten) | Praxistest 31 Tage & Uhrzeiten |

## Unterstützte Planformate (V1)

- **Lage:** horizontal, die Tage sind Spalten (von links nach rechts, Tag 1 bis 28/29/30/31). Vertikale Pläne folgen bei Bedarf später.
- **Aufbau je Person:** beliebig – eine Zeile (Variante 1/2) oder mehrere Unterzeilen (z. B. `D`/`S`/`B`/`A`/`E` wie in Variante 3–5). Eine vorherige Auswahl des Planformats ist nicht mehr nötig; das Modell erkennt den Aufbau direkt im Streifen.
- **Zeitraum:** immer ein Kalendermonat. Monat und Jahr werden vom Nutzer vor der Erkennung gewählt; **vorausgewählt ist immer der Folgemonat**.

## Ablauf und Funktionsumfang

1. **Monat, Jahr und Bild wählen**
   - Der Nutzer wählt **Monat** und **Jahr** (Standard: immer der nächste Kalendermonat, z. B. Mitte Dezember → Januar des Folgejahrs).
   - Foto direkt über die Kamera aufnehmen oder Bilddatei (JPG, PNG) auswählen.
   - **Normalisieren:** Das Bild wird über das Canvas neu gezeichnet. Dadurch wird die EXIF-Drehung angewendet, alle Metadaten (z. B. GPS) werden entfernt und sehr große Fotos verkleinert.
   - **HEIC:** Wird gelesen, wenn der Browser es unterstützt, sonst klarer Hinweis.
   - **PDF:** Noch im Ideen-Backlog; bis dahin Hinweis, einen Screenshot zu verwenden.
2. **Eigene Zeile als Streifen wählen (vereinfachte Smartphone-Bedienung)**
   - **Volle Blattbreite als Standard:** Der Zuschnitt startet von ganz links bis ganz rechts (`left = 0`, `right = 1`). Der Nutzer muss am kleinen Smartphone-Bildschirm praktisch nur noch **vertikal** seine eigene Zeile treffen – kein fummeliges Zielen auf die exakte linke/rechte Spaltengrenze. Blattrand, eigene Namensspalte, Mitarbeiter-Kürzelspalte (`Kz.`), Unterzeilen-Spalte (`D/S/B/A/E`) und rechte Summenspalten werden von der KI ignoriert.
   - **Drehen (90°):** Schnelle Knöpfe zum Aufrichten von Hochkant-Fotos.
   - **Geraderichten (−10° bis +10°):** Schieberegler mit waagerechten Hilfslinien, um leicht schräg fotografierte Blätter gerade zu legen, damit keine Nachbarzeilen in den Ausschnitt rutschen.
   - **Zoomen & Schwenken:** Zwei-Finger-Zoom zum komfortablen Arbeiten auf kleinen Smartphone-Displays.
   - **Zeile antippen (Standard An, ohne OCR), Zeile hoch/runter & Kanten nachziehen:** Ein Tipp auf die eigene Zeile schiebt den Streifen direkt auf diese Höhe und rastet auf die Grenzen der Namensspalte ein; über die Buttons „Eine Zeile hoch“ / „Eine Zeile runter“ lässt sich direkt in die Nachbarzeile springen. Oben und unten lassen sich danach frei nachjustieren; links/rechts können optional hereingezogen werden (z. B. um den eigenen Namen wegzuschneiden).
   - **Datenschutz-Vorschau:** Vor dem Klick auf „Streifen erkennen“ zeigt die App exakt das ausgeschnittene Streifenbild, das an das KI-Modell gesendet wird.
3. **KI-Erkennung über Firebase AI Logic**
   - Firebase, Vertex AI Backend (EU-Region) und App Check (reCAPTCHA Enterprise) werden erst beim Start der Erkennung geladen.
   - Übertragen wird ausschließlich der zugeschnittene JPEG-Streifen (max. ~1800 px breit, ohne EXIF) zusammen mit einem strukturierten Prompt:
     - Monat, Jahr, Tagesanzahl (28–31) sowie alle Wochentage inkl. Wochenenden (Sa/So) als Spalten-Anker (in typischen Plänen farbig hinterlegt).
     - Die hinterlegten Schichtkürzel (inkl. Kombinationen), Abwesenheitskürzel und Ignorier-Kürzel als Kontext (kein Zwang – unbekannte Kürzel werden ehrlich gemeldet).
     - Klare Regeln: Summenspalten rechts (`Ist`, `Soll`, `Übertr.`) ignorieren; leere Tage / `-` als frei melden; Handschrift, Durchstreichungen oder unleserliche Zellen als `uncertain` / `handwritten` kennzeichnen und nie raten.
   - **Strukturierte Antwort (`responseSchema`):** JSON-Array für alle Tage des Monats (`day`, `duty`, `absence`, `standby`, `startTime`, `endTime`, `uncertain`, `handwritten`, `note`).
4. **Zuordnung: Uhrzeiten als Prio 1, Kürzel als Prio 2** (`resolveShifts.ts`)
   - **Hat der Plan Uhrzeiten (`A`/`E`), haben die Uhrzeiten Vorrang** (weil Kürzel wie `F02` → `FXX` wechseln oder ein `F01` ausnahmsweise andere Zeiten haben kann; beim Zeitvergleich gilt eine Toleranz von ±5 Minuten rund um Mitternacht, damit z. B. `23:57`/`05:57` auf dem Papier sauber zu `00:00`/`06:00` in einer Nachtdienst-Vorlage passen):
     - **Kürzel & Uhrzeiten stimmen überein** (inkl. kurzer Basis-Kürzel wie `F` für `F01`/`F02`/`FXX` oder `N + B + F` für `N01 + B11 + F02`) **oder die Vorlage hat gar keine Kürzel gepflegt** und passt eindeutig per Uhrzeit (ohne exakten Kürzelkonflikt einer anderen Vorlage – ein grobes 1-Buchstaben-Kürzel wie `M` einer anderen Vorlage löst dabei kein unnötiges `?!` aus): direkt sicher (`ok`, ohne `?!`).
     - **Unbekanntes Kürzel (`X99`) bei einer Vorlage mit anderen Kürzeln**, aber eindeutige Uhrzeiten (auch beim Nachtdienst-Folgetag über `splitStartTime`/`splitEndTime`): wird direkt der passenden Vorlage zugeordnet und als `?!` markiert.
     - **Bekanntes Kürzel einer anderen Vorlage, aber andere Uhrzeiten im Plan:** Passt eine andere Vorlage zu den Uhrzeiten, gewinnt diese (`?!`); gibt es keine passende Vorlage, greift als Rückfall das Kürzel (`?!` mit Hinweis auf die abweichenden Plan-Zeiten, die im Zuordnungs-Dialog per Tipp direkt für diesen einen Tag übernommen werden können).
     - **Mehrere Vorlagen mit denselben Uhrzeiten:** Das Kürzel (exakt oder kurzes Basis-Kürzel) löst den Gleichstand auf (Prio 2).
   - **Hat der Plan keine Uhrzeiten** (z. B. einzeilige Pläne wie Variante 1 oder Abwesenheiten wie `U`): Kürzel-Zuordnung (exakt zuerst, dann kurzes Basis-Kürzel wie `F` für `F01`/`F02` mit Ziffern – reine Buchstabenkürzel wie `FB` bleiben geschützt; Kombinationen über 2 Tage vor einzelnen Kürzeln, [ADR 0013](../adr/0013-kombinierte-schichtkuerzel-ueber-zwei-tage.md), Abwesenheiten nach [ADR 0012](../adr/0012-abwesenheiten-als-vorlagen-art.md)).
   - **„Kürzel ohne Eintrag“** (`-`, `–`, `—` sowie die Ignorier-Liste) erzeugen nichts.
   - **Unbekannte Einträge** bleiben offen; in der Bestätigungsansicht können sie zugeordnet („Kürzel merken“), direkt als neue Vorlage angelegt, einmalig übersprungen oder dauerhaft ignoriert werden.
5. **Bestätigungsansicht & Speichern**
   - Zeigt pro Tag das Ergebnis. Unsichere oder handschriftlich geänderte Tage sind gelb hervorgehoben (`?!`) mit dem Grund (z. B. Handschrift-Hinweis der KI).
   - Korrektur per Tippen auf einen Tag.
   - **Konflikte & erneuter Import** ([ADR 0014](../adr/0014-herkunft-und-pruefhinweis-an-schichten.md)): Früher importierte Schichten des Monats werden überschrieben, entfallene entfernt; von Hand geänderte importierte Schichten und selbst angelegte Schichten sind geschützt bzw. einzeln wählbar.
   - Speichern über `shiftFromType()` inkl. Herkunftsfeldern, `review` (falls unbestätigt unsicher/Handschrift) und `markLocalModified()` für den Drive-Sync.

## Warum die lokale OCR verworfen wurde (Historie)

Zwischen Oktober und Dezember 2026 wurde eine rein lokale Erkennung mit `tesseract.js` vollständig umgesetzt und optimiert (Simulationsergebnisse siehe [ADR 0001](../adr/0001-texterkennung-lokal-vor-cloud.md)). Auf echten Handyfotos im Alltag reichte die Erkennungsqualität dennoch nicht aus, und jede Anpassung band den Code enger an ein einzelnes Planformat. Mit [ADR 0016](../adr/0016-ki-erkennung-ueber-firebase-ai-logic.md) wurde die lokale OCR deshalb vollständig entfernt und durch den KI-gestützten Streifen-Upload ersetzt.

## Einstellungen

- **Schichtkürzel im Dienstplan** an der Schicht-Vorlage, einzeln oder als Kombination (umgesetzt).
- **Art der Vorlage** „Schicht“ oder „Abwesenheit“ ([ADR 0012](../adr/0012-abwesenheiten-als-vorlagen-art.md), umgesetzt).
- **Kürzel ohne Eintrag** unter Einstellungen → Dienstplan-Import (umgesetzt).
- Das frühere Feld „Name im Dienstplan“ wird für die KI-Erkennung nicht mehr benötigt (bleibt im Datenmodell nur für abwärtskompatible Backups erhalten).

## Einschränkungen in V1

- Nur horizontale Pläne und volle Kalendermonate.
- Erfordert eine Internetverbindung für die automatische Erkennung (Offline-Hinweis vorhanden).
- Ein Kürzel pro Dienstzeile/Tag; Kombinationen über höchstens zwei Tage.

## Umsetzungsschritte

1. ✅ **Datenmodell und Einstellungen (I & II):** Schichtkürzel, Abwesenheits-Vorlagen (ADR 0012), Kombinationen (ADR 0013), Herkunft & Prüfhinweis (ADR 0014), Backup/Sync.
2. ✅ **Kürzel auflösen, Bestätigungsansicht, Konflikte, Speichern & erneuter Import** (`resolveShifts.ts`, `importPlan.ts`, `ScheduleImportView.vue`).
3. ✅ **Architekturwechsel (ADR 0016) & Rückbau der lokalen OCR:** `tesseract.js`, Sprachdaten, alte OCR-Module und PoC-Skripte entfernt.
4. ✅ **Neuer Streifen-Zuschnitt (`StripCropper.vue`, `stripCrop.ts`):** Foto-App-Zuschnitt mit 4 Kanten, Zoom/Pan, 90°-Drehung, Geraderichten, optionalem Antippen der Zeile ohne OCR und Datenschutz-Vorschau.
5. ✅ **Firebase AI Logic & Gemini-Anbindung (`aiRecognizer.ts`, `aiPrompt.ts`):** `firebase/ai` (`AgentPlatformBackend` EU) + `firebase/app-check` (reCAPTCHA Enterprise), Prompt mit Wochenend-/Kürzel-Kontext, `responseSchema`, Integration in `ScheduleImportView.vue` (Monat & Jahr, Standard: Folgemonat).
6. ✅ **Eigenständiger Praxistest & Prompt-Optimierung (14.12.2026):** Live-Benchmark im Headless-Browser gegen Firebase AI Logic (`AgentPlatformBackend('eu')`, `gemini-3.8-flash`, `ThinkingLevel.LOW`, App Check Debug-Token) über 10 realistisch zugeschnittene Streifen – sowohl eng zugeschnitten als auch in **voller Blattbreite (`left = 0`, `right = 1` inkl. Blattrand, Namensspalte, `Kz.`-Spalte, `D/S/B/A/E` und Summenspalten)** (Varianten 1, 4, 5 inkl. gewölbtem Hochformat & SW-Dokumentmodus sowie zwei Zeilen aus `local/dienstplaene/`):
   - **Ergebnis (volle Blattbreite):** 9 von 10 Streifen zu **100 %** korrekt (inkl. beider Zeilen des echten Plans: 60/60 D, 60/60 S, 60/60 B), gesamt **287/298 D (96,3 %)**, **238/238 S (100 %)**, **236/238 B (99,2 %)**, **Handschrift 2/2 (100 %)**, 0 Kürzel-Lesefehler; einziger Restfall war ein +1-Versatz an einem weißen Papierfalz in Variante 4.
   - **Modellvergleich:** `gemini-3.5-flash-lite` war schneller (~4 s), versetzte aber `B11` systematisch um ±1 Tag und übersah auf dem gewölbten Hochformatfoto 2 Dienste → Standard bleibt `gemini-3.8-flash`.
   - **Prompt-Optimierung:** Visueller Wochen-Rhythmus (Werktags- vs. Wochenend-Blöcke), explizites Ignorieren von Blattrand/Name/`Kz.`/`D-S-B-A-E` links und Summenspalten rechts, doppelseitige Gegenprüfung (links Tag 1, rechts Tag N + letztes Wochenende) sowie vertikaler Spalten-Anker für die Bereitschaftszeile (`B11`).
7. ✅ **Doku (Einrichtung):** README (Firebase/App Check/GitHub Actions) und Changelog aktualisiert; ausführlicher Datenschutzhinweis folgt bei Bedarf vor Release.
