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
2. **Vorab genehmigte Aktionen:** ausdrücklich klären, was während der Sitzung ohne
   erneute Nachfrage erlaubt ist (z. B. `npm test`, `npm run build`, Mobile-First-UI-Check
   in 390 × 844 px, Live-Tests gegen Firebase AI mit Daten aus `local/dienstplaene/`,
   lokale `git commit`s, `git push` auf `origin/main` inkl. GitHub-Pages-Deployment,
   Commit/Push im privaten `local/`-Repo auf `nas/main`).
3. **Gewünschter Endzustand:** ob Änderungen nur lokal committed oder direkt gepusht
   und deployed werden sollen.

Triviale Ja/Nein-Fragen nicht einzeln stellen, sondern in den Vorab-Dialog bündeln.

## Phase 2: Autonome Umsetzung

Sobald der Vorab-Dialog beantwortet ist:

1. Fortschritt mit `update_steps` sichtbar halten und die Aufgaben ohne Unterbrechung
   für Kleinigkeiten durchgängig abarbeiten.
2. **Nicht-kritische Detailfragen:** die einfachste, sicherste und zu `docs/guidelines.md`
   passende Lösung wählen, die Annahme festhalten und weitermachen.
3. **NUR bei kritischen Punkten stoppen und nachfragen:**
   - Nicht genehmigte destruktive oder externe Nebenwirkungen (Löschen wichtiger Daten,
     ungenehmigtes `git push` / Deployment, Änderungen an Cloud-/Firebase-/GitHub-Einstellungen).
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
