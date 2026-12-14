# Autonome Arbeitssitzung

Dieses Dokument beschreibt den Standard-Ablauf für längere, möglichst unterbrechungsfreie Arbeitssitzungen mit KI-Coding-Agenten in diesem Projekt. Die maßgebliche Skill-Definition liegt in [`.agents/skills/autonomous-session/SKILL.md`](../.agents/skills/autonomous-session/SKILL.md) (und als Verweis für Claude Code unter [`.claude/skills/autonomous-session/SKILL.md`](../.claude/skills/autonomous-session/SKILL.md)).

## Kurzüberblick (3 Phasen)

1. **Technischer Vorab-Check & einmalige Klärung:**
   Der Agent prüft zuerst lesend den relevanten Code, `docs/roadmap.md`, `docs/changelog.md` sowie ggf. `local/`, und bündelt dann **alle** offenen Fragen und Freigaben (Umfang, Tests/Live-Tests, Commits, Push/Deployment) in einem einzigen Dialog.
2. **Autonome Umsetzung, Push & Deployment:**
   Der Agent arbeitet das Paket eigenständig mit `update_steps` durch, trifft bei kleinen Detailfragen pragmatische Standardentscheidungen (und notiert diese als Annahmen) und stoppt **nur** bei echten Blockern oder nicht genehmigten externen/destruktiven Aktionen. Alle Regeln aus [`docs/guidelines.md`](guidelines.md) (Mobile First, Offline First, Datenschutz für `local/`, keine `Co-authored-by:`-Zeilen, Changelog-Pflicht) gelten uneingeschränkt. Nach grünem `npm test`, `npm run build` und Datenhygiene-Check folgen standardmäßig **Commit, `git push origin main` (= automatisches GitHub-Pages-Deployment)** sowie bei Änderungen unter `local/` auch `git push nas main`.
3. **Abschlussbericht:**
   Kompakte Zusammenfassung mit Ergebnissen (Commits, Tests, Build, Deployment), aktuellem Git-Status, Liste der getroffenen Annahmen und eventuellen nicht-blockierenden Folgefragen.
