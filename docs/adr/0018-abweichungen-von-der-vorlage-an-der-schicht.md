# 0018: Abweichende Zeiten und abweichender Ort an der Schicht

- **Status:** Angenommen. Ergänzt [ADR 0006](0006-schicht-kopiert-werte-der-vorlage.md).
- **Datum:** 24.12.2026
- **Feature:** [Schicht bearbeiten](../prd/schicht-bearbeiten.md)
- **Bezug:** [ADR 0014](0014-herkunft-und-pruefhinweis-an-schichten.md) (Herkunft, erneuter Import), [ADR 0017](0017-kalender-teilen-ueber-firebase-storage.md) (Kalender teilen)

## Kontext

Eine Schicht kopiert beim Eintragen die Werte ihrer Vorlage (ADR 0006). Damit lassen sich abweichende Zeiten für einen einzelnen Tag bereits speichern, die Oberfläche bot aber keine Eingabe. Nun können Schichten bearbeitet werden: andere Vorlage, andere Zeiten, anderer Ort.

Abweichende Zeiten sollen gelb markiert werden. Ein Vergleich mit der aktuellen Vorlage reicht dafür nicht: Ändert man später die Vorlage, würden alle älteren Schichten plötzlich als „abweichend“ gelten, obwohl niemand sie geändert hat.

Der Arbeitsort steht allgemein in den Einstellungen (Abschnitt „Arbeitsplatz“). Einzelne Schichten finden aber woanders statt (z. B. Fortbildung, anderer Standort).

## Entscheidung

- **`customTimes` an der Schicht:** Wird beim Speichern im Bearbeiten-Dialog gesetzt, wenn Zeiten oder Pause von der Vorlage abweichen (`timesDifferFromType`), sonst entfernt. Der Dienstplan-Import setzt es, wenn für einen Tag die Plan-Zeiten übernommen werden. Bestehende Schichten ohne das Feld gelten als nicht abweichend, eine Migration ist nicht nötig.
- **Vorlage wechseln** (`applyShiftType`) übernimmt alle Werte der neuen Vorlage wie beim Eintragen und entfernt `customTimes`. ID, Herkunft, Notizen und Ort bleiben.
- **`location` an der Schicht:** optionaler abweichender Ort. Leer bedeutet: Arbeitsort aus den Einstellungen. Im geteilten Kalender und im `.ics`-Export hat er Vorrang vor dem Arbeitsort. Abwesenheiten haben keinen Ort.
- **Erneuter Import** behält den Ort der ersetzten importierten Schicht. Abweichende Zeiten zählen wie andere Handänderungen über `lastChangeBy` (Hinweis „Von Hand geänderte importierte Schicht wird überschrieben“, ADR 0014).
- Beide Felder liegen in der Tabelle `shifts`, ohne Index. Die Dexie-Version und das Backup-Format bleiben unverändert.

## Konsequenzen

- Die Markierung zeigt nur bewusste Abweichungen, nicht die Folgen späterer Vorlagen-Änderungen.
- Wird eine Vorlage so geändert, dass sie zu einer bisher abweichenden Schicht passt, bleibt die Markierung, bis die Schicht erneut gespeichert wird.
- Wählt man „Alle vorhandenen Einträge für diesen Monat überschreiben“ beim Import, gehen auch abweichende Orte des Monats verloren.
