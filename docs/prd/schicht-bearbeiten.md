# PRD: Schicht bearbeiten

Ziel: Eine eingetragene Schicht lässt sich nachträglich anpassen, ohne sie zu löschen und neu einzutragen: andere Vorlage, von der Vorlage abweichende Zeiten für diesen einen Tag und ein abweichender Ort.

Datenmodell und Abwägung: [ADR 0018](../adr/0018-abweichungen-von-der-vorlage-an-der-schicht.md) (ergänzt [ADR 0006](../adr/0006-schicht-kopiert-werte-der-vorlage.md)).

## Grundsätze

- **Vorlage bleibt Standard:** Abweichungen gelten nur für die eine Schicht.
- **Abweichungen sind sichtbar:** Von der Vorlage abweichende Zeiten werden gelb mit Uhr-Symbol markiert („Von Vorlage abweichende Zeiten“).
- **Ort nur bei Bedarf:** Leer heißt Arbeitsort aus den Einstellungen.

## Funktionsumfang

1. **Öffnen:** Antippen einer Schicht in der Tagesliste des Kalenders öffnet „Schicht bearbeiten“ als Blatt von unten. Auch der Eintrag am Folgetag (2. Schichthälfte bzw. Ende einer Nachtschicht) öffnet die Schicht.
2. **Vorlage:** Auswahl aller Vorlagen. Ein Wechsel übernimmt alle Werte der neuen Vorlage (Name, Zeiten, Pause, Bereitschaft, 2. Teil); abweichende Zeiten entfallen.
3. **Zeiten:** Beginn, Ende, Pause (Minuten) sowie, falls die Schicht sie hat, Bereitschaft Beginn/Ende und 2. Teil Beginn/Ende. Bei Abweichung erscheint im Dialog der gelbe Hinweis mit dem Knopf „Zeiten der Vorlage übernehmen“.
4. **Ort:** Textfeld; als Platzhalter steht der Arbeitsort aus den Einstellungen. Der Ort erscheint in der Tagesliste mit Ort-Symbol und im geteilten Kalender bzw. `.ics`-Export statt des Arbeitsorts.
5. **Speichern / Abbrechen / Löschen:** Speichern oben rechts, Abbrechen über das Schließen-Symbol oder Herunterwischen, „Schicht löschen“ unten (mit Rückfrage). Wischen zum Löschen in der Liste bleibt.
6. **Abwesenheiten:** nur Vorlagenwahl, keine Zeiten, kein Ort.
7. **Tagesliste:** gelbe Zeile mit Uhr-Symbol „Von Vorlage abweichende Zeiten“ und, falls gesetzt, Zeile mit dem Ort. Im Monatsraster keine zusätzliche Markierung (der gelbe Punkt dort bedeutet „zu prüfen“).

## Einschränkungen

- Datum und Name einer Schicht lassen sich nicht direkt ändern (Name kommt aus der Vorlage).
- Bereitschaft oder 2. Teil lassen sich nicht hinzufügen oder entfernen, nur deren Zeiten ändern; dafür eine andere Vorlage wählen.
- Notizen sind weiterhin nicht bearbeitbar.

## Umsetzungsschritte

1. ~~Datenmodell `customTimes` und `location`, Hilfsfunktionen `timesDifferFromType` und `applyShiftType` mit Tests~~ *(umgesetzt)*
2. ~~Bearbeiten-Dialog (`ShiftEditModal.vue`) und Anzeige in der Tagesliste~~ *(umgesetzt)*
3. ~~Ort im Kalender-Abo und `.ics`-Export, Ort beim erneuten Import behalten, Plan-Zeiten aus dem Import als abweichend markieren~~ *(umgesetzt)*
4. ~~Playwright-Test: Pause und Ort ändern, Vorlage wechseln~~ *(umgesetzt)*
5. Test auf dem iPhone (Zeit-Auswahl im Blatt, Bedienung mit dem Finger) *(offen)*
