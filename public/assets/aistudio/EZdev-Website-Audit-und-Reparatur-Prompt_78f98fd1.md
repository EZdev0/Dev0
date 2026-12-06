# EZdev Website-Audit und Reparatur-Prompt

## Kurzfassung

Geprüft wurden die vier öffentlich erreichbaren Bereiche **Projects**, **AI Chat**, **Tools** und **Settings**. Es wurden keine Formulare abgeschickt, keine Projekte erstellt, keine Anmeldung durchgeführt, keine API-Schlüssel hinterlegt und keine kostenpflichtigen Aktionen ausgelöst.

Die auffälligsten Probleme sind:

1. **Kaputte Symbolzeichen in Tools**, zum Beispiel ``, `` und ``.
2. **Inkonsistente Produktnamen**: EZdev, Dev0, Dev0 Studio AI und `rork-default`.
3. **Widersprüchliche Aussagen zum kostenlosen KI-Zugang**.
4. **Zu viele technische Optionen ohne ausreichende Erklärung oder Sicherheitswarnung**.
5. **Unklare Navigation und Informationsarchitektur**.
6. **Englische Oberfläche trotz möglicher deutscher Zielgruppe**, ohne sichtbaren Sprachumschalter.
7. **Mehrere Sicherheits- und Performancepunkte können ohne Header-, Geräte- und eingeloggte Tests noch nicht abschließend bewertet werden.**

## Testumfang und Grenzen

### Sicher geprüft

- Öffentliche Seiten und erreichbare Routen
- Sichtbare Texte, Schaltflächen und Navigationsbezeichnungen
- Informationsarchitektur
- Konsistenz der Produktkommunikation
- Grundlegende UX
- Erkennbare Barrierefreiheitsprobleme
- Potenzielle Risiken bei Provider-, API-Key- und Agent-Einstellungen
- Öffentliche HTTPS-Erreichbarkeit
- Öffentlich sichtbare Zustände im Gastmodus

### Bewusst nicht durchgeführt

- Keine Google-Anmeldung
- Keine Projekte erstellt
- Keine Nachrichten an KI-Provider gesendet
- Keine API-Schlüssel eingegeben
- Keine Anbieter-Verbindungen getestet
- Keine Sub-Agents gestartet
- Keine Dateien hochgeladen oder verändert
- Keine Sponsor-, Zahlungs- oder externen Kostenaktionen ausgelöst
- Keine destruktiven Sicherheits- oder Belastungstests

### Technische Grenze dieses Audits

Der öffentliche Crawl hat vier Seiten gefunden. Eine Sitemap-Abfrage lieferte kein verwertbares Ergebnis. Exakte Messwerte für Core Web Vitals, Netzwerkrequests, Response-Header, Tastaturbedienung und reale Darstellungsfehler auf verschiedenen Geräten müssen zusätzlich in einem Browser mit DevTools oder über automatisierte Playwright-Tests gemessen werden.

## Gefundene Seiten

| Bereich | URL | Beobachteter Inhalt | Status |
|---|---|---|---|
| Projects | `https://ezdev-dev0.netlify.app/` | Leerer Projektzustand, Projekt-CTA, Synapse Graph, Tutorial | Erreichbar |
| AI Chat | `https://ezdev-dev0.netlify.app/chat` | Gastmodus, Chat-Modi, Agent-Modus, Vorschläge, Sub-Agents | Erreichbar |
| Tools | `https://ezdev-dev0.netlify.app/tools` | Tools Registry, Plans, AI Chat, Projects, Agentenstatus | Erreichbar |
| Settings | `https://ezdev-dev0.netlify.app/settings` | Provider, Modelle, API-Schlüssel, Personas, Editor und Verhalten | Erreichbar |

Die Startseite kommuniziert einen leeren Projektzustand und bietet „Create First Project“, „Open Synapse Graph (Tools)“ sowie „English Tutorial“ an [1]. Der Chat zeigt Gastmodus, normalen Chat und Agent Mode [2]. Tools zeigt Agenten- und Koordinationsbereiche [3]. Settings enthält Provider-, Modell-, API-Key- und Verhaltensoptionen [4].

# Priorisierte Fehlerliste

## P0: Vor Veröffentlichung kritisch

### 1. Kaputte Icons oder falsch geladene Icon-Schrift

**Status:** Bestätigt  
**Fundstelle:** Tools  
**Beobachtung:** Vor Menüpunkten erscheinen Zeichen wie ``, ``, ``, `` und `` [3].

**Wahrscheinliche Ursache:**

- Icon-Font wird nicht geladen.
- Falsche Font-Family auf den Icon-Elementen.
- Font-Dateien fehlen im Deployment.
- Unicode-Glyphen werden als normaler Text gerendert.
- CSS-Purge hat benötigte Icon-Klassen entfernt.

**Auswirkung:**

- Die Oberfläche wirkt sichtbar defekt.
- Menüpunkte sind schlechter verständlich.
- Screenreader könnten bedeutungslose Zeichen vorlesen.
- Nutzer verlieren Vertrauen in den Produktzustand.

**Empfohlene Reparatur:**

- Icon-Font möglichst durch SVG-Icons ersetzen.
- Bei React beispielsweise Lucide verwenden.
- Dekorative Icons mit `aria-hidden="true"` versehen.
- Buttons und Links müssen verständliche Textlabels oder `aria-label` besitzen.
- Im Produktions-Build prüfen, ob alle Icon-Ressourcen geladen werden.
- Fallback vermeiden, bei dem private Unicode-Zeichen als Text erscheinen.

**Akzeptanzkriterien:**

- Keine privaten Unicode-Zeichen mehr sichtbar.
- Keine 404-Antworten für Fonts oder SVG-Dateien.
- Jeder Icon-only Button hat einen zugänglichen Namen.
- Icons funktionieren nach direktem Seitenaufruf und Hard Reload.

---

### 2. Produktidentität ist inkonsistent

**Status:** Bestätigt  
**Fundstellen:** Chat und Settings  
**Beobachtung:** Die Oberfläche verwendet gleichzeitig:

- EZdev
- Dev0
- „Dev0 • AI Orchestrator“
- „Studio AI (Dev0 Free)“
- „Dev0 Studio AI (Free)“
- internes Label `rork-default`
- „Dev0 v1.9“

Diese Bezeichnungen erscheinen in den öffentlich sichtbaren Bereichen [2][4].

**Auswirkung:**

- Nutzer wissen nicht, wie das Produkt tatsächlich heißt.
- `rork-default` wirkt wie ein internes Entwicklungslabel.
- Vertrauen und Wiedererkennung sinken.
- Supportanfragen werden unpräzise.
- Screenshots und Empfehlungen enthalten unterschiedliche Markennamen.

**Empfohlene Entscheidung:**

Der sichtbare Produktname sollte überall **EZdev** sein. „Dev0“ darf nur erhalten bleiben, wenn es ein bewusst benannter technischer Agent innerhalb von EZdev ist. In diesem Fall muss die Beziehung erklärt werden, beispielsweise:

- Produkt: EZdev
- Agent: Dev0 Agent
- Kostenloser Provider: EZdev Free AI

`rork-default` sollte ausschließlich intern verwendet werden.

**Akzeptanzkriterien:**

- Header, Seitentitel, Footer, Einstellungen und Hinweise verwenden konsistente Namen.
- Interne Modell- oder Provider-IDs werden nicht ungefiltert angezeigt.
- Die Beziehung zwischen EZdev und einem eventuell separat benannten Agenten ist klar.

---

### 3. Widersprüchlicher Status des kostenlosen KI-Zugangs

**Status:** Bestätigt  
**Fundstelle:** Settings und Chat  
**Beobachtung:** In Settings stehen gleichzeitig:

- „AI PROVIDER 1 active“
- „AI for Free • Shared Key Pool“
- „0 masked pool keys“
- „Completely free“
- „Ready to use — no key needed“

Im Chat wird dagegen aufgefordert, sich mit Google anzumelden, um Projekte zu speichern und Shared-Pool-Keys zu verwenden [2][4].

**Problem:**

„0 masked pool keys“ kann so verstanden werden, dass kein Schlüssel verfügbar ist. Gleichzeitig behauptet die Oberfläche, alles sei einsatzbereit. Ohne weitere Erklärung ist unklar:

- Ist kostenloses Chatten im Gastmodus möglich?
- Ist eine Anmeldung erforderlich?
- Gibt es ein Nutzungs- oder Tokenlimit?
- Was passiert, wenn der Shared Pool leer oder gedrosselt ist?
- Werden Anfragen an einen externen Provider übertragen?
- Was bedeutet „1 active“, wenn null Pool-Keys angezeigt werden?

**Empfohlene Reparatur:**

Einen eindeutigen Statusblock anzeigen:

- **Verfügbar:** „EZdev Free AI ist einsatzbereit.“
- **Anmeldung nötig:** „Melde dich an, um Free AI und gespeicherte Projekte zu verwenden.“
- **Limit erreicht:** „Das kostenlose Kontingent ist momentan aufgebraucht.“
- **Nicht konfiguriert:** „Füge einen Provider hinzu, um AI Chat zu verwenden.“

Technische Pool-Statistiken sollten nur in einem aufklappbaren Diagnosebereich stehen.

**Akzeptanzkriterien:**

- Es gibt genau einen verständlichen primären Status.
- Gast-, Login- und Limit-Zustände widersprechen sich nicht.
- Der CTA passt zum Zustand.
- Technische Diagnosedaten werden getrennt von der Nutzermeldung dargestellt.

---

### 4. Risiko durch „YOLO Mode“ ohne sichtbare Schutzkommunikation

**Status:** Bestätigte UX-Beobachtung, Sicherheitsverhalten nicht ausgeführt  
**Fundstelle:** Settings  
**Beobachtung:** „YOLO Mode“ wird beschrieben als „AI creates/edits files without asking.“ [4]

**Risiko:**

Diese Option verändert Dateien ohne einzelne Rückfrage. Der Name ist spielerisch, obwohl die Funktion potenziell destruktiv ist. Es ist nicht sichtbar, ob:

- der Modus standardmäßig deaktiviert ist,
- Änderungen nur im Sandbox-Projekt stattfinden,
- vor Ausführung ein Git-Restore-Point erzeugt wird,
- Löschaktionen oder Secrets gesondert geschützt werden,
- Nutzer Änderungen zurücksetzen können.

**Empfohlene Reparatur:**

- Umbenennen in **Autonomous Edit Mode** oder **Automatische Änderungen**.
- Standardmäßig deaktivieren.
- Beim Aktivieren einen Bestätigungsdialog zeigen.
- Klar angeben, dass Änderungen nur im aktuellen Sandbox-Projekt stattfinden.
- Vor jedem autonomen Lauf einen Restore-Point anlegen.
- Löschen, Überschreiben großer Dateimengen und Secret-Zugriff separat bestätigen lassen.

**Akzeptanzkriterien:**

- Modus ist bei Erstnutzung aus.
- Warnung nennt konkrete Folgen.
- Restore-Point wird vor Änderungen erzeugt.
- Ein sichtbarer Undo- oder Restore-Weg existiert.
- Der Modus kann keine Dateien außerhalb der Sandbox bearbeiten.

# P1: Hohe Priorität

## 5. Settings ist überladen und vermischt Anfänger- und Expertenoptionen

**Status:** Bestätigt  
**Fundstelle:** Settings  
**Beobachtung:** Auf einer Seite werden unter anderem Provider, Shared Keys, Custom Formats, Reasoning, mehr als ein Dutzend API-Anbieter, Personas, Editoroptionen und autonomes Verhalten angezeigt [4].

**Auswirkung:**

- Neue Nutzer werden mit technischen Entscheidungen konfrontiert.
- Wichtige Sicherheitseinstellungen gehen unter.
- Die Wahrscheinlichkeit einer Fehlkonfiguration steigt.
- Die Seite wirkt wie ein internes Admin-Panel statt wie ein fertiges Produkt.

**Empfohlene Struktur:**

1. **General**
   - Sprache
   - Theme
   - Banner
2. **AI**
   - Aktiver Provider
   - Modell
   - Reasoning
3. **API Providers**
   - Eigene Schlüssel
   - Fallback-Reihenfolge
4. **Agent Behaviour**
   - Automatische Änderungen
   - Auto-Retry
   - Auto-Fallback
5. **Editor**
   - Schriftgröße
   - Zeilennummern
   - Word Wrap
6. **Advanced**
   - Diagnostics
   - Custom Endpoint
   - Import von cURL/JSON
   - technische Provider-IDs

Für neue Nutzer sollte ein **Simple Mode** voreingestellt sein.

---

## 6. Provider- und API-Key-Bereich benötigt klarere Sicherheitsinformationen

**Status:** Prüfhinweis mit hoher Priorität  
**Fundstelle:** Settings  
**Beobachtung:** Nutzer können zusätzliche API-Schlüssel und benutzerdefinierte URLs hinzufügen [4].

**Vor Veröffentlichung zu klären:**

- Werden Schlüssel nur lokal oder serverseitig gespeichert?
- Werden Schlüssel verschlüsselt gespeichert?
- Können Schlüssel nach dem Speichern wieder vollständig ausgelesen werden?
- Werden sie in Logs, Analytics oder Fehlerberichten ausgegeben?
- Können benutzerdefinierte Endpunkte interne Netzwerkadressen aufrufen?
- Gibt es Schutz gegen Server-Side Request Forgery?
- Wird importierter cURL-/JS-/JSON-Inhalt sicher geparst?
- Werden Secrets aus Projektdateien automatisch an Modelle gesendet?

**Empfohlene UI-Texte:**

- „API keys are encrypted at rest and never shown again.“
- Oder, falls lokal: „API keys are stored only in this browser.“
- „Remove key“ muss gut sichtbar sein.
- Nach dem Speichern nur die letzten vier Zeichen anzeigen.
- Vor dem Import erklären, welche Felder übernommen werden.
- Private IP-Bereiche und nicht erlaubte Protokolle für Custom URLs blockieren.

---

## 7. Gastmodus ist nicht ausreichend erklärt

**Status:** Bestätigt  
**Fundstelle:** AI Chat  
**Beobachtung:** Der Hinweis nennt einen „Sandbox Guest Mode“ und fordert zur Google-Anmeldung auf, um Projekte dauerhaft zu speichern und Shared-Pool-Keys zu nutzen [2].

**Offene Nutzerfragen:**

- Gehen Projekte beim Schließen des Tabs verloren?
- Werden Gastdaten im Browser gespeichert?
- Wie lange bleiben Daten erhalten?
- Kann der Gastmodus überhaupt KI-Anfragen senden?
- Welche Funktionen fehlen konkret?
- Werden hochgeladene Dateien gespeichert oder an Dritte übertragen?

**Empfohlene Kurzfassung im Produkt:**

> Du nutzt den Gastmodus. Projekte bleiben nur in diesem Browser und können verloren gehen. Melde dich an, um Projekte zu speichern und Free AI zu verwenden.

Nur verwenden, wenn dieses Verhalten technisch tatsächlich stimmt.

---

## 8. Tools-Seite zeigt Funktionen, aber kaum nächste Schritte

**Status:** Bestätigt  
**Fundstelle:** Tools  
**Beobachtung:** Die Seite nennt Plans, AI Chat, Projects, Main Agent, Sub-Agents und Agent Coordination. Der Main Agent ist „Idle“, Sub-Agents stehen auf null [3].

**Problem:**

Die Seite ist statusorientiert, erklärt aber nicht ausreichend:

- Was kann der Main Agent tun?
- Wann benötigt man einen Sub-Agent?
- Was passiert bei „Deploy First Agent“?
- Entstehen dabei KI-Anfragen oder Kosten?
- Welche Berechtigungen erhält ein Agent?
- Wie stoppt man ihn?

**Empfohlene Verbesserung:**

Bei leerem Zustand drei sichere Einstiege anbieten:

1. **Projekt auswählen**
2. **Aufgabe beschreiben**
3. **Plan vor Ausführung prüfen**

Vor „Deploy First Agent“ sollte ein Dialog Aufgabe, Modell, Berechtigungen, erwartete Aktionen und mögliches Kontingent zeigen.

---

## 9. Fehlende Lokalisierung und inkonsistente Sprache

**Status:** Bestätigt  
**Fundstellen:** alle öffentlichen Bereiche  
**Beobachtung:** Die Oberfläche ist englisch. Auf der Startseite wird ausdrücklich ein „English Tutorial“ angeboten [1]. Ein sichtbarer Sprachumschalter wurde nicht gefunden.

**Empfehlung:**

Mindestens Englisch und Deutsch anbieten. Sprache automatisch aus dem Browser ableiten, aber in Settings manuell änderbar machen.

Wichtige Begriffe konsistent übersetzen:

| Englisch | Deutsch |
|---|---|
| Projects | Projekte |
| Create First Project | Erstes Projekt erstellen |
| Tools | Werkzeuge |
| Settings | Einstellungen |
| Agent Mode | Agentenmodus |
| Reasoning | Denkmodus |
| Word Wrap | Zeilenumbruch |
| Restore Point | Wiederherstellungspunkt |

Produktnamen wie **Memory & Code Synapse Graph** können als Eigenname erhalten bleiben, sollten aber kurz erklärt werden.

# P2: Mittlere Priorität

## 10. Startseite erklärt den Nutzen nur technisch

**Status:** Bestätigt  
**Fundstelle:** Projects  
**Beobachtung:** Der leere Zustand erklärt, dass man ein Sandbox-Projekt erstellen kann, um Dateien zu durchsuchen, Code zu bearbeiten und Agent Mode zu verwenden [1].

**Problem:**

Die Beschreibung nennt Funktionen, aber nicht das Resultat für den Nutzer. „Synapse Graph“ ist ohne Kontext schwer verständlich.

**Bessere Struktur:**

- Überschrift: **Build and understand code with AI**
- Erklärung: **Create an isolated project, let the agent inspect and edit your code, and review every change before keeping it.**
- Primärer CTA: **Create Project**
- Sekundärer CTA: **Explore Synapse Graph**
- Hilfelink: **Watch 2-minute tutorial**

Keine Leistungsbehauptungen verwenden, die noch nicht nachgewiesen sind.

---

## 11. Informationsarchitektur ist nicht eindeutig

**Status:** Bestätigte UX-Beobachtung  
**Beobachtung:** Projects, AI Chat und Tools scheinen sich funktional zu überschneiden. Auf Tools werden AI Chat und Projects erneut aufgeführt [3].

**Empfohlene Hauptnavigation:**

- Projects
- AI Chat
- Synapse Graph
- Agents
- Settings

„Tools Registry“ sollte nur verwendet werden, wenn Nutzer tatsächlich Tools installieren, verwalten oder konfigurieren können. Andernfalls ist „Tools“ als Sammelbecken zu abstrakt.

---

## 12. Supportbanner lenkt in Settings vom eigentlichen Zweck ab

**Status:** Bestätigt  
**Fundstelle:** Settings  
**Beobachtung:** Vor den Einstellungen erscheint ein Supportbereich mit Sponsorprogramm, Kontaktadresse und Hinweis zum Ausblenden [4].

**Problem:**

- Der wichtigste Einstellungsbereich beginnt mit einer Spendenaufforderung.
- Das Banner konkurriert visuell mit sicherheitsrelevanten Optionen.
- Der Satz „You can hide this banner anytime in Settings“ steht bereits innerhalb von Settings, ohne dass aus dem erfassten Inhalt klar wird, wo genau.

**Empfehlung:**

- Supporthinweis kompakter machen.
- Ausblenden-Schaltfläche direkt im Banner anbieten.
- Sponsor-Link in „About & Support“ verschieben.
- Keine wiederkehrende Anzeige nach dem Ausblenden.

---

## 13. Fachbegriffe benötigen Hilfetexte

**Status:** Bestätigt  
**Beispiele:**

- Shared Key Pool
- masked pool keys
- User & Admin Quotas
- Native Reasoning
- `<think>` blocks
- Auto-Probe
- Custom Format
- Sub-Agent orchestration
- Cross-Chat recall
- Memory Graph

**Empfehlung:**

Neben jedem Begriff ein Info-Symbol mit einer Erklärung von höchstens zwei Sätzen. Anfängeransicht und Expertenansicht trennen.

---

## 14. Versions- und Beta-Kommunikation ist uneindeutig

**Status:** Bestätigt  
**Fundstelle:** Settings  
**Beobachtung:** „Settings Beta“ und „Dev0 v1.9“ erscheinen gleichzeitig [4].

**Problem:**

Es ist nicht klar, ob:

- nur Settings Beta ist,
- die gesamte Anwendung Beta ist,
- Version 1.9 stabil oder experimentell ist.

**Empfehlung:**

Einen konsistenten Status verwenden:

- `EZdev 1.9 Beta`
- oder `EZdev 1.9`, während experimentelle Funktionen einzeln als Beta markiert werden.

# Text- und Mikrocopy-Verbesserungen

## Auffällige Formulierungen

| Aktueller Text | Problem | Empfehlung |
|---|---|---|
| No Projects Created Yet | korrekt, aber distanziert | Create your first project |
| Create First Project | Artikel fehlt | Create Your First Project |
| English Tutorial | unklarer Inhalt | Watch the English Tutorial |
| AI for Free | wirkt wie ein Produktname und Werbeversprechen | EZdev Free AI |
| Completely free | ohne Limits riskant | Free within the displayed usage limits |
| 0 masked pool keys | interne Diagnose | Aus der Standardansicht entfernen |
| YOLO Mode | für riskante Funktion zu verspielt | Autonomous Edit Mode |
| Get key | unpräzise | Create API Key |
| Change Provider | okay, aber Zustand fehlt | Select AI Provider |
| Main Agent Idle | technisch | Main Agent is ready |
| Deploy First Agent | mögliche Kosten und Aktionen unklar | Configure First Agent |
| Normal Chat Mode active | grammatikalisch möglich, aber schwer scannbar | Normal Chat is active |

# Mobilansicht und responsive UX

## Noch gezielt zu testen

Die Inhalte der Settings-Seite sind umfangreich. Dadurch besteht auf kleinen Bildschirmen ein erhöhtes Risiko für:

- horizontales Scrollen,
- abgeschnittene Provider-Namen,
- zu kleine Toggle-Flächen,
- überlange Beschreibungen,
- überdeckte Inhalte durch feste Navigation,
- schlecht bedienbare Dropdowns,
- zu kleine Code- oder Diagnosebereiche,
- Layoutsprünge beim Laden von Providerdaten.

## Verbindliche responsive Testgrößen

| Gerätetyp | Viewport |
|---|---:|
| Kleines Smartphone | 320 × 568 |
| Standard-Smartphone | 375 × 667 |
| Modernes Smartphone | 390 × 844 |
| Großes Smartphone | 430 × 932 |
| Tablet hochkant | 768 × 1024 |
| Tablet quer | 1024 × 768 |
| Laptop | 1366 × 768 |
| Desktop | 1440 × 900 |

## Akzeptanzkriterien

- Kein horizontales Scrollen auf Seitenebene.
- Berührungsflächen mindestens 44 × 44 CSS-Pixel.
- Primäre CTA bleibt sichtbar und lesbar.
- Dialoge passen vollständig in den Viewport.
- Codeblöcke scrollen intern, nicht die ganze Seite.
- Navigation ist per Tastatur und Touch erreichbar.
- Fokus wird beim Öffnen eines Dialogs korrekt gesetzt.
- Nach dem Schließen kehrt der Fokus zum Auslöser zurück.

# Barrierefreiheit

## Wahrscheinliche Problemfelder

Die kaputten Icon-Zeichen sind bereits ein konkreter Hinweis auf Zugänglichkeitsprobleme. Zusätzlich sollten folgende Punkte geprüft werden:

1. Icon-only Buttons besitzen zugängliche Namen.
2. Toggle-Schalter geben Zustand und Zweck aus.
3. Formfelder haben sichtbare Labels.
4. Fehlermeldungen sind mit dem betroffenen Feld verbunden.
5. Kontrast erfüllt WCAG AA.
6. Fokusindikatoren sind gut sichtbar.
7. Die gesamte Oberfläche ist mit der Tastatur bedienbar.
8. Statusänderungen des Main Agents werden per Live Region angekündigt.
9. Farbe ist nicht der einzige Statusindikator.
10. Animationen respektieren `prefers-reduced-motion`.
11. Überschriften folgen einer logischen Hierarchie.
12. Die Seitensprache ist im HTML korrekt gesetzt.

# Performance

## Noch zu messen

Es konnten keine belastbaren Core-Web-Vitals-Werte aus dem öffentlichen Inhalt abgeleitet werden. Vor Veröffentlichung sollten mindestens folgende Werte gemessen werden:

| Metrik | Zielwert |
|---|---:|
| Largest Contentful Paint | unter 2,5 Sekunden |
| Interaction to Next Paint | unter 200 Millisekunden |
| Cumulative Layout Shift | unter 0,1 |
| Total Blocking Time im Lab-Test | unter 200 Millisekunden |
| JavaScript initial komprimiert | möglichst unter 250 KB |
| Fehlerhafte Requests beim Start | 0 |

## Wahrscheinliche Optimierungsstellen

- AI-, Graph- und Editor-Bibliotheken erst bei Bedarf laden.
- Code-Editor nicht auf jeder Route in das Initial Bundle aufnehmen.
- Synapse Graph per Lazy Loading laden.
- Providerdiagnosen nicht automatisch für alle Anbieter ausführen.
- Icon-Fonts durch kleine SVG-Imports ersetzen.
- Route-basiertes Code-Splitting einsetzen.
- Große Monaco-, Graph- oder Syntax-Highlighting-Pakete kontrollieren.
- Cache-Header für statische Assets setzen.
- Gehashte Dateinamen mit langfristigem Cache verwenden.

# Basis-Sicherheit

## Positiver Befund

Die geprüfte Anwendung wird über HTTPS ausgeliefert. HTTPS schützt die Übertragung vor einfachem Mitlesen und Manipulieren, sofern Zertifikat und TLS-Konfiguration korrekt sind [5][7].

## Nicht abschließend verifizierte Punkte

Folgende Response-Header und Schutzmaßnahmen müssen technisch geprüft werden:

- `Content-Security-Policy`
- `Strict-Transport-Security`
- `X-Content-Type-Options: nosniff`
- `Referrer-Policy`
- `Permissions-Policy`
- `frame-ancestors` in CSP
- sichere Cookie-Attribute: `Secure`, `HttpOnly`, `SameSite`
- keine Secrets in JavaScript-Bundles
- keine API-Schlüssel in Local Storage, sofern vermeidbar
- sichere OAuth-Redirects
- serverseitige Autorisierung für Projekte
- Mandantentrennung zwischen Nutzern
- Rate Limits für Chat und Agenten
- Validierung von ZIP-Dateien und Dateipfaden
- Schutz vor Zip Slip und Path Traversal
- Größenlimits für Uploads und entpackte Dateien
- Blockierung symbolischer Links aus Archiven
- SSRF-Schutz bei benutzerdefinierten Provider-URLs
- Geheimnisfilter vor dem Versand von Projektkontext an Modelle
- Schutz vor Prompt Injection aus Projektdateien
- Audit-Log für Agentenänderungen

## Besondere Risiken für EZdev

### Dateisystem und ZIP-Dateien

Da Chat und Agent-Modus ZIP-Bundles und Projektdateien verarbeiten, müssen Dateipfade normalisiert werden. Ein Archiv darf niemals Dateien außerhalb des Projektverzeichnisses schreiben.

### Git und Restore Points

Git-Kommandos müssen auf das Sandbox-Verzeichnis beschränkt sein. Gefährliche Argumente, Hooks und externe Protokolle benötigen Einschränkungen.

### Benutzerdefinierte Provider

Custom URLs dürfen nicht auf lokale oder interne Ziele zugreifen, beispielsweise:

- `127.0.0.1`
- `localhost`
- private IPv4-Bereiche
- Link-Local-Adressen
- Cloud-Metadaten-Endpunkte
- `file://`
- nicht freigegebene Protokolle

### Agenten und Prompt Injection

Projektdateien können bösartige Anweisungen enthalten. Inhalte aus Dateien müssen als nicht vertrauenswürdige Daten behandelt werden, nicht als Systemanweisungen.

# Empfohlene Reihenfolge

| Reihenfolge | Aufgabe | Priorität | Geschätzter Aufwand |
|---:|---|---|---:|
| 1 | Kaputte Icons reparieren | P0 | 1–3 Stunden |
| 2 | EZdev/Dev0/rork-Namen vereinheitlichen | P0 | 2–4 Stunden |
| 3 | Free-AI- und Gaststatus logisch vereinheitlichen | P0 | 4–8 Stunden |
| 4 | YOLO Mode absichern und umbenennen | P0 | 1–2 Tage |
| 5 | Settings in Bereiche und Simple/Advanced Mode teilen | P1 | 2–4 Tage |
| 6 | API-Key- und Custom-URL-Sicherheit prüfen | P1 | 2–5 Tage |
| 7 | Gastmodus verständlich erklären | P1 | 2–4 Stunden |
| 8 | Tools-Onboarding verbessern | P1 | 1–2 Tage |
| 9 | Deutsch/Englisch-Lokalisierung einführen | P1 | 2–5 Tage |
| 10 | Mobile, Accessibility und Performance automatisiert testen | P1 | 2–4 Tage |

Die Aufwände sind grobe Schätzungen ohne Kenntnis des Quellcodes.

# Fertiger Prompt für deine Coding-KI

Diesen Prompt kannst du direkt in deinen Coding-Agenten einfügen. Er ist so formuliert, dass die KI zuerst analysiert, dann einen Plan zeigt und erst danach sichere Änderungen umsetzt.

```prompt
Du arbeitest als Senior Frontend Engineer, UX Engineer, Accessibility Specialist und Application Security Reviewer an meinem Projekt EZdev.

ZIEL
Prüfe und repariere die vorhandene Anwendung systematisch. Arbeite ausschließlich im bestehenden Projekt und respektiere dessen Architektur, Framework, Komponenten und Styling-Konventionen. Erfinde keine Features, die nicht für die unten genannten Probleme erforderlich sind.

WICHTIGE SICHERHEITSREGELN
1. Sende keine Formulare, Chatnachrichten oder API-Anfragen an kostenpflichtige externe Dienste.
2. Erstelle keine kostenpflichtigen Ressourcen.
3. Führe keine Sponsor-, Zahlungs- oder Kaufaktionen aus.
4. Verwende keine echten API-Schlüssel.
5. Lösche keine Nutzerdaten.
6. Verändere keine Produktionsdaten.
7. Führe keine destruktiven Git-Kommandos aus.
8. Arbeite in einer Sandbox oder einem separaten Branch.
9. Erstelle vor Änderungen einen Git-Restore-Point.
10. Zeige mir zuerst Analyse und Plan. Beginne erst danach mit Änderungen.
11. Wenn eine Anforderung ohne externe Anfrage nicht sicher getestet werden kann, mocke die Anfrage oder markiere den Test als manuell.
12. Behaupte keine erfolgreiche Prüfung, wenn du sie nicht tatsächlich ausgeführt hast.

PHASE 1: PROJEKT ANALYSIEREN
Untersuche:
- Framework, Build-System und Routing
- Komponentenstruktur
- globale Styles und Design-Tokens
- Icon-System und geladene Fonts
- Zustandsverwaltung
- Authentifizierung und Gastmodus
- Provider- und API-Key-Verwaltung
- Agent-Modus und Dateisystemzugriff
- ZIP-Import und Dateioperationen
- Git- und Restore-Point-Logik
- Internationalisierung
- vorhandene Tests
- Deployment-Konfiguration für Netlify
- Security Header
- Bundle-Größe und Lazy Loading

Liefere danach:
1. Dateiliste der relevanten Stellen
2. bestätigte Ursachen
3. Risiken
4. konkreten Änderungsplan
5. Tests, die du ausführen wirst

PHASE 2: P0-FEHLER REPARIEREN

A. KAPUTTE ICONS
Auf der Tools-Seite erscheinen private Unicode-Zeichen wie:






Finde die Ursache. Ersetze fragile Icon-Fonts bevorzugt durch vorhandene SVG-Komponenten oder eine bereits installierte Icon-Bibliothek. Installiere keine neue Bibliothek, wenn bereits eine geeignete vorhanden ist.

Akzeptanzkriterien:
- Keine privaten Unicode-Zeichen sind sichtbar.
- Keine Icon-Font- oder SVG-Requests liefern 404.
- Dekorative Icons besitzen aria-hidden="true".
- Icon-only Buttons besitzen aria-label oder sichtbaren Text.
- Icons funktionieren nach direktem Aufruf und Hard Reload.

B. PRODUKTNAMEN VEREINHEITLICHEN
Der sichtbare Produktname lautet EZdev.

Finde und klassifiziere alle Vorkommen von:
- EZdev
- Dev0
- Dev0 Studio AI
- rork-default
- AI for Free

Regeln:
- Verwende EZdev als öffentlichen Produktnamen.
- Zeige rork-default nicht als ungefilterte interne ID.
- Falls Dev0 ein bewusst benannter Agent ist, nenne ihn „Dev0 Agent“ und erkläre seine Beziehung zu EZdev einmal klar.
- Falls Dev0 kein separates Produktkonzept ist, ersetze sichtbare Vorkommen durch EZdev.
- Ändere interne IDs nur, wenn dadurch keine gespeicherten Daten oder Integrationen beschädigt werden.
- Lege bei internen IDs eine Mapping-Schicht für verständliche Display-Namen an.

C. FREE-AI- UND GASTSTATUS KORRIGIEREN
Aktuell erscheinen widersprüchliche Aussagen wie:
- 1 active
- 0 masked pool keys
- Completely free
- Ready to use — no key needed
- Sign in with Google to use shared pool keys

Erstelle eine eindeutige Zustandslogik mit mindestens:
- loading
- guest_available
- guest_login_required
- authenticated_available
- quota_exhausted
- provider_unavailable
- custom_provider_ready
- error

Für jeden Zustand müssen Status, Erklärung und CTA zueinander passen. Zeige technische Pool-Daten nur unter „Advanced Diagnostics“.

Verwende keine Behauptung wie „Completely free“, wenn Limits oder Verfügbarkeitsgrenzen existieren. Nutze stattdessen präzise Formulierungen, die dem tatsächlichen Verhalten entsprechen.

D. AUTONOME DATEIÄNDERUNGEN ABSICHERN
Benenne „YOLO Mode“ in „Autonomous Edit Mode“ um. Wenn eine deutsche Oberfläche existiert, verwende „Automatische Änderungen“.

Anforderungen:
- standardmäßig deaktiviert
- klare Warnung beim ersten Aktivieren
- Änderungen nur innerhalb des aktiven Sandbox-Projekts
- Restore-Point vor jedem autonomen Lauf
- sichtbare Möglichkeit zum Zurücksetzen
- gesonderte Bestätigung für große Lösch- oder Überschreibaktionen
- keine Bearbeitung außerhalb des Projektpfads
- kein Zugriff auf Secrets ohne klare Nutzerfreigabe

PHASE 3: SETTINGS NEU STRUKTURIEREN
Teile Settings in folgende Bereiche:
1. General
2. AI
3. API Providers
4. Agent Behaviour
5. Editor
6. Advanced
7. About & Support

Erstelle einen einfachen Standardmodus. Verschiebe technische Optionen wie Auto-Probe, Custom Format, interne Provider-IDs und Live Diagnostics nach Advanced.

Der Supportbereich darf sicherheitsrelevante Einstellungen nicht verdrängen. Das Supportbanner benötigt direkt eine sichtbare Schließen- oder Ausblenden-Aktion.

PHASE 4: SICHERHEIT PRÜFEN
Prüfe und repariere, soweit im Projekt möglich:
- API-Schlüssel niemals vollständig erneut anzeigen
- Secrets nicht in Logs, Analytics oder Fehlermeldungen schreiben
- sichere Speicherung dokumentieren
- Custom Provider URLs strikt validieren
- localhost, Loopback, private Netze, Link-Local und Cloud-Metadaten blockieren, wenn Requests serverseitig erfolgen
- nur erlaubte Protokolle akzeptieren
- cURL/JSON/JS-Import ohne eval verarbeiten
- ZIP Slip und Path Traversal verhindern
- Dateipfade normalisieren
- Upload- und Entpacklimits setzen
- symbolische Links sicher behandeln
- Projektzugriff serverseitig autorisieren
- Agent- und Chat-Endpunkte mit Rate Limits schützen
- Prompt Injection aus Projektdateien als nicht vertrauenswürdigen Inhalt behandeln
- gefährliche Git-Befehle einschränken
- CSP, HSTS, Referrer-Policy, Permissions-Policy und nosniff konfigurieren

Gib bei jeder Sicherheitsänderung an:
- Bedrohung
- betroffene Datei
- technische Lösung
- Testfall

PHASE 5: RESPONSIVE DESIGN UND BARRIEREFREIHEIT
Teste mindestens:
- 320x568
- 375x667
- 390x844
- 430x932
- 768x1024
- 1024x768
- 1366x768
- 1440x900

Akzeptanzkriterien:
- kein horizontales Scrollen auf Seitenebene
- Touch-Flächen mindestens 44x44 CSS-Pixel
- alle Funktionen per Tastatur erreichbar
- sichtbarer Fokus
- korrekte Dialog-Fokussteuerung
- Formfelder mit Labels
- Toggles mit verständlichem Namen und Zustand
- Statusmeldungen für Agenten über geeignete Live Regions
- WCAG-AA-Kontrast
- reduced-motion wird respektiert
- Farbe ist nie der einzige Statusindikator

PHASE 6: PERFORMANCE
Analysiere das Produktions-Bundle und:
- lade Editor, Graph und Agentenmodule lazy
- verwende Route-basiertes Code-Splitting
- verhindere unnötige Providerdiagnosen beim Start
- entferne ungenutzte Abhängigkeiten nur nach Nachweis
- verhindere Layout Shifts
- protokolliere Bundle-Größen vor und nach der Änderung

Zielwerte:
- LCP unter 2,5 Sekunden
- INP unter 200 Millisekunden
- CLS unter 0,1
- keine fehlerhaften Requests beim Start

PHASE 7: TESTS
Erstelle oder erweitere Tests für:
1. direkte Navigation zu allen öffentlichen Routen
2. mobile Viewports
3. Tastaturnavigation
4. Icon-Darstellung
5. Gaststatus
6. Login-erforderlich-Status
7. Quota-exhausted-Status
8. Providerfehler
9. Aktivierung des Autonomous Edit Mode
10. Restore-Point vor autonomen Änderungen
11. Path-Traversal-Versuche
12. gefährliche ZIP-Einträge
13. ungültige Custom URLs
14. API-Key-Maskierung
15. Fehlerzustände ohne Secret-Leak
16. unbekannte Route und 404-Seite

Mocke externe KI-, Login- und Provideranfragen. Sende keine echten Requests, die Kosten verursachen oder Daten verändern.

AUSGABEFORMAT NACH DER UMSETZUNG
Liefere:
1. Kurzfassung der Ursachen
2. geänderte Dateien
3. Änderungen pro Datei
4. ausgeführte Befehle
5. Testergebnisse mit Anzahl bestanden/fehlgeschlagen
6. Bundle-Vergleich vorher/nachher
7. verbleibende Risiken
8. manuell zu prüfende Punkte
9. Rückgängig-Anleitung
10. Screenshots oder klare Beschreibungen für Desktop und Mobile

QUALITÄTSREGEL
Wenn du etwas nicht prüfen konntest, schreibe ausdrücklich „nicht verifiziert“. Trenne bestätigte Fehler, behobene Fehler und verbleibende Vermutungen. Melde keine erfundenen Messergebnisse.
```

# Abnahmeliste für dich als Vibe Coder

Nachdem deine Coding-KI fertig ist, kontrolliere selbst:

- [ ] Tools zeigt keine merkwürdigen Symbolzeichen mehr.
- [ ] Überall steht konsistent EZdev.
- [ ] Interne Namen wie `rork-default` sind nicht sichtbar.
- [ ] Gastmodus erklärt verständlich, was gespeichert wird.
- [ ] Free-AI-Status widerspricht sich nicht.
- [ ] Autonomous Edit Mode ist standardmäßig aus.
- [ ] Vor autonomen Änderungen wird ein Restore-Point erstellt.
- [ ] API-Schlüssel werden nach dem Speichern maskiert.
- [ ] Settings besitzt eine einfache und eine erweiterte Ansicht.
- [ ] Auf 320 Pixel Breite gibt es kein horizontales Scrollen.
- [ ] Alle Hauptfunktionen sind mit Tab und Enter bedienbar.
- [ ] Direkte URLs funktionieren nach Neuladen.
- [ ] Eine unbekannte URL zeigt eine brauchbare 404-Seite.
- [ ] Es gibt keine roten Fehler in der Browserkonsole.
- [ ] Das Netzwerkprotokoll enthält keine 404-Dateien.
- [ ] Keine Secrets erscheinen im Client-Bundle oder in Logs.
- [ ] Externe KI-Aufrufe sind in Tests gemockt.
- [ ] Deutsche und englische Texte sind vollständig und konsistent.

# Nächste Schritte

1. Den Reparatur-Prompt in deinem Coding-Agenten ausführen.
2. Zuerst nur Analyse und Änderungsplan genehmigen.
3. Anschließend P0-Probleme in einem separaten Branch beheben.
4. Automatisierte Tests ohne echte Providerzugriffe ausführen.
5. Eine Preview-Deployment-URL erstellen.
6. Auf Preview erneut Mobilansicht, Tastatur, Konsole und Netzwerk prüfen.
7. Erst nach erfolgreicher Abnahme in Produktion übernehmen.