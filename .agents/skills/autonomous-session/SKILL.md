---
name: autonomous-session
description: >-
  Ablauf für eine autonome mehrstufige Arbeitssitzung in diesem Repository:
  zuerst technischer Vorab-Check, dann alle offenen Entscheidungen und Freigaben
  gebündelt vorab klären, anschließend eigenständig mit dokumentierten Annahmen
  umsetzen (nur bei kritischen Blockern stoppen) und am Ende Ergebnisse,
  Annahmen sowie Folgefragen kompakt berichten.
---

# Autonome Sitzung (`autonomous-session`)

Diesen Ablauf verwenden, wenn der Maintainer eine autonome Arbeitssitzung startet
(z. B. unterwegs oder wenn nicht nach jedem kleinen Schritt zurückgefragt werden soll).

## Phase 1: Technischer Vorab-Check & gebündelte Klärung

Vor dem Klärungsdialog und vor jeder Änderung einen kurzen, rein lesenden
**technischen Vorab-Check** durchführen:

- Relevante Quelldateien, `docs/roadmap.md`, `docs/changelog.md`, betroffene PRDs/ADRs
  sowie lokale Notizen unter `local/` (falls vorhanden, z. B. `local/dienstplaene/`,
  `local/firebase-setup.md`) prüfen.
- Technische Machbarkeit, konkrete Umsetzungswege und Trade-offs klären sowie echte
  Blocker oder Unklarheiten identifizieren, damit Rückfragen auf Fakten basieren.

Danach alle offenen Entscheidungen und Freigaben in **einem** kompakten
`ask_question`-Dialog bündeln:

1. **Umfang & Prioritäten:** konkrete Arbeitspakete und gewünschte Reihenfolge.
2. **Vorab genehmigte Aktionen:** ausdrücklich bestätigen (Standard: alles für den
   vollständigen Durchlauf freigegeben):
   - `npm test`, `npm run build`, Mobile-First-UI-Check (390 × 844 px) und ggf.
     Live-Tests gegen Firebase AI mit Daten aus `local/dienstplaene/`.
   - **Commit, Push & Deployment (Standard):** lokaler `git commit` und
     `git push origin main` (löst automatisch das GitHub-Pages-Deployment auf
     `https://joschi127.github.io/shifthappens/` aus) sowie bei Änderungen unter
     `local/` auch Commit + `git push nas main`.
3. **Gewünschter Endzustand:** Standard ist „fertig getestet, committed, gepusht und
   auf GitHub Pages deployt“ – nur auf Wunsch des Maintainers lokal belassen.

Triviale Ja/Nein-Fragen nicht einzeln stellen, sondern in den Vorab-Dialog bündeln.

## Phase 2: Autonome Umsetzung

Sobald der Vorab-Dialog beantwortet ist:

1. Fortschritt mit `update_steps` sichtbar halten und die Aufgaben ohne Unterbrechung
   für Kleinigkeiten durchgängig abarbeiten.
2. **Nicht-kritische Detailfragen:** die einfachste, sicherste und zu `docs/guidelines.md`
   passende Lösung wählen, die Annahme festhalten und weitermachen.
3. **NUR bei kritischen Punkten stoppen und nachfragen:**
   - Nicht genehmigte destruktive oder externe Nebenwirkungen (Löschen wichtiger Daten,
     Änderungen an Cloud-/Firebase-/GitHub-Einstellungen, oder Push/Deployment falls
     dies im Vorab-Dialog ausdrücklich ausgeschlossen wurde).
   - Harte Blocker (fehlende Zugangsdaten oder `.env.local`, nicht lösbare Build-/Testfehler,
     unerwartete Regressionen ohne sicheren Fix).
   - Größere, schwer umkehrbare Architekturänderungen außerhalb des vereinbarten Umfangs.
4. **Repository-Regeln (`docs/guidelines.md`) immer einhalten:**
   - **Mobile First** (Oberflächen zuerst in Smartphone-Größe, z. B. 390 × 844 px, prüfen)
     und **Offline First** (PWA + Dexie.js).
   - **Sprache:** Code auf Englisch; Kommentare, UI, Doku (`docs/`), Changelog und
     Commit-Nachrichten auf Deutsch.
   - **Commits:** niemals eine `Co-authored-by:`-Zeile oder KI-Attribution verwenden.
   - **Datenschutz & Secrets:** niemals Inhalte, Namen, Einrichtungen oder Dateien aus
     `local/` oder `.env.local` ins öffentliche Repo, in Doku, ADRs oder Changelog
     übernehmen (höchstens anonyme Kennzahlen).
   - **Verifikation & Doku:** `npm test` und `npm run build` grün halten; signifikante
     Änderungen in `docs/changelog.md` unter `[Unreleased]` (und bei Bedarf PRD/ADR)
     nachführen; gestartete Dev-Server am Ende wieder beenden.
5. **Abschluss-Checkliste für Push & Deployment (sofern nicht vorab ausgeschlossen):**
   - `npm test` und `npm run build` laufen fehlerfrei durch.
   - `git status --short` und `git diff` auf Hygiene prüfen (keine privaten Dateien,
     Namen, Einrichtungen oder Secrets aus `local/` / `.env.local`).
   - Sauberer Commit auf Deutsch ohne `Co-authored-by:`.
   - `git push origin main` ausführen → löst das automatische GitHub-Pages-Deployment
     unter `https://joschi127.github.io/shifthappens/` aus.
   - Falls private Dateien in `local/` geändert/ergänzt wurden: dort separat committen
     und mit `git push nas main` sichern.

## Phase 3: Abschlussbericht, Annahmen & Folgefragen

Am Ende der Sitzung (oder bei einem kritischen Stopp) eine knappe Zusammenfassung
auf Deutsch liefern:

1. **Erledigte Punkte** (Commits, geänderte Dateien, `npm test`, `npm run build`,
   UI-/Live-Tests, Deployment-Status).
2. **Aktueller Stand** (`git status` im Haupt-Repo und ggf. in `local/`).
3. **Getroffene Annahmen** während der autonomen Umsetzung, damit der Maintainer sie
   schnell prüfen oder korrigieren kann.
4. **Offene Folgefragen** (nur nicht-blockierende Punkte, die bis zum Abschluss
   zurückgestellt wurden).
