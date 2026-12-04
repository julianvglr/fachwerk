# Fachwerk

Ebene und räumliche Fachwerke im Browser zeichnen und berechnen.

**Öffnen:** https://julianvglr.github.io/fachwerk/

## Was es kann

- Fachwerke zeichnen (Knoten, Stäbe, Lager, Lasten) oder als Tabelle eingeben, in 2D und 3D
- Stab- und Lagerkräfte, Zug/Druck/Nullstäbe farbig im Bild
- Statische Bestimmtheit: Abzählkriterium **und** Rangprüfung, d. h. auch der kinematische Ausnahmefall wird erkannt; verschiebliche Fachwerke zeigen ihre Bewegung, fehlende Lager werden benannt
- Statisch unbestimmte Fachwerke werden über die Dehnsteifigkeit EA gelöst
- Rechenweg wie von Hand: Nullstab-Regeln, Lagerreaktionen am Gesamtsystem, Knotenschnittverfahren in sinnvoller Reihenfolge, Ritterschnitt durch drei Stäbe, außerdem die vollständige Gleichgewichtsmatrix
- Ergebnisse allgemein in Vielfachen von F (Einheit „F“, Längen „a“)
- Parameterstudie: Lasten variieren und Stabkräfte als Tabelle
- Einlesen von Python-Eingaben im Format `koord = …`, `staebe = …`, `lagerreaktionen = …`, `last = …`
- Speichern im Browser, als Datei oder als Link

Alles läuft lokal im Browser, es wird nichts hochgeladen.

Ohne Gewähr – Ergebnisse für Klausur und Praxis bitte selbst prüfen.

3D-Darstellung mit [three.js](https://threejs.org) (MIT-Lizenz, siehe `lib/three/LICENSE`).
