# driftmap

Statische Karten-App mit OpenStreetMap, Google-Login über Firebase Authentication und Ortverwaltung in Firestore.

## Funktionen

- Nur für das freigegebene Google-Konto nutzbar
- Fullscreen-Karte mit Menü und Versionsanzeige
- Inventar für Nahrung und Waffen, immer oben sichtbar
- GPS-Start beim Game-Start
- Manuelle Speicher-Slots für Standort und Inventar
- Spielfigur als Silhouette mit Rucksack von oben, per Klick bewegbar
- Bei Gebäuden wird nach dem Betreten gefragt
- Die Figur sucht automatisch den kürzesten Weg um Gebäude herum
- Orte per Klick auf der OpenStreetMap-Karte markieren
- Namen und optionale Notizen speichern
- Orte in einer Liste anzeigen und auf der Karte finden
- Namen, Notizen und Position über den Marker bearbeiten
- Orte löschen
- Firestore-Speicherung getrennt pro Google-Konto

## Karte

Die Karte verwendet MapLibre mit OpenFreeMap-Vektorkacheln auf OpenStreetMap-Basis. Beim Game-Start wird zuerst der neueste Speicher-Slot geladen. Existiert kein Slot, erscheint eine einmalige Standortabfrage; ohne Freigabe oder GPS wird Berlin verwendet. Der eigene Style blendet alle Textlayer aus; kleine Straßen, Wälder, Gebäude und Berggipfel bleiben sichtbar. Die erforderlichen Quellenangaben zu OpenFreeMap, OpenMapTiles und OpenStreetMap bleiben sichtbar.

## Gebäude-Ereignisse

Beim Betreten eines Gebäudes werden normalisierte Wahrscheinlichkeiten verwendet: Nahrung 17,39 %, Waffe 4,35 %, nichts 43,48 %, bewohnt und freundlich 8,70 %, bewohnt und feindlich 4,35 %, verschlossen 21,73 %. Gefundenes wird im Inventar gespeichert. Das Gebäude kann über das Menü verlassen werden; bei feindlichen Bewohnern wird die Spielfigur zufällig weit weg teleportiert.

## Speichern

Über das Menü können zwei Slots manuell gespeichert und geladen werden. Jeder Slot speichert Standort, Nahrung und Waffen. Beim Game-Start wird automatisch der neueste Slot geladen.

## Firebase einrichten

1. In der Firebase Console ein neues Projekt mit dem Namen `Mapdrifter` erstellen.
2. Unter **Authentication → Sign-in method** den Anbieter **Google** aktivieren.
3. Unter **Authentication → Settings → Authorized domains** `simonwalk78-beep.github.io` hinzufügen.
4. Eine **Firestore Database** erstellen.
5. Eine Web-App zum Projekt hinzufügen und deren Werte in `firebase-config.js` eintragen.
6. Den Inhalt von `firestore.rules` unter **Firestore → Rules** übernehmen und veröffentlichen.

Die Firebase-Werte nicht in Issues oder Pull Requests posten.

## Zugriffsbeschränkung

Nur `simon.walk78@gmail.com` kann driftmap verwenden. Andere Google-Konten werden in der App abgemeldet; die Firestore-Regeln blockieren zusätzlich den Datenzugriff. Die Adresse ist in `utils.mjs` und `firestore.rules` hinterlegt.

## GitHub Pages aktivieren

1. Repository-Einstellungen öffnen.
2. Unter **Pages → Build and deployment → Source** **Deploy from a branch** wählen.
3. Branch `main` und Ordner `(root)` auswählen und speichern.

## Lokale Checks

```bash
node --test tests/*.test.mjs
node --check app.mjs
node --check utils.mjs
```
