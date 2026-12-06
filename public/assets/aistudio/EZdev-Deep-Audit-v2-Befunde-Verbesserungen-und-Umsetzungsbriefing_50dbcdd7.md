# EZdev Deep-Audit v2: Befunde, Verbesserungen und Umsetzungsbriefing

## Kurzfassung

Geprüft: `https://ezdev-dev0.netlify.app/` mit allen vier erreichbaren Routen (`/`, `/chat`, `/tools`, `/settings`), zusätzlich 9 Sonder-URLs (404-Test, `robots.txt`, `sitemap.xml`, `manifest.json`, `/projects`, `/plans`, `/graph`, `/login`, `/index.html`). Nichts wurde abgeschickt, kein Login, keine Projekte, keine Kosten.

Ergebnis in drei Sätzen: Die App ist funktional erreichbar, aber **technisch noch ein Rork/Expo-Prototyp im Rohzustand**: kaputte Icon-Font, kein Seitentitel, keine Meta-Daten, keine erreichbare 404-Seite, kein robots.txt, kein Manifest, kein Impressum, kein Datenschutz. Die größten Produktrisiken liegen im widersprüchlichen Free-AI-Status, in der fehlenden Absicherung des YOLO-Modus und in der Abhängigkeit vom internen `rork-default`-Provider. Die größte Chance liegt in einem sauberen Onboarding, das Replit, Cursor und Windsurf nicht haben: Sandbox + Synapse Graph + Agent in einem Browser-Tab.

**Neu gegenüber Audit v1:** 11 zusätzliche Befunde (Abschnitt 2), eine Herkunftsanalyse des Tech-Stacks (Abschnitt 3), rechtliche Pflichtangaben für deutsche Betreiber (Abschnitt 6), ein Wettbewerbsabgleich (Abschnitt 8), Datei-genaue Fix-Anleitungen (Abschnitt 9) und sieben getrennte Prompts statt eines Monolithen (Abschnitt 11).

---

## 1. Was ich konnte und was nicht

| Prüfbereich | Status | Hinweis |
|---|---|---|
| Alle öffentlichen Routen gerendert | Erledigt | 4 Seiten, Inhalt vollständig erfasst [1][2][3][4] |
| Sonder-URLs (404, robots, sitemap, manifest) | Erledigt | Alle liefern keine lesbare Seite |
| Browser-Konsole, Netzwerk-Tab, Bundle-Größe | **Nicht möglich** | Mein Browser gibt mir gerenderten Text, keine DevTools-Ausgabe |
| Repository lesen | **Nicht möglich** | Keine öffentliche Repo-Fundstelle zu „EZdev“, „Dev0“, `rork-default` oder der Kontaktadresse. Das Repo ist privat oder anders benannt |
| Lighthouse / Core Web Vitals | **Nicht möglich** | Ohne Repo oder DevTools keine Messwerte |
| Security-Header | **Nicht möglich** | Headerprüfung lieferte keine Antwort |
| Eingeloggte Funktionen, Agent-Läufe | Bewusst nicht ausgeführt | Deine Vorgabe: keine Kosten, nichts senden |

**Was ich von dir brauche, damit die nächste Runde wirklich tief geht:**

1. Repo-Link (GitHub/GitLab) oder ein ZIP des Projekts, mindestens `app/`, `package.json`, `app.json`, `netlify.toml`.
2. Ein Screenshot oder Copy-Paste der Browser-Konsole nach dem Laden von `/tools` (Chrome: F12 → Console) und des Netzwerk-Tabs gefiltert auf „Font“ und rote Einträge.
3. Einen Lighthouse-Report (Chrome: F12 → Lighthouse → Mobile → Analyze). Kostet nichts, löst keine KI-Anfragen aus.

Alternativ: Prompt 1 in Abschnitt 11 lässt deine Coding-KI genau diese Diagnose selbst erstellen.

---

## 2. Neue Befunde seit Audit v1

Nummerierung läuft weiter (v1 hatte 14 Punkte).

### 15. Kein `<title>` und keine Meta-Daten auf allen Seiten

**Status:** Bestätigt
Alle vier Seiten kamen ohne Seitentitel zurück; der Tab im Browser zeigt vermutlich nur die URL oder „localhost“ [1][2][3][4]. Es gibt keine Description, kein Open-Graph-Bild, kein Favicon-Link außer dem Standard-`favicon.ico`.

**Folge:** Wer den Link teilt (WhatsApp, Discord, LinkedIn), sieht eine leere Vorschau. Lesezeichen heißen „ezdev-dev0.netlify.app“. Google indexiert eine Seite ohne Titel.

**Fix:** Pro Route einen Titel nach dem Muster `Projekte · EZdev`, `AI Chat · EZdev`. Bei Expo Router über `<Head>` aus `expo-router/head`, sonst `document.title` im Layout plus statische Tags in `app.json → web`.

### 16. Keine erreichbare 404-Seite

**Status:** Bestätigt für den Testpfad, Ursache nicht verifiziert
`/diese-seite-gibt-es-nicht-404-test` liefert keine lesbare Seite. Entweder antwortet Netlify mit seiner Standard-404 oder die SPA lädt ein leeres Shell ohne Inhalt. Beides ist für Nutzer schlecht.

**Fix:** `public/_redirects` mit `/*  /index.html  200` plus eine `+not-found.tsx` (Expo Router) mit Link zurück zu Projekten.

### 17. `robots.txt`, `sitemap.xml` und `manifest.json` fehlen

**Status:** Bestätigt (alle drei nicht lesbar)
Ohne Manifest keine PWA-Installation, kein Home-Screen-Icon, kein Theme-Color auf Android. Ohne robots.txt crawlen Bots alles inklusive `/settings`.

**Fix:** Manifest mit `name: EZdev`, `theme_color: #10B981`, `background_color` dunkel, Icons 192/512. robots.txt mit `Disallow: /settings` und `Disallow: /chat`, da beides keine öffentlichen Inhalte sind.

### 18. Die App stammt sehr wahrscheinlich aus Rork; der Default-Provider heißt `rork-default`

**Status:** Starkes Indiz, nicht durch Repo bestätigt
Der sichtbare Provider-Schlüssel `rork-default` [4] und die Private-Use-Unicode-Zeichen auf `/tools` passen zu einem Expo/React-Native-Projekt, das per Rork erzeugt und als Web-Export auf Netlify abgelegt wurde.

**Risiko:** Wenn „AI for Free • Shared Key Pool“ in Wahrheit der Rork-Toolkit-Endpunkt ist, hängt dein komplettes „Completely free“-Versprechen an einem Dienst, den du nicht kontrollierst und dessen Limits, Logging und Verfügbarkeit du nicht kennst. Das ist das gefährlichste Einzelrisiko im Projekt, weil es dein Kernversprechen betrifft.

**Fix:** Prompt 2 in Abschnitt 11 lässt deine KI aufdecken, wohin die Requests tatsächlich gehen, und baut einen eigenen Proxy (Netlify Function) mit Rate-Limit davor.

### 19. Icon-Zeichen sind Private-Use-Unicode einer Icon-Font

**Status:** Bestätigt (Zeichen `` `` `` `` `` liegen im Bereich U+F000 bis U+F8FF) [3]
Das ist die Signatur von FontAwesome/Ionicons via `@expo/vector-icons`, deren `.ttf` im Web-Export nicht geladen wird. Die Home-, Chat- und Settings-Seite sind davon anscheinend nicht betroffen, nur `/tools`. Das deutet auf eine einzelne Komponente mit anderer Icon-Familie hin.

**Fix:** In der Tools-Komponente die Icon-Familie prüfen und entweder auf die Familie umstellen, die der Rest der App nutzt, oder die Font im Root-Layout über `useFonts` vorladen und bis `fontsLoaded` einen Splash halten. Langfristig: SVG-Icons (lucide-react-native), die keine Font brauchen.

### 20. „Sign in with Google in AI for Free“ ist ein Satz mit drei Begriffen, die nirgends erklärt werden

**Status:** Bestätigt [2]
„AI for Free“ ist gleichzeitig Providername, Settings-Bereich und Anmeldeort. Ein neuer Nutzer weiß nicht, wo er klicken soll. Es gibt im Chat-Banner keinen Button, nur Text.

**Fix:** Banner mit zwei klaren Aktionen: „Mit Google anmelden“ und „Als Gast weiter“. Der Login-Flow gehört nicht in die Settings-Provider-Karte.

### 21. „Workflow & Cron (0)“ im Gastmodus

**Status:** Bestätigt [2]
Cron-Jobs setzen einen Server voraus, der Jobs ausführt, wenn der Tab zu ist. Im Browser-Sandbox-Gastmodus ist das entweder nicht möglich oder nicht persistent. Die Anzeige verspricht etwas, das der Modus nicht halten kann.

**Fix:** Im Gastmodus ausblenden oder mit Tooltip „Nur mit Anmeldung“ deaktivieren.

### 22. Die Chat-Vorschläge sind generisch und führen in Sackgassen

**Status:** Bestätigt [2]
„Create a new project for me“, „Explain how I should start“, „Which programming languages do you support?“, „Help me with a code idea“. Keiner dieser Vorschläge zeigt die Stärke des Produkts (Graph, Sandbox, Restore Points).

**Besser (vier Vorschläge, je unter 60 Zeichen):**
- „Starte ein React-Projekt mit Login-Screen“
- „Erkläre mir diesen Code als Synapse Graph“
- „Finde Bugs in meiner hochgeladenen ZIP“
- „Erstelle einen Plan, bevor du etwas änderst“

### 23. 17 API-Anbieter werden gleichwertig nebeneinander gelistet

**Status:** Bestätigt [4]
Groq, Gemini, OpenRouter, Cerebras, Hugging Face, SiliconFlow, OpenAI, Anthropic, DeepSeek, Mistral, xAI, NVIDIA, Cohere, Together, Fireworks, Perplexity, Zhipu, Moonshot. Für Cursor-Nutzer ist das vertraut, für Anfänger überfordernd. Die sechs „FREE“-Badges sind korrekt markiert, aber „Mistral AI FREE“ steht in der zweiten Gruppe ohne Stern, was inkonsistent wirkt.

**Fix:** Zwei Reiter: „Kostenlos starten“ (6 Anbieter mit Free Tier) und „Eigener Anbieter“ (Rest, eingeklappt). Gleiche Badge-Logik überall.

### 24. Reasoning-Einstellungen nennen Modelle, die der Free-Provider nicht hat

**Status:** Bestätigt [4]
„Reasoning Effort (OpenAI o-series / GPT-5 / Claude / Gemini)“ wird angezeigt, während nur `rork-default` aktiv ist. Die Einstellung hat in diesem Zustand keine Wirkung, wird aber nicht als wirkungslos gekennzeichnet.

**Fix:** Optionen nur anzeigen, wenn das aktive Modell sie unterstützt; sonst ausgegraut mit Hinweis „Wird von Dev0 Free nicht unterstützt“.

### 25. Persona-Namen passen nicht zum Web-Fokus der Oberfläche

**Status:** Beobachtung [4]
„Android Expert (Kotlin, Java, Jetpack Compose)“ als zweite Persona legt nahe, dass die App ursprünglich für mobile Entwicklung gedacht war. Wenn EZdev im Browser läuft und Web-Projekte baut, sollte „Web Developer“ an erster Stelle nach „Standard“ stehen.

---

## 3. Tech-Stack-Analyse (aus öffentlichen Indizien)

| Indiz | Schluss | Sicherheit |
|---|---|---|
| Private-Use-Unicode auf `/tools` | Icon-Font aus `@expo/vector-icons` nicht geladen | Hoch |
| `rork-default` als Provider-ID | Projekt mit Rork erzeugt, nutzt Rork-Toolkit-Endpunkt | Hoch |
| Routen `/chat`, `/tools`, `/settings` ohne Suffix | Expo Router Web-Export oder ähnlicher SPA-Router | Mittel |
| Kein Titel, kein Manifest, keine robots.txt | Standard-Export ohne Web-Nachbearbeitung | Hoch |
| Netlify-Subdomain | Statischer Deploy ohne eigene Domain und ohne Functions | Mittel |
| „Dev0 v1.9“ im Footer | Versionsnummer wird manuell gepflegt | Niedrig |

Was das praktisch bedeutet: Du hast ein mobiles App-Gerüst, das als Website ausgeliefert wird. Das ist kein Fehler, aber es erklärt alle Web-spezifischen Lücken auf einmal. Die Lösung ist nicht Neuschreiben, sondern eine „Web-Härtungsrunde“ (Abschnitt 9, Paket A).

---

## 4. Bestätigte Fehler aus v1, die weiterhin offen sind

Alle 14 Punkte aus Audit v1 sind beim erneuten Rendern unverändert vorhanden [1][2][3][4]. Zusammenfassung der P0-Punkte:

| Nr. | Fehler | Fundstelle | Aufwand |
|---:|---|---|---:|
| 1 | Kaputte Icons | `/tools` | 1–3 h |
| 2 | Namen EZdev / Dev0 / Studio AI / rork-default | `/chat`, `/settings` | 2–4 h |
| 3 | „1 active“, „0 masked pool keys“, „Completely free“ gleichzeitig | `/settings` | 4–8 h |
| 4 | YOLO Mode ohne Schutz | `/settings` | 1–2 Tage |

---

## 5. Mobile, Tastatur, Barrierefreiheit: was ohne DevTools zu erwarten ist

Da ich keine Viewport-Screenshots bekomme, folgt hier das, was aus der Struktur mit hoher Wahrscheinlichkeit folgt:

- **Settings-Seite**: 17 Provider-Karten, 5 Personas, 3 Editor-Optionen und 3 Behavior-Toggles auf einer Route. Auf 375 px Breite ist das eine Seite mit geschätzt 4.000 bis 6.000 px Höhe ohne Sprungmarken.
- **Chat**: Die Sub-Agent-Leiste „Sub-Agents (0) Workflow & Cron (0) + Configure / Launch Sub-Agent“ liegt vermutlich horizontal neben dem Eingabefeld und wird auf Smartphones gequetscht oder umgebrochen.
- **Tools**: Zwei Status-Karten plus Registry-Navigation. Bei kaputten Icons sind Icon-only-Buttons für Screenreader stumm.
- **Fokus**: React-Native-Web rendert `Pressable` als `div` mit `role="button"`, was Tastaturbedienung meist erlaubt, aber keinen sichtbaren Fokusring liefert, wenn nicht explizit gestylt.
- **Sprache**: Das `lang`-Attribut im `<html>` ist bei Expo-Exports standardmäßig `en`. Für Screenreader deutscher Nutzer falsch, sobald du Deutsch einführst.

Testmatrix und Akzeptanzkriterien aus v1 gelten unverändert (320/375/390/430/768/1024/1366/1440).

---

## 6. Recht und Vertrauen: Pflichtangaben für einen deutschen Betreiber

Du bist in Deutschland, die App ist öffentlich, sie bietet Google-Login, verarbeitet Chat-Inhalte und Projektdateien und ruft eine Sponsor-Seite auf. Daraus folgt nach meinem Kenntnisstand (keine Rechtsberatung, bitte bei Unsicherheit anwaltlich prüfen lassen):

| Pflicht | Grundlage | Status auf der Seite | Was fehlt |
|---|---|---|---|
| Impressum | § 5 DDG (ehemals TMG) | Nicht vorhanden | Name, Anschrift, E-Mail; bei geschäftsmäßigem Betrieb Pflicht |
| Datenschutzerklärung | Art. 13 DSGVO | Nicht vorhanden | Welche Daten, wohin (Google, Rork/Provider, Netlify), Speicherdauer, Rechte |
| Hinweis auf Drittland-Übermittlung | Art. 44 ff. DSGVO | Nicht vorhanden | Chat-Inhalte gehen an US-Anbieter |
| Cookie/Storage-Hinweis | § 25 TDDDG | Unklar | Nur nötig, wenn nicht rein technisch notwendige Speicherung |
| Nutzungsbedingungen | Freiwillig, empfohlen | Nicht vorhanden | Haftung für KI-generierten Code, Fair-Use des Free Pools |

Der Footer braucht drei Links: **Impressum · Datenschutz · Nutzungsbedingungen**. Das ist ein Nachmittag Arbeit und schützt dich vor Abmahnungen, sobald jemand die Seite findet.

---

## 7. Performance: Erwartung und Messplan

Ohne Messwerte keine Behauptungen. Erwartbare Schwachstellen eines Expo-Web-Exports mit Chat, Editor und Graph:

1. Ein einziges großes JS-Bundle (häufig 1,5 bis 4 MB unkomprimiert), weil Metro standardmäßig kein Route-Splitting macht.
2. Icon-Fonts als `.ttf` (je 100 bis 400 KB), auch wenn nur 10 Icons genutzt werden.
3. Graph-Bibliothek (d3, react-force-graph oder ähnlich) im Initial-Bundle, obwohl der Graph nur über Tools geöffnet wird.
4. Kein `font-display: swap`, daher unsichtbarer Text, bis Fonts da sind.

**Messplan (kostenlos, keine KI-Anfragen):**

| Schritt | Werkzeug | Ziel |
|---|---|---|
| Lighthouse Mobile auf `/`, `/chat`, `/settings` | Chrome DevTools | Performance ≥ 80, A11y ≥ 90 |
| Bundle-Analyse | `npx expo export -p web` + `source-map-explorer` | Größte 10 Module kennen |
| Netzwerk-Tab, Filter „Font“ | Chrome DevTools | Keine 404, nur genutzte Familien |
| Coverage-Tab | Chrome DevTools | Ungenutzter JS-Anteil < 50 % |

---

## 8. Wettbewerbsabgleich: wo EZdev gewinnen kann

Basis: die Wettbewerber aus deinem Brand Brain.

| Kriterium | Replit | Cursor | Windsurf | Copilot | EZdev heute | EZdev-Chance |
|---|---|---|---|---|---|---|
| Läuft ohne Installation im Browser | Ja | Nein | Nein | Teilweise | Ja | Halten und betonen |
| Kostenloser Einstieg ohne Key | Begrenzt | Begrenzt | Begrenzt | Begrenzt | Ja (per Pool) | Nur glaubwürdig mit klaren Limits |
| Code-Wissensgraph als eigenes Tool | Nein | Nein | Nein | Nein | Ja (Synapse Graph) | Dein stärkstes Alleinstellungsmerkmal, aktuell auf Home nur ein Nebenlink |
| Restore Points vor Agent-Änderungen | Checkpoints | Ja | Ja | Nein | Angekündigt | Sichtbar machen, nicht nur im Settings-Text |
| Bring-your-own-Key, 17 Anbieter | Nein | Teilweise | Teilweise | Nein | Ja | Vorteil, aber nur für Fortgeschrittene |
| Onboarding mit Beispielprojekt | Ja | Ja | Ja | Ja | Nein | Größte Lücke: „Create First Project“ führt ins Leere |
| Deutsch | Nein | Nein | Nein | Nein | Nein | Leicht zu holender Vorteil für DACH |

**Produkt-Empfehlung:** Mache den Synapse Graph zum Hero der Startseite. Niemand im Wettbewerb hat ihn. Heute ist er ein sekundärer Link mit Klammerzusatz „(Tools)“.

---

## 9. Umsetzungsbriefing: Pakete mit Dateibezug

Dateinamen sind Annahmen für ein Expo-Router-Projekt. Deine KI soll sie in Phase 0 verifizieren.

### Paket A: Web-Härtung (1 Tag)

| Aufgabe | Vermutliche Datei | Akzeptanz |
|---|---|---|
| Titel + Meta pro Route | `app/_layout.tsx`, `app/(tabs)/*.tsx`, `app.json → web` | Jede Route hat eigenen `<title>`, OG-Tags vorhanden |
| 404-Route | `app/+not-found.tsx` | Unbekannte URL zeigt Seite mit Link zu Projekten |
| SPA-Fallback | `public/_redirects` oder `netlify.toml` | Direktaufruf `/settings` nach Reload funktioniert |
| Manifest + Icons | `public/manifest.json`, `app.json → web` | Installierbar, Theme-Color `#10B981` |
| robots.txt | `public/robots.txt` | `/settings`, `/chat` disallowed |
| Security-Header | `public/_headers` | CSP, HSTS, nosniff, Referrer-Policy, Permissions-Policy gesetzt |
| `lang`-Attribut | `app/+html.tsx` | Folgt der aktiven Sprache |

### Paket B: Icons (halber Tag)

| Aufgabe | Vermutliche Datei | Akzeptanz |
|---|---|---|
| Icon-Familie in Tools finden | `app/(tabs)/tools.tsx` oder `components/Tools*.tsx` | Keine Private-Use-Zeichen |
| Fonts vorladen oder SVG | `app/_layout.tsx` (`useFonts`) oder `lucide-react-native` | Keine Font-404 im Netzwerk-Tab |
| `aria-hidden` / `accessibilityLabel` | alle Icon-Buttons | Jeder Button hat Namen |

### Paket C: Namen und Status (1 Tag)

| Aufgabe | Vermutliche Datei | Akzeptanz |
|---|---|---|
| Display-Name-Mapping für Provider | `constants/providers.ts` | `rork-default` nirgends sichtbar |
| Produktname EZdev überall | `constants/branding.ts` (neu), Footer, Header, Chat-Header | Ein Name, eine Version |
| Status-Maschine für Free AI | `stores/aiProviderStore.ts` oder `context/AIProvider.tsx` | 8 Zustände, je Text + CTA |
| Diagnose-Werte in „Advanced“ | `app/(tabs)/settings.tsx` | Pool-Keys nur eingeklappt |

### Paket D: Agent-Sicherheit (2 Tage)

| Aufgabe | Vermutliche Datei | Akzeptanz |
|---|---|---|
| YOLO → Autonomous Edit Mode | `app/(tabs)/settings.tsx`, `stores/settingsStore.ts` | Default aus, Bestätigungsdialog |
| Restore Point vor jedem Lauf | `services/agent/*.ts`, `services/git/*.ts` | Lauf ohne Restore Point unmöglich |
| Pfad-Normalisierung, ZIP-Slip-Schutz | `services/fs/*.ts`, `services/zip/*.ts` | Tests mit `../` und absoluten Pfaden scheitern sauber |
| Custom-URL-Validierung | `services/providers/customProvider.ts` | localhost, 10.x, 192.168.x, 169.254.x, `file://` abgelehnt |
| Secret-Filter vor Modellaufruf | `services/agent/context.ts` | `.env`, `*.pem`, Keys werden maskiert |

### Paket E: Settings-Umbau (3 Tage)

Sieben Bereiche wie in v1 (General, AI, API Providers, Agent Behaviour, Editor, Advanced, About & Support), Simple Mode als Standard, Provider in „Kostenlos starten“ und „Eigener Anbieter“ geteilt, Reasoning-Optionen nur bei Unterstützung aktiv.

### Paket F: Onboarding und Startseite (2 Tage)

- Hero: Synapse Graph mit einem Beispielprojekt, das ohne KI-Anfrage lokal geladen wird.
- „Create First Project“ öffnet einen Dialog mit drei Vorlagen (Leer, React-Starter, ZIP hochladen).
- Chat-Vorschläge aus Befund 22.
- Gast-Banner mit zwei Buttons (Befund 20).

### Paket G: Recht und Sprache (1 Tag + Übersetzung)

- Footer-Links Impressum, Datenschutz, Nutzungsbedingungen.
- i18n mit `de` und `en`, Browser-Erkennung, Umschalter in General.

**Reihenfolge:** A → B → C → D → G → E → F. A bis C sind in zwei bis drei Tagen machbar und beseitigen alles, was ein Besucher sofort als „kaputt“ wahrnimmt.

---

## 10. Testplan ohne Kosten

| Test | Art | Mock nötig |
|---|---|---|
| Alle Routen direkt aufrufen, Reload, Zurück-Button | Playwright | Nein |
| Unbekannte URL → 404-Seite | Playwright | Nein |
| `/tools` enthält keine Zeichen im Bereich U+E000–U+F8FF | Playwright, Regex auf `innerText` | Nein |
| Kein Netzwerk-Request mit Status ≥ 400 beim Laden | Playwright `page.on('response')` | Nein |
| Viewports 320 bis 1440, `document.scrollingElement.scrollWidth <= innerWidth` | Playwright | Nein |
| Tab-Reihenfolge erreicht alle Buttons | Playwright + axe-core | Nein |
| Free-AI-Status × 8 Zustände | Unit-Test des Stores | Provider gemockt |
| Autonomous Edit Mode: Default aus, Dialog erscheint | Unit + Playwright | Agent gemockt |
| Restore Point wird vor Lauf angelegt | Unit-Test | Git gemockt |
| ZIP mit `../evil.txt` wird abgelehnt | Unit-Test | Nein |
| Custom URL `http://169.254.169.254` wird abgelehnt | Unit-Test | Nein |
| API-Key nach Speichern nur `••••1234` | Unit + Playwright | Nein |

---

## 11. Prompts für deine Coding-KI

Sieben getrennte Prompts. Einzeln ausführen, jeweils Ergebnis prüfen, dann weiter. Jeder Prompt beginnt mit denselben Schutzregeln.

### Prompt 0: Schutzregeln (immer voranstellen)

```prompt
Schutzregeln für diese Sitzung:
- Arbeite in einem neuen Branch "audit-v2/<paketname>". Niemals direkt auf main.
- Erstelle vor der ersten Änderung einen Commit "restore point before <paket>".
- Sende keine Anfragen an KI-Provider, Login-Dienste oder Sponsor-/Zahlungsseiten. Mocke alles Externe.
- Verwende keine echten API-Schlüssel. Lösche keine Nutzerdaten.
- Zeige mir zuerst Analyse und Plan. Warte auf mein "ok", bevor du Dateien änderst.
- Wenn du etwas nicht prüfen konntest, schreibe wörtlich "NICHT VERIFIZIERT". Erfinde keine Messwerte.
- Antworte auf Deutsch, Code-Kommentare auf Englisch.
```

### Prompt 1: Diagnose (das, was ich von außen nicht sehen konnte)

```prompt
[Prompt 0 hier einfügen]

Aufgabe: Vollständige Diagnose meines EZdev-Projekts, noch keine Änderungen.

1. Projektstruktur: Framework, Version von expo / expo-router / react-native-web, Build-Befehl, Netlify-Konfiguration (netlify.toml, public/_redirects, public/_headers). Liste alle Routen unter app/.
2. Icons: Finde jede Verwendung von @expo/vector-icons oder anderer Icon-Fonts. Gib pro Datei die Icon-Familie an. Prüfe, ob die Fonts im Root-Layout per useFonts geladen werden. Erkläre, warum auf der Route /tools Private-Use-Unicode-Zeichen (U+F000 bis U+F8FF) sichtbar sind.
3. Provider: Finde "rork-default" und alles, was damit zusammenhängt. Gib den exakten Endpunkt an, an den Chat-Anfragen gehen, welche Header gesendet werden und ob ein Key im Client-Bundle landet. Sag mir klar: Wer betreibt diesen Endpunkt und was passiert, wenn er ausfällt?
4. Free-AI-Status: Finde die Stellen, die "1 active", "0 masked pool keys", "Completely free" und "Ready to use — no key needed" erzeugen. Erkläre, welche Datenquelle jeden Text speist und warum sie sich widersprechen können.
5. YOLO Mode: Finde die Implementierung. Default-Wert? Welche Dateioperationen laufen ohne Bestätigung? Gibt es einen Restore Point davor?
6. Dateisystem und ZIP: Finde ZIP-Import und Dateischreibfunktionen. Werden Pfade normalisiert? Wird "../" abgefangen? Gibt es Größenlimits?
7. Custom Provider URL: Wird die URL validiert? Werden private IP-Bereiche und file:// blockiert?
8. API-Keys: Wo werden sie gespeichert (AsyncStorage, localStorage, SecureStore, Server)? Werden sie nach dem Speichern wieder im Klartext angezeigt? Tauchen sie in console.log auf?
9. Web-Meta: Gibt es <title>, Meta-Description, OG-Tags, manifest.json, robots.txt, +not-found.tsx, lang-Attribut?
10. Bundle: Führe "npx expo export -p web" aus und gib die Größe der 10 größten Module an (source-map-explorer oder vergleichbar). Keine externen Uploads.
11. Konsole: Starte den Web-Build lokal, öffne /, /chat, /tools, /settings headless (Playwright) und liste alle Konsolenfehler, Warnungen und Requests mit Status >= 400.

Ausgabe als Tabelle: Bereich | Befund | Datei:Zeile | Risiko (hoch/mittel/niedrig) | Verifiziert ja/nein.
```

### Prompt 2: Paket A + B, Web-Härtung und Icons

```prompt
[Prompt 0 hier einfügen]

Setze Paket A (Web-Härtung) und Paket B (Icons) um. Nutze die Befunde aus der Diagnose.

Paket A:
- Jede Route bekommt einen eigenen Titel nach dem Muster "Projekte · EZdev", "AI Chat · EZdev", "Tools · EZdev", "Einstellungen · EZdev". Plus Meta-Description, og:title, og:description, og:image (Platzhalter-Datei public/og.png 1200x630 mit Logo auf #0B0F14 und Akzent #10B981 anlegen), theme-color #10B981.
- app/+not-found.tsx mit Überschrift "Seite nicht gefunden", kurzem Text und Button "Zu den Projekten".
- public/_redirects mit "/*  /index.html  200", falls nicht vorhanden.
- public/manifest.json: name "EZdev", short_name "EZdev", start_url "/", display "standalone", theme_color "#10B981", background_color dunkel passend zum aktuellen Theme, Icons 192 und 512 aus dem vorhandenen Favicon/Logo generieren.
- public/robots.txt: User-agent *, Disallow /settings, Disallow /chat, Allow /.
- public/_headers: Content-Security-Policy (default-src 'self'; connect-src 'self' plus die in der Diagnose gefundenen Provider-Endpunkte; img-src 'self' data: https:; font-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'), Strict-Transport-Security max-age=31536000; includeSubDomains, X-Content-Type-Options nosniff, Referrer-Policy strict-origin-when-cross-origin, Permissions-Policy camera=(), microphone=(), geolocation=().
- lang-Attribut in app/+html.tsx auf "de" setzen, sobald i18n existiert; bis dahin "en".

Paket B:
- Beseitige die Ursache der Private-Use-Zeichen auf /tools. Bevorzugt: Umstellung auf die Icon-Familie, die der Rest der App nutzt, oder auf lucide-react-native, falls bereits installiert. Keine neue Abhängigkeit ohne Begründung.
- Alle Icons: dekorative Icons accessibilityElementsHidden / aria-hidden, Icon-only-Buttons mit accessibilityLabel.
- Fonts im Root-Layout per useFonts laden, Splash bis fontsLoaded halten.

Tests (Playwright, ohne externe Requests):
- Jede Route direkt aufrufen, Reload, Titel prüfen.
- /tools: innerText darf keine Zeichen aus U+E000–U+F8FF enthalten.
- Kein Response mit Status >= 400 beim Laden der vier Routen.
- Unbekannte URL zeigt die 404-Seite.

Ausgabe: geänderte Dateien, Diff-Zusammenfassung pro Datei, Testergebnis, Bundle-Größe vorher/nachher, offene Punkte als NICHT VERIFIZIERT.
```

### Prompt 3: Paket C, Namen und Free-AI-Status

```prompt
[Prompt 0 hier einfügen]

Setze Paket C um.

1. Lege constants/branding.ts an mit PRODUCT_NAME = "EZdev", AGENT_NAME = "Dev0 Agent", FREE_PROVIDER_LABEL = "EZdev Free AI", VERSION aus package.json. Ersetze alle sichtbaren Vorkommen von "Dev0 Studio AI", "Studio AI (Dev0 Free)", "AI for Free", "Dev0 v1.9" durch diese Konstanten. "Dev0" bleibt nur als Agentenname und wird im Chat-Header einmal erklärt: "Dev0 ist der Agent in EZdev."
2. Provider-Display-Mapping: Interne IDs wie "rork-default" dürfen nie im UI erscheinen. Lege eine Funktion getProviderDisplayName(id) an. Ändere die interne ID selbst nicht, damit gespeicherte Einstellungen gültig bleiben.
3. Status-Maschine für Free AI mit genau diesen Zuständen: loading, guest_available, guest_login_required, authenticated_available, quota_exhausted, provider_unavailable, custom_provider_ready, error. Pro Zustand: ein Satz Status, ein Satz Erklärung, ein CTA. Beispiele:
   - guest_available: "EZdev Free AI ist bereit." / "Du nutzt den Gastmodus. Projekte bleiben nur in diesem Browser." / CTA "Anmelden, um Projekte zu speichern".
   - quota_exhausted: "Das kostenlose Kontingent ist aufgebraucht." / "Versuche es später oder hinterlege einen eigenen Schlüssel." / CTA "Eigenen Anbieter hinzufügen".
   Der Satz "Completely free" wird entfernt. Stattdessen: "Kostenlos im Rahmen des Kontingents".
4. Die Werte "masked pool keys" und "tokens tracked" wandern in einen eingeklappten Bereich "Advanced Diagnostics".
5. Chat-Banner im Gastmodus bekommt zwei Buttons: "Mit Google anmelden" und "Als Gast weiter". Der Text "Sign in with Google in AI for Free" wird entfernt.
6. "Workflow & Cron" im Gastmodus ausblenden oder deaktivieren mit Tooltip "Nur mit Anmeldung".

Tests: Unit-Tests für alle 8 Zustände (Provider gemockt). Playwright: Seite enthält nirgends den String "rork-default".

Ausgabe wie in Prompt 2.
```

### Prompt 4: Paket D, Agent-Sicherheit

```prompt
[Prompt 0 hier einfügen]

Setze Paket D um. Jede Änderung mit Bedrohung, Datei, Lösung, Testfall dokumentieren.

1. "YOLO Mode" wird zu "Autonomous Edit Mode" (deutsch: "Automatische Änderungen"). Default: aus. Beim ersten Aktivieren Dialog: "Der Agent ändert Dateien ohne Rückfrage. Änderungen bleiben auf das aktuelle Sandbox-Projekt beschränkt. Vor jedem Lauf wird ein Wiederherstellungspunkt angelegt." mit Buttons "Aktivieren" und "Abbrechen".
2. Vor jedem autonomen Lauf wird zwingend ein Restore Point erzeugt. Wenn das fehlschlägt, startet der Lauf nicht.
3. Löschen von mehr als 5 Dateien oder Überschreiben von mehr als 20 Dateien in einem Lauf erfordert separate Bestätigung, auch im autonomen Modus.
4. Dateisystem: Alle Schreibpfade werden normalisiert und gegen das Projekt-Root geprüft. "../", absolute Pfade und Symlinks aus ZIPs werden abgelehnt. Limits: 50 MB pro ZIP, 2.000 Dateien, 200 MB entpackt (Werte als Konstanten, anpassbar).
5. Custom Provider URL: Nur https (http nur für localhost im Dev-Build). Abgelehnt: localhost, 127.0.0.0/8, 10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16, 169.254.0.0/16, ::1, fc00::/7, file://, data://. Fehlermeldung nennt den Grund.
6. API-Keys: Nach dem Speichern nur die letzten 4 Zeichen anzeigen. Keine Ausgabe in console.log, Analytics oder Fehlerberichten. Button "Schlüssel entfernen" sichtbar.
7. Secret-Filter: Bevor Projektkontext an ein Modell geht, werden Inhalte aus .env, *.pem, *.key, id_rsa und Strings, die wie API-Keys aussehen (sk-, AIza, ghp_, xoxb-), maskiert.
8. Prompt-Injection: Dateiinhalte werden dem Modell als Daten mit klarer Markierung übergeben, nie als Systemanweisung. Sätze wie "ignore previous instructions" in Dateien lösen eine Warnung im Chat aus.
9. Import von cURL / JS / Python / JSON für Provider-Formate: kein eval, kein new Function. Nur regelbasiertes Parsen.

Tests: Unit-Tests für Punkte 4, 5, 6, 7, 9 mit Negativfällen. Playwright für Punkt 1 (Default aus, Dialog erscheint). Agent und Git gemockt.

Ausgabe wie in Prompt 2, plus Tabelle Bedrohung | Datei | Lösung | Test.
```

### Prompt 5: Paket G, Recht und Sprache

```prompt
[Prompt 0 hier einfügen]

Setze Paket G um.

1. Footer auf allen Routen mit drei Links: Impressum, Datenschutz, Nutzungsbedingungen. Routen app/impressum.tsx, app/datenschutz.tsx, app/nutzungsbedingungen.tsx. Inhalt als Platzhalter-Struktur mit klar markierten Feldern [NAME], [ANSCHRIFT], [E-MAIL], die ich selbst ausfülle. Datenschutz-Seite enthält Abschnitte: Verantwortlicher, Hosting (Netlify), Login (Google), KI-Anbieter (Liste aus constants/providers.ts dynamisch), Speicherung im Browser, Speicherdauer, Betroffenenrechte, Drittlandübermittlung. Keine Rechtstexte erfinden, nur Struktur und Platzhalter.
2. i18n mit i18n-js oder der im Projekt vorhandenen Lösung. Sprachen de und en. Browser-Sprache als Default, Umschalter in Settings > General. Alle sichtbaren Strings in locales/de.json und locales/en.json. Produktnamen (EZdev, Synapse Graph, Dev0 Agent) bleiben unübersetzt.
3. lang-Attribut folgt der aktiven Sprache.
4. Übersetzungstabelle verbindlich: Projects=Projekte, Create First Project=Erstes Projekt erstellen, Tools=Werkzeuge, Settings=Einstellungen, Agent Mode=Agentenmodus, Reasoning=Denkmodus, Word Wrap=Zeilenumbruch, Restore Point=Wiederherstellungspunkt, Autonomous Edit Mode=Automatische Änderungen.

Tests: Snapshot pro Sprache für die vier Hauptrouten. Playwright: Umschalten ändert Titel und lang-Attribut.

Ausgabe wie in Prompt 2.
```

### Prompt 6: Paket E + F, Settings-Umbau und Onboarding

```prompt
[Prompt 0 hier einfügen]

Setze Paket E (Settings) und Paket F (Onboarding) um.

Paket E:
- Settings in sieben Bereiche mit linker Navigation (Desktop) bzw. Akkordeon (Mobile): General, AI, API Providers, Agent Behaviour, Editor, Advanced, About & Support.
- Simple Mode als Default. Advanced zeigt: Auto-Probe, Custom Format, Live Diagnostics, interne Provider-IDs, Reasoning Effort.
- API Providers in zwei Reiter: "Kostenlos starten" (Groq, Gemini, OpenRouter, Cerebras, Hugging Face, SiliconFlow, Mistral) und "Eigener Anbieter" (Rest, eingeklappt). Einheitliches FREE-Badge.
- Reasoning-Optionen nur aktiv, wenn das aktive Modell sie unterstützt; sonst ausgegraut mit Hinweis.
- Supportbanner wandert nach About & Support, bekommt einen X-Button, erscheint nach Ausblenden nicht wieder (persistiert).
- Persona-Reihenfolge: Standard, Web Developer, Fullstack, Python Expert, Android Expert.

Paket F:
- Startseite: Hero mit Synapse Graph eines lokal gebündelten Beispielprojekts (keine KI-Anfrage). Überschrift "Code verstehen und bauen, mit KI im Sandbox-Projekt". Primärer CTA "Projekt erstellen", sekundär "Synapse Graph ansehen", Link "2-Minuten-Tutorial".
- "Projekt erstellen" öffnet Dialog mit drei Vorlagen: Leer, React-Starter, ZIP hochladen.
- Chat-Vorschläge ersetzen durch: "Starte ein React-Projekt mit Login-Screen", "Erkläre mir diesen Code als Synapse Graph", "Finde Bugs in meiner hochgeladenen ZIP", "Erstelle einen Plan, bevor du etwas änderst".
- Tools: Vor "Deploy First Agent" Dialog mit Aufgabe, Modell, Berechtigungen, erwartete Aktionen. Button heißt "Ersten Agenten einrichten".

Tests: Playwright für Viewports 320, 375, 390, 430, 768, 1024, 1366, 1440 ohne horizontales Scrollen; axe-core ohne kritische Verstöße; Touch-Ziele mindestens 44x44.

Ausgabe wie in Prompt 2, plus Screenshots pro Viewport.
```

### Prompt 7: Abschlussprüfung

```prompt
[Prompt 0 hier einfügen]

Führe die Abschlussprüfung über alle Pakete aus, ohne externe Requests:
1. Alle Playwright- und Unit-Tests ausführen, Ergebnis als bestanden/fehlgeschlagen zählen.
2. Lighthouse Mobile headless auf /, /chat, /tools, /settings: Performance, Accessibility, Best Practices, SEO. Werte angeben, keine Schätzungen.
3. Bundle-Größe gegenüber dem Stand vor Paket A.
4. grep über das Produktions-Bundle nach "rork-default", "sk-", "AIza", "ghp_": Treffer melden.
5. Liste aller Konsolenmeldungen beim Laden der vier Routen.
6. Tabelle: Befund-Nr. aus Audit v2 (1 bis 25) | Status (behoben / teilweise / offen) | Nachweis.
7. Rückgängig-Anleitung pro Branch.
Alles, was nicht gemessen wurde: NICHT VERIFIZIERT.
```

---

## 12. Abnahmeliste für dich

Nach jedem Paket selbst durchklicken, dauert je fünf Minuten:

- [ ] Browser-Tab zeigt „Projekte · EZdev“ statt der URL.
- [ ] Link in WhatsApp teilen: Vorschau mit Titel und Bild.
- [ ] `/irgendwas` zeigt die eigene 404-Seite.
- [ ] `/tools` hat echte Icons, keine Kästchen oder Fragezeichen.
- [ ] F12 → Console: keine roten Einträge auf allen vier Routen.
- [ ] F12 → Network → Filter „Font“: keine 404.
- [ ] Nirgends steht „rork-default“, „Studio AI“ oder „Completely free“.
- [ ] Free-AI-Status hat genau eine Aussage und einen passenden Button.
- [ ] „Automatische Änderungen“ ist beim ersten Öffnen aus und fragt beim Einschalten nach.
- [ ] API-Key nach Speichern nur als `••••1234` sichtbar.
- [ ] Footer: Impressum, Datenschutz, Nutzungsbedingungen klickbar.
- [ ] Sprachumschalter Deutsch/Englisch funktioniert, Tab-Titel wechselt mit.
- [ ] Handy im Hochformat: kein seitliches Scrollen auf Settings.
- [ ] Nur Tastatur: mit Tab durch alle Buttons, Fokusring sichtbar.
- [ ] Lighthouse Mobile: Accessibility ≥ 90.

---

## 13. Nächste Schritte

1. Schick mir den Repo-Link oder ein ZIP plus Konsolen-Screenshot von `/tools`. Dann liefere ich Audit v3 mit Zeilenangaben statt Annahmen.
2. Prompt 1 (Diagnose) heute Abend laufen lassen, Ergebnis lesen, nichts ändern lassen.
3. Morgen Prompt 2 (Web-Härtung + Icons) in Branch `audit-v2/web`. Preview-Deploy ansehen.
4. Danach Prompt 3 und 4 an zwei getrennten Tagen, jeweils mit Abnahmeliste.
5. Prompt 5 (Recht) vor der ersten öffentlichen Ankündigung, egal wie klein.
6. Prompt 6 und 7 erst, wenn 1 bis 5 grün sind.
7. Eigene Domain (`ezdev.app` oder ähnlich) prüfen, bevor du den Link verteilst; Netlify-Subdomains wirken für ein Produkt unfertig und erschweren später den Umzug von Google-OAuth-Redirects.