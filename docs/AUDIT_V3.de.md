# EZdev Audit v3: Befunde, Umsetzung, offene Punkte

Stand: 10.12.2026 · Branch: `audit-v3/ui-foundation-and-ci` · Basis: `main@8ed6f0a`

## 1. Was in diesem Branch geändert wurde

| Datei | Änderung | Risiko |
|---|---|---|
| `constants/theme.ts` | Design-Tokens, 4 Breakpoints, reine Layout- & Querformat-Funktionen (`isLandscapeViewport`, `isCompactHeightLandscape`, `shouldUseTwoColumnLayout`) | Keins |
| `hooks/useBreakpoint.ts` | Responsiver Hook (`useWindowDimensions`) inkl. `isLandscape`, `isCompactLandscape` & `isTwoColumnLayout` | Keins |
| `app/(tabs)/_layout.tsx` & Tab-Stack-Layouts | Ab 1024 px feste, saubere Sidebar links (`uikit`, 224 px); im Handy-Querformat (`height < 520`) kompakte 44-px-Tabbar mit Labels neben den Icons sowie flachere Stack-Header (42 px) | Gering, Handy-Hochformat unverändert |
| `app/(tabs)/settings/index.tsx` | Doppelten Header („Settings“) und doppelte „Add Provider“-Buttons entfernt (ein zentraler „Add Custom Provider“-Einstieg im Provider-Picker); `AdvancedProviderDiagnostics` unter die Picker verschoben und im Simple-Modus ausgeblendet (außer bei Fehler/Custom Format); 2-Spalten-Querformat-Layout für AI-Status + Provider, Persona-Karten und durchsuchbare/einklappbare Backup-Keys | Gering, alle Funktionen erhalten |
| `app/(tabs)/(home)/index.tsx`, `chat/index.tsx`, `tools/index.tsx` | Zentrierte `contentMaxWidth`-Container, kompaktes Guest-Banner & 2-Spalten-Empty-States im Querformat; Synapse Graph bleibt vollflächig | Gering |
| `.github/workflows/lint.yml` | `continue-on-error` entfernt, Typecheck und Tests getrennt, `concurrency` | Gewollt: rote Checks zeigen echte Fehler |
| `__tests__/utils/ui-foundation-v3.test.ts` | Erweiterte Tests: Breakpoints, Querformat-Helfer, Settings-Entschlackung, CI-Gate, Sidebar | Keins |
| `scripts/test-runner.js` | Neue Suite Nr. 17 registriert | Keins |

## 2. Bereits erledigt (durch Commit 8ed6f0a, live bestätigt)

- Seitentitel pro Route, Meta-Description, OG-Tags
- Eigene 404-Seite, `robots.txt`, `manifest.json`
- Icons auf `/tools` nicht mehr kaputt
- Ein Name: EZdev, Dev0 Agent, EZdev Free AI; `rork-default` nicht mehr sichtbar
- 8-Zustands-Logik für Free-AI-Status
- YOLO Mode heißt jetzt Autonomous Edit Mode, Restore Point vor autonomen Änderungen
- Settings in 7 Bereiche gegliedert, Reasoning-Effort korrekt ausgegraut
- Impressum, Datenschutz, Nutzungsbedingungen verlinkt (Inhalte noch Platzhalter)
- Security-Header in `netlify.toml`

## 3. Offene Befunde

### P0

1. **Private E-Mail-Adresse im öffentlichen Repo.** `firestore.rules` und `__tests__/integration/full-system-security-and-parity.test.ts` enthalten die Owner-Gmail im Klartext. Widerspricht der eigenen Regel "Zero PII" in `utils/free-ai-pool.ts`. Lösung: Firebase Custom Claim `owner: true` per Admin-SDK setzen, Regel auf `request.auth.token.owner == true` umstellen, Test-Fixture auf `owner@example.com`. Reihenfolge wichtig: erst Claim setzen, dann Regel deployen, sonst sperrst du dich aus. Die Adresse bleibt in der Git-Historie; wer das nicht will, braucht `git filter-repo`.
2. **Impressum mit Platzhaltern live.** `[OPERATOR NAME / LEGAL ENTITY]` ist öffentlich sichtbar. Vor jeder Verbreitung ausfüllen.
3. **EAS-Android-Build bei jedem Push auf main.** `eas-build.yml` startet bei jeder Doku-Änderung einen Build, `bun-version: latest` und `eas-version: latest` sind nicht gepinnt, `eas init ... || true` verschluckt Fehler. Lösung: nur `workflow_dispatch` oder Tags `v*`, Versionen pinnen.

### P1

4. **Offener NVIDIA-Proxy.** `netlify.toml` leitet `/api/nvidia/*` ungefiltert an `integrate.api.nvidia.com` weiter, ohne Rate-Limit. Jeder kann deine Domain als Proxy nutzen. Lösung: über die bestehende Rate-Limit-Function routen oder entfernen.
5. **Riesige Screen-Dateien.** `settings/index.tsx` 148 KB, `FreeAIPoolModal.tsx` 80 KB, `AdvancedProviderDiagnostics.tsx` 75 KB, `chat/index.tsx` 73 KB, `tools/index.tsx` 69 KB. Schwer wartbar, schwer für KI-Agenten (Kontextfenster), schlechtes Code-Splitting. Ziel: keine Datei über 25 KB.
6. **Native Konfiguration noch Rork-Template.** `app.json`: `scheme: rork-app`, `slug: studio-mobile-ide`, Bundle-IDs `app.rork.*`, Splash `#ffffff` (weißer Blitz vor dunkler App), `orientation: portrait`, `supportsTablet: false`. Bundle-IDs nur ändern, solange die App nicht im Store ist.
7. **PWA nicht installierbar.** `manifest.json` hat nur `favicon.ico`. Es fehlen PNG-Icons 192 und 512 plus `maskable`.
8. **Farbsystem uneinheitlich.** Brand-Grün `#10B981` ist theme-color, App-Primary ist Blau `#3B82F6`. Entscheidung treffen und über `constants/theme.ts` durchziehen.
9. **Keine Sprache außer Englisch.** `lang="en"` fest in `app/+html.tsx`.

### P2

10. Offener PR #77 hat einen leeren Diff (`.cursorrules` identisch mit main). Schließen, Branches `JONIMONI09-patch-1` und `JONIMONI09-patch-for-ci` löschen.
11. `package.json` heißt `expo-app`. Auf `ezdev` umbenennen.
12. `public/assets/aistudio/` enthält Audit-Dokumente, die öffentlich ausgeliefert werden. In `docs/` verschieben.
13. Commit-Historie: fast alles direkt auf main, sehr große Commits (8ed6f0a: +5.254/-376 Zeilen). Künftig pro Paket ein Branch und ein PR.

## 4. Neues UI-Konzept (Roadmap)

| Gerät | Breite | Layout |
|---|---|---|
| Handy | < 600 | Tabbar unten, Chat Vollbild, Dateien als Bottom Sheet |
| Tablet | 600-1023 | Tabbar unten, 2-Spalten-Karten, Chat mit seitlichem Plan-Panel ab Querformat |
| Laptop | 1024-1439 | Sidebar links (umgesetzt), Chat + Plan/Diff-Panel rechts, 3 Spalten |
| Desktop | 1440+ | Sidebar, Dateibaum, Editor, Agent-Panel als 3 Bereiche, 4 Spalten |

Prinzipien: Plan vor Ausführung sichtbar, jede Agent-Änderung als Diff mit Annehmen/Ablehnen, Restore Point immer einen Klick entfernt, Synapse Graph als Hero auf Projects.

## 5. Abnahme für diesen Branch

- [ ] CI `lint` grün (Typecheck + Tests). Falls rot: Fehler sind echte Vorbefunde, die vorher versteckt waren.
- [ ] Netlify Deploy Preview öffnen: auf Handy Tabbar unten, auf Laptop Sidebar links.
- [ ] Fenster schmal ziehen: Wechsel bei 1024 px ohne Reload.
- [ ] Alle 4 Tabs per Tastatur erreichbar.
