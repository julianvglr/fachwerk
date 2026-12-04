// ============================================================
// Fachwerk — Rechenkern (2D und 3D)
// ============================================================
// Eingabefehler.
//
// Gleichgewichtsbedingung, Unbekannte sind Stabkräfte S (Zug positiv)
// und Lagerreaktionen R. Spalte eines Stabes: +e am Anfangsknoten,
// −e am Endknoten (e = Einheitsvektor Anfang → Ende). Gelöst wird
//      A · [S; R] = −F
//
//   - Rangprüfung statt nur Abzählen: erkennt auch den „Ausnahmefall“
//     (2k = s + r erfüllt, aber trotzdem verschieblich) und zeigt die
//     Verschiebungsfigur (Kern von Aᵀ).
//   - statisch unbestimmte Fachwerke werden nicht abgelehnt, sondern mit
//     dem Weggrößenverfahren (EA je Stab) gerechnet.
//   - Knotenverschiebungen (Verformung) aus demselben System.
//   - Eingabeprüfung: Stab der Länge 0, doppelte Stäbe, Knoten
//     aufeinander, Lager ohne Richtung, fehlende Knoten, Zahlenmüll.
//   - Lagerrichtungen werden normiert (R ist dann der Betrag entlang der
//     Richtung) – schräge Lager gehen damit genauso.
//
// Läuft im Browser (window.Fachwerk) und unter Node (Tests).
// ============================================================

(function (wurzel) {
    'use strict';

    const zahl = (v) => (typeof v === 'number' ? v : Number(v));
    const endlich = (v) => Number.isFinite(zahl(v));

    // ---------- Lineare Algebra (klein, dicht) ----------

    // Reduzierte Stufenform mit Spaltenpivotsuche. Gibt die Pivotspalten zurück.
    function rref(M, tol) {
        const A = M.map(z => z.slice());
        const zeilen = A.length, spalten = zeilen ? A[0].length : 0;
        const pivots = [];
        let r = 0;
        for (let c = 0; c < spalten && r < zeilen; c++) {
            let best = r, bestWert = Math.abs(A[r][c]);
            for (let i = r + 1; i < zeilen; i++) if (Math.abs(A[i][c]) > bestWert) { best = i; bestWert = Math.abs(A[i][c]); }
            if (bestWert <= tol) { for (let i = r; i < zeilen; i++) A[i][c] = 0; continue; }
            [A[r], A[best]] = [A[best], A[r]];
            const p = A[r][c];
            for (let j = c; j < spalten; j++) A[r][j] /= p;
            for (let i = 0; i < zeilen; i++) {
                if (i === r) continue;
                const f = A[i][c];
                if (f === 0) continue;
                for (let j = c; j < spalten; j++) A[i][j] -= f * A[r][j];
            }
            pivots.push(c);
            r++;
        }
        return { R: A, pivots };
    }

    const rang = (M, tol) => (M.length && M[0].length ? rref(M, tol).pivots.length : 0);

    // Basis des Kerns von M (M·v = 0)
    function kern(M, tol) {
        const spalten = M[0].length;
        const { R, pivots } = rref(M, tol);
        const frei = [];
        for (let c = 0; c < spalten; c++) if (!pivots.includes(c)) frei.push(c);
        return frei.map(fc => {
            const v = new Array(spalten).fill(0);
            v[fc] = 1;
            pivots.forEach((pc, i) => { v[pc] = -R[i][fc]; });
            const n = Math.hypot(...v);
            return v.map(x => x / n);
        });
    }

    // Gauß mit Spaltenpivotsuche; wirft bei (numerisch) singulärer Matrix
    function loese(M, b, tol = 1e-12) {
        const n = M.length;
        const A = M.map((z, i) => [...z, b[i]]);
        let skala = 0;
        A.forEach(z => z.forEach((v, j) => { if (j < n) skala = Math.max(skala, Math.abs(v)); }));
        for (let c = 0; c < n; c++) {
            let best = c;
            for (let i = c + 1; i < n; i++) if (Math.abs(A[i][c]) > Math.abs(A[best][c])) best = i;
            if (Math.abs(A[best][c]) <= tol * Math.max(skala, 1e-300)) throw new Error('singulär');
            [A[c], A[best]] = [A[best], A[c]];
            for (let i = c + 1; i < n; i++) {
                const f = A[i][c] / A[c][c];
                if (f === 0) continue;
                for (let j = c; j <= n; j++) A[i][j] -= f * A[c][j];
            }
        }
        const x = new Array(n).fill(0);
        for (let i = n - 1; i >= 0; i--) {
            let s = A[i][n];
            for (let j = i + 1; j < n; j++) s -= A[i][j] * x[j];
            x[i] = s / A[i][i];
        }
        return x;
    }

    // ---------- Eingabe prüfen ----------

    function pruefen(m) {
        const fehler = [], hinweise = [];
        const dim = m.dim === 3 ? 3 : 2;
        const knoten = Array.isArray(m.knoten) ? m.knoten : [];
        const staebe = Array.isArray(m.staebe) ? m.staebe : [];
        const lager = Array.isArray(m.lager) ? m.lager : [];
        const lasten = Array.isArray(m.lasten) ? m.lasten : [];
        const idx = new Map(knoten.map((k, i) => [k.id, i]));
        const nr = (i) => i + (m.nummerAb === 1 ? 1 : 0);
        const achsen = dim === 3 ? ['x', 'y', 'z'] : ['x', 'y'];

        if (!knoten.length) fehler.push({ art: 'leer', text: 'Noch keine Knoten. Zeichne mit „Stab“ oder „Knoten“ oder lade ein Beispiel.' });

        knoten.forEach((k, i) => {
            if (!achsen.every(a => endlich(k[a] ?? 0))) fehler.push({ art: 'zahl', knoten: [i], text: `Knoten ${nr(i)}: Koordinate ist keine Zahl.` });
            if (dim === 2 && zahl(k.z || 0) !== 0) hinweise.push({ art: 'z', knoten: [i], text: `Knoten ${nr(i)} hat z ≠ 0 – im 2D-Modus wird z nicht beachtet.` });
        });

        // Größe des Modells für Toleranzen
        let groesse = 0;
        knoten.forEach(k => knoten.forEach(q => { groesse = Math.max(groesse, Math.hypot(...achsen.map(a => zahl(k[a] || 0) - zahl(q[a] || 0)))); }));
        groesse = groesse || 1;
        const tolL = 1e-9 * groesse;

        // Knoten aufeinander
        for (let i = 0; i < knoten.length; i++) for (let j = i + 1; j < knoten.length; j++) {
            const d = Math.hypot(...achsen.map(a => zahl(knoten[i][a] || 0) - zahl(knoten[j][a] || 0)));
            if (d <= tolL) hinweise.push({ art: 'doppelknoten', knoten: [i, j], text: `Knoten ${nr(i)} und ${nr(j)} liegen aufeinander, sind aber getrennte Knoten.` });
        }

        const paare = new Map();
        const benutzt = new Set();
        staebe.forEach((s, i) => {
            const a = idx.get(s.a), b = idx.get(s.b);
            if (a === undefined || b === undefined) { fehler.push({ art: 'stabknoten', stab: [i], text: `Stab ${nr(i)} hängt an einem Knoten, den es nicht gibt.` }); return; }
            if (a === b) { fehler.push({ art: 'stabnull', stab: [i], text: `Stab ${nr(i)} beginnt und endet am selben Knoten.` }); return; }
            const L = Math.hypot(...achsen.map(x => zahl(knoten[b][x] || 0) - zahl(knoten[a][x] || 0)));
            if (!(L > tolL)) fehler.push({ art: 'stabnull', stab: [i], text: `Stab ${nr(i)} hat die Länge 0 (Knoten ${nr(a)} und ${nr(b)} liegen aufeinander).` });
            const schluessel = a < b ? a + '-' + b : b + '-' + a;
            if (paare.has(schluessel)) hinweise.push({ art: 'doppelstab', stab: [paare.get(schluessel), i], text: `Stab ${nr(paare.get(schluessel))} und ${nr(i)} verbinden dieselben Knoten (zählt doppelt).` });
            else paare.set(schluessel, i);
            if (s.EA !== undefined && s.EA !== null && s.EA !== '' && !(zahl(s.EA) > 0)) fehler.push({ art: 'ea', stab: [i], text: `Stab ${nr(i)}: EA muss größer als 0 sein.` });
            benutzt.add(a); benutzt.add(b);
        });

        lager.forEach((l, i) => {
            const k = idx.get(l.k);
            if (k === undefined) { fehler.push({ art: 'lagerknoten', lager: [i], text: `Lagerreaktion ${nr(i)} hängt an keinem Knoten.` }); return; }
            const r = achsen.map((_, j) => zahl((l.r || [])[j] || 0));
            if (!r.every(Number.isFinite)) fehler.push({ art: 'zahl', lager: [i], text: `Lagerreaktion ${nr(i)}: Richtung ist keine Zahl.` });
            else if (Math.hypot(...r) < 1e-12) fehler.push({ art: 'lagerrichtung', lager: [i], knoten: [k], text: `Lagerreaktion ${nr(i)} an Knoten ${nr(k)} hat keine Richtung (alle Anteile 0).` });
            if (dim === 2 && zahl((l.r || [])[2] || 0) !== 0) hinweise.push({ art: 'z', lager: [i], text: `Lagerreaktion ${nr(i)} hat einen z-Anteil – im 2D-Modus ohne Wirkung.` });
        });

        lasten.forEach((f, i) => {
            const k = idx.get(f.k);
            if (k === undefined) { fehler.push({ art: 'lastknoten', text: `Eine Last hängt an keinem Knoten.` }); return; }
            if (!achsen.every((_, j) => endlich((f.F || [])[j] || 0))) fehler.push({ art: 'zahl', knoten: [k], text: `Last an Knoten ${nr(k)}: Wert ist keine Zahl.` });
            if (dim === 2 && zahl((f.F || [])[2] || 0) !== 0) hinweise.push({ art: 'z', knoten: [k], text: `Last an Knoten ${nr(k)} hat einen z-Anteil – im 2D-Modus ohne Wirkung.` });
        });

        knoten.forEach((k, i) => {
            if (!benutzt.has(i)) hinweise.push({ art: 'frei', knoten: [i], text: `Knoten ${nr(i)} hängt an keinem Stab.` });
        });

        return { fehler, hinweise, dim, groesse };
    }

    // ---------- Rechnen ----------

    function rechne(m) {
        const { fehler, hinweise, dim, groesse } = pruefen(m);
        const knoten = m.knoten || [], staebe = m.staebe || [], lager = m.lager || [], lasten = m.lasten || [];
        const n = knoten.length, s = staebe.length, r = lager.length;
        const neq = dim * n, nunk = s + r;
        const achsen = dim === 3 ? ['x', 'y', 'z'] : ['x', 'y'];
        const basis = { dim, n, s, r, neq, nunk, abzaehl: nunk - neq, fehler, hinweise, groesse };
        if (fehler.length) return { ...basis, status: 'fehler' };

        const idx = new Map(knoten.map((k, i) => [k.id, i]));
        const pos = knoten.map(k => achsen.map(a => zahl(k[a] || 0)));

        // Richtungen und Längen
        const laengen = [], richtungen = [];
        staebe.forEach(st => {
            const a = pos[idx.get(st.a)], b = pos[idx.get(st.b)];
            const d = b.map((v, j) => v - a[j]);
            const L = Math.hypot(...d);
            laengen.push(L);
            richtungen.push(d.map(v => v / L));
        });
        const lagerRichtung = lager.map(l => {
            const v = achsen.map((_, j) => zahl((l.r || [])[j] || 0));
            const L = Math.hypot(...v);
            return v.map(x => x / L);
        });

        // Gleichgewichtsmatrix A (neq × nunk) und Lastvektor F
        const A = Array.from({ length: neq }, () => new Array(nunk).fill(0));
        staebe.forEach((st, i) => {
            const a = idx.get(st.a), b = idx.get(st.b);
            for (let j = 0; j < dim; j++) {
                A[dim * a + j][i] += richtungen[i][j];
                A[dim * b + j][i] -= richtungen[i][j];
            }
        });
        lager.forEach((l, i) => {
            const k = idx.get(l.k);
            for (let j = 0; j < dim; j++) A[dim * k + j][s + i] += lagerRichtung[i][j];
        });
        const F = new Array(neq).fill(0);
        lasten.forEach(f => {
            const k = idx.get(f.k);
            for (let j = 0; j < dim; j++) F[dim * k + j] += zahl((f.F || [])[j] || 0);
        });

        const tol = 1e-9;
        const rangA = rang(A, tol);
        const kinematisch = neq - rangA;      // Freiheitsgrade der Verschieblichkeit
        const statisch = nunk - rangA;         // Grad der statischen Unbestimmtheit
        const ergebnis = { ...basis, A, F, laengen, richtungen, lagerRichtung, rang: rangA, kinematisch, statisch };

        const lastSkala = Math.max(1, ...F.map(Math.abs));

        if (kinematisch > 0) {
            // Verschiebungsfiguren: u mit Aᵀu = 0 (kein Stab wird länger, kein Lager bewegt sich)
            const AT = A[0].length ? A[0].map((_, c) => A.map(z => z[c])) : [];
            const figuren = AT.length ? kern(AT, tol) : [new Array(neq).fill(0).map((_, i) => (i === 0 ? 1 : 0))];
            const figur = figuren[0];
            const bewegt = [];
            for (let k = 0; k < n; k++) {
                const v = figur.slice(dim * k, dim * k + dim);
                if (Math.hypot(...v) > 1e-6) bewegt.push(k);
            }
            // Trifft die Last eine Verschiebungsfigur, kann kein Gleichgewicht bestehen
            const lastPasst = figuren.every(u => Math.abs(u.reduce((t, v, i) => t + v * F[i], 0)) <= 1e-9 * lastSkala);

            // Reichen die Lager? Starre Bewegungen des Ganzen (Verschieben, Drehen),
            // die kein Lager behindert, heißen: es fehlt ein Lager, kein Stab.
            let lagerFehlt = null;
            if (n > 1) {
                const mitte = [0, 1, 2].map(j => pos.reduce((t, p) => t + (p[j] || 0), 0) / n);
                const starr = [];   // Spalten: Basis der Starrkörperbewegungen
                const namen = [];
                for (let j = 0; j < dim; j++) {
                    starr.push(Array.from({ length: neq }, (_, i) => (i % dim === j ? 1 : 0)));
                    namen.push('xyz'[j]);
                }
                const drehAchsen = dim === 2 ? [2] : [0, 1, 2];
                drehAchsen.forEach(a => {
                    const w = [0, 0, 0]; w[a] = 1;
                    const v = new Array(neq).fill(0);
                    for (let k = 0; k < n; k++) {
                        const d = [0, 1, 2].map(j => (pos[k][j] || 0) - mitte[j]);
                        const u = [w[1] * d[2] - w[2] * d[1], w[2] * d[0] - w[0] * d[2], w[0] * d[1] - w[1] * d[0]];
                        for (let j = 0; j < dim; j++) v[dim * k + j] = u[j];
                    }
                    starr.push(v);
                    namen.push('dreh' + 'xyz'[a]);
                });
                // Lagerbedingungen auf die Starrkörperbewegungen: (Dᵀ · Starr) · c = 0
                const M = lagerRichtung.map((_, i) => starr.map(v => {
                    let t = 0;
                    for (let z = 0; z < neq; z++) t += A[z][s + i] * v[z];
                    return t;
                }));
                const frei = M.length ? kern(M, 1e-9) : starr.map((_, c) => starr.map((__, j) => (j === c ? 1 : 0)));
                if (frei.length) {
                    const c = frei[0];
                    const verschieben = c.slice(0, dim).map(Math.abs);
                    const drehen = c.slice(dim).some(x => Math.abs(x) > 1e-6);
                    lagerFehlt = {
                        anzahl: frei.length,
                        art: drehen ? 'drehen' : 'verschieben',
                        richtung: verschieben.map(x => (x > 1e-6 ? 1 : 0)),
                    };
                }
            }
            return {
                ...ergebnis, status: 'verschieblich', figuren, lagerFehlt,
                figur: Array.from({ length: n }, (_, k) => figur.slice(dim * k, dim * k + dim)),
                bewegt, lastPasst,
            };
        }

        // Lagerbedingungen voneinander unabhängig? (sonst ist R nicht eindeutig)
        if (r > 0) {
            const D = A.map(z => z.slice(s));
            if (rang(D, tol) < r) {
                return { ...ergebnis, status: 'fehler', fehler: [{ art: 'lagerdoppelt', text: 'Zwei Lagerreaktionen halten am selben Knoten dieselbe Richtung – ihre Aufteilung ist nicht bestimmbar. Eine davon löschen.' }] };
            }
        }

        // Weggrößenverfahren: [K −D; −Dᵀ 0]·[u; R] = [F; 0], S = −k·cᵀu
        const EAstandard = zahl(m.EA) > 0 ? zahl(m.EA) : 1;
        const kSteif = staebe.map((st, i) => (zahl(st.EA) > 0 ? zahl(st.EA) : EAstandard) / laengen[i]);
        const N = neq + r;
        const M = Array.from({ length: N }, () => new Array(N).fill(0));
        for (let i = 0; i < s; i++) {
            const c = A.map(z => z[i]);
            const nz = [];
            c.forEach((v, j) => { if (v !== 0) nz.push(j); });
            nz.forEach(p => nz.forEach(q => { M[p][q] += kSteif[i] * c[p] * c[q]; }));
        }
        for (let i = 0; i < r; i++) for (let j = 0; j < neq; j++) {
            const v = A[j][s + i];
            if (v !== 0) { M[j][neq + i] = -v; M[neq + i][j] = -v; }
        }
        let u = null, Rsteif = null, Ssteif = null;
        try {
            const x = loese(M, [...F, ...new Array(r).fill(0)]);
            u = x.slice(0, neq);
            Rsteif = x.slice(neq);
            Ssteif = kSteif.map((k, i) => -k * A.reduce((t, z, j) => t + z[i] * u[j], 0));
        } catch { /* sollte nach der Rangprüfung nicht vorkommen */ }

        let S, R, verfahren;
        if (statisch === 0) {
            const x = loese(A, F.map(v => -v));
            S = x.slice(0, s); R = x.slice(s); verfahren = 'gleichgewicht';
        } else {
            if (!Ssteif) return { ...ergebnis, status: 'fehler', fehler: [{ art: 'numerik', text: 'Das Gleichungssystem ließ sich nicht lösen (numerisch singulär).' }] };
            S = Ssteif; R = Rsteif; verfahren = 'steifigkeit';
        }

        // Rundungsreste wegputzen
        const putzen = (v) => (Math.abs(v) < 1e-10 * lastSkala ? 0 : v);
        S = S.map(putzen); R = R.map(putzen);
        const x = [...S, ...R];
        const residuum = A.map((z, i) => z.reduce((t, v, j) => t + v * x[j], 0) + F[i]);
        const maxRes = Math.max(0, ...residuum.map(Math.abs));

        const maxS = Math.max(0, ...S.map(Math.abs));
        const nullstaebe = S.map((v, i) => (Math.abs(v) <= 1e-9 * Math.max(maxS, lastSkala) ? i : -1)).filter(i => i >= 0);

        return {
            ...ergebnis, status: statisch === 0 ? 'bestimmt' : 'unbestimmt', verfahren,
            S, R, residuum, maxRes, nullstaebe, maxS,
            u: u ? Array.from({ length: n }, (_, k) => u.slice(dim * k, dim * k + dim)) : null,
            kSteif,
        };
    }

    // ---------- Gleichungen als Text (Rechenweg) ----------
    function gleichungen(erg, nummerAb = 0, namen = null) {
        if (!erg.A) return [];
        const achsen = erg.dim === 3 ? ['x', 'y', 'z'] : ['x', 'y'];
        const runde = (v) => {
            const g = Math.round(v * 1e4) / 1e4;
            return String(g).replace('.', ',');
        };
        return erg.A.map((z, i) => {
            const teile = [];
            z.forEach((v, j) => {
                if (Math.abs(v) < 1e-12) return;
                const name = namen ? (j < erg.s ? namen.S(j) : namen.R(j - erg.s)) : (j < erg.s ? `S${j + nummerAb}` : `R${j - erg.s + nummerAb}`);
                const betrag = Math.abs(v);
                const faktor = Math.abs(betrag - 1) < 1e-12 ? '' : runde(betrag) + '·';
                teile.push({ vz: v < 0 ? '−' : '+', t: faktor + name });
            });
            if (Math.abs(erg.F[i]) > 1e-12) teile.push({ vz: erg.F[i] < 0 ? '−' : '+', t: runde(Math.abs(erg.F[i])), last: true });
            let text = teile.map((t, k) => (k === 0 ? (t.vz === '−' ? '−' : '') : ' ' + t.vz + ' ') + t.t).join('') || '0';
            return { knoten: Math.floor(i / erg.dim), achse: achsen[i % erg.dim], text: text + ' = 0' };
        });
    }

    // Liest koord / staebe / lagerreaktionen / last aus dem Format des
    function ausPython(text, wunsch) {
        const ohneKommentar = text.split('\n').map(z => z.replace(/#.*$/, '')).join('\n').replace(/\\\s*\n/g, ' ');
        const beispielZeile = /^\s*beispiel\s*=\s*(\d+)/m.exec(ohneKommentar);
        const ziel = wunsch ?? (beispielZeile ? Number(beispielZeile[1]) : null);
        const funde = {};
        for (const name of ['koord', 'staebe', 'lagerreaktionen', 'last']) {
            const re = new RegExp('\\b' + name + '\\s*=\\s*(?:np\\.array\\s*\\()?\\s*\\[', 'g');
            let t;
            funde[name] = [];
            while ((t = re.exec(ohneKommentar))) {
                const start = t.index + t[0].length - 1;
                let tiefe = 0, ende = -1;
                for (let i = start; i < ohneKommentar.length; i++) {
                    if (ohneKommentar[i] === '[') tiefe++;
                    else if (ohneKommentar[i] === ']') { tiefe--; if (tiefe === 0) { ende = i; break; } }
                }
                if (ende < 0) continue;
                const roh = ohneKommentar.slice(start, ende + 1)
                    .replace(/(\d)\.(?!\d)/g, '$1.0').replace(/(^|[^\d])\.(\d)/g, '$10.$2')
                    .replace(/,\s*([\]])/g, '$1').replace(/\s+/g, '');
                let wert;
                try { wert = JSON.parse(roh); } catch { continue; }
                const davor = ohneKommentar.slice(0, t.index);
                const auswahl = [...davor.matchAll(/auswahl\s*==\s*(\d+)/g)].pop();
                funde[name].push({ wert, nr: auswahl ? Number(auswahl[1]) : null });
            }
        }
        const nummern = [...new Set(funde.koord.map(f => f.nr))];
        const nimm = (name) => {
            const liste = funde[name];
            if (!liste.length) return null;
            return (liste.find(f => f.nr === ziel) || (ziel == null ? liste[0] : null) || liste[0]).wert;
        };
        const koord = nimm('koord'), staebe = nimm('staebe'), lagerr = nimm('lagerreaktionen'), last = nimm('last');
        if (!koord) throw new Error('Keine Koordinaten (koord = …) gefunden.');
        const dim = koord[0] && koord[0].length === 3 ? 3 : 2;
        const knoten = koord.map((p, i) => ({ id: 'k' + i, x: p[0], y: p[1], z: dim === 3 ? p[2] : 0 }));
        const st = (staebe || []).map((p, i) => ({ id: 's' + i, a: 'k' + p[0], b: 'k' + p[1] }));
        const lg = (lagerr || []).map((p, i) => {
            const k = Math.round(Number(p[0]));
            return { id: 'l' + i, k: 'k' + k, r: p.slice(1, 1 + dim).concat(dim === 2 ? [0] : []), ...(k !== Number(p[0]) ? { korrigiert: p[0] } : {}) };
        });
        const lasten = [];
        (last || []).forEach((v, i) => {
            if (!v) return;
            const k = Math.floor(i / dim), j = i % dim;
            let f = lasten.find(x => x.k === 'k' + k);
            if (!f) { f = { id: 'f' + k, k: 'k' + k, F: [0, 0, 0] }; lasten.push(f); }
            f.F[j] = v;
        });
        const warnung = [];
        lg.forEach((l, i) => { if (l.korrigiert !== undefined) { warnung.push(`Lagerreaktion ${i}: Knoten „${l.korrigiert}“ ist keine ganze Zahl – als Knoten ${l.k.slice(1)} gelesen.`); delete l.korrigiert; } });
        if (last && last.length !== dim * koord.length + 0 && last.length !== st.length + lg.length) warnung.push(`Lastvektor hat ${last.length} Einträge, erwartet ${dim * koord.length}.`);
        return { modell: { dim, knoten, staebe: st, lager: lg, lasten }, nummern: nummern.filter(x => x != null), gewaehlt: ziel, warnung };
    }

    function alsPython(m) {
        const dim = m.dim === 3 ? 3 : 2;
        const idx = new Map(m.knoten.map((k, i) => [k.id, i]));
        const z = (v) => { const t = String(Number(Number(v).toPrecision(10))); return t.includes('.') || t.includes('e') ? t : t + '.'; };
        const koord = m.knoten.map(k => '[' + (dim === 3 ? [k.x, k.y, k.z || 0] : [k.x, k.y]).map(z).join(', ') + ']');
        const staebe = m.staebe.map(s => `[${idx.get(s.a)}, ${idx.get(s.b)}]`);
        const lager = m.lager.map(l => `[${idx.get(l.k)}, ${(l.r || []).slice(0, dim).map(v => String(Number(v) || 0)).join(', ')}]`);
        const last = new Array(dim * m.knoten.length).fill(0);
        m.lasten.forEach(f => { const k = idx.get(f.k); for (let j = 0; j < dim; j++) last[dim * k + j] += Number((f.F || [])[j]) || 0; });
        const umbrechen = (liste, n) => liste.reduce((t, x, i) => t + (i ? ',' + (i % n ? ' ' : ' \\\n                  ') : '') + x, '');
        return [
            `# ${m.name || 'Fachwerk'} – aus Fachwerk exportiert (${dim}D)`,
            `koord = np.array([${umbrechen(koord, 4)}])`,
            `staebe = [${umbrechen(staebe, 6)}]`,
            `lagerreaktionen = [${umbrechen(lager, 4)}]`,
            `last = np.array([${umbrechen(last.map(z), 10)}])`,
        ].join('\n');
    }

    const Fachwerk = { rechne, pruefen, gleichungen, ausPython, alsPython, _intern: { rref, rang, kern, loese } };
    if (typeof module !== 'undefined' && module.exports) module.exports = Fachwerk;
    else wurzel.Fachwerk = Fachwerk;
})(typeof window !== 'undefined' ? window : globalThis);
