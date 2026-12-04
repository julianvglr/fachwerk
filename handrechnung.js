// ============================================================
// ============================================================
// Baut auf dem Ergebnis von Fachwerk.rechne() auf und zeigt den Weg, den man
// auf dem Papier gehen würde:
//   2. Lagerreaktionen am Gesamtsystem (ΣFx, ΣFy, ΣM)
//   3. Knotenschnittverfahren „in der richtigen Reihenfolge“:
//      immer den Knoten mit höchstens 2 (3) Unbekannten freischneiden
//   4. Ritterschnitt durch drei Stäbe (Momente um die Ritterpunkte)
//
// Alles numerisch, aber in der Reihenfolge und Form der Handrechnung.
// Läuft im Browser (window.FachwerkHand) und unter Node (Tests).
// ============================================================

(function (wurzel) {
    'use strict';

    const EPS = 1e-9;

    // Kleines Gauß-Verfahren für n×n
    function loese(M, b) {
        const n = b.length;
        const A = M.map((z, i) => [...z, b[i]]);
        for (let c = 0; c < n; c++) {
            let p = c;
            for (let i = c + 1; i < n; i++) if (Math.abs(A[i][c]) > Math.abs(A[p][c])) p = i;
            if (Math.abs(A[p][c]) < 1e-12) return null;
            [A[c], A[p]] = [A[p], A[c]];
            for (let i = 0; i < n; i++) {
                if (i === c) continue;
                const f = A[i][c] / A[c][c];
                for (let j = c; j <= n; j++) A[i][j] -= f * A[c][j];
            }
        }
        return A.map((z, i) => z[n] / z[i]);
    }

    // Wählt aus den Zeilen (Gleichungen) so viele unabhängige aus, wie es Unbekannte gibt
    function unabhaengigeZeilen(zeilen, anzahl) {
        const gewaehlt = [];
        const basis = [];
        for (let i = 0; i < zeilen.length && gewaehlt.length < anzahl; i++) {
            const v = zeilen[i].slice();
            for (const b of basis) {
                const p = b.findIndex(x => Math.abs(x) > EPS);
                const f = v[p] / b[p];
                for (let j = 0; j < v.length; j++) v[j] -= f * b[j];
            }
            if (v.some(x => Math.abs(x) > 1e-7)) { basis.push(v); gewaehlt.push(i); }
        }
        return gewaehlt;
    }

    const parallel = (a, b) => {
        const k = a.length === 3
            ? Math.hypot(a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0])
            : Math.abs(a[0] * b[1] - a[1] * b[0]);
        return k < 1e-7;
    };

    // Stäbe je Knoten, Richtung vom Knoten weg (Zug zeigt vom Knoten weg)
    function anschluesse(m, erg) {
        const idx = new Map(m.knoten.map((k, i) => [k.id, i]));
        const liste = m.knoten.map(() => []);
        m.staebe.forEach((st, i) => {
            const a = idx.get(st.a), b = idx.get(st.b);
            const e = erg.richtungen[i];
            liste[a].push({ stab: i, weg: e });
            liste[b].push({ stab: i, weg: e.map(v => -v) });
        });
        return liste;
    }

    // ---------- 1. Nullstab-Regeln ----------
    function nullstabRegeln(m, erg) {
        if (!erg.A || erg.dim !== 2) return [];
        const D = erg.dim;
        const idx = new Map(m.knoten.map((k, i) => [k.id, i]));
        const mitLager = new Set(m.lager.map(l => idx.get(l.k)));
        const last = (k) => [0, 1].map(j => erg.F[D * k + j]);
        const belastet = (k) => Math.hypot(...last(k)) > EPS;
        const an = anschluesse(m, erg);
        const gefunden = new Map();   // stab → { regel, knoten }
        let weiter = true;
        while (weiter) {
            weiter = false;
            for (let k = 0; k < m.knoten.length; k++) {
                if (mitLager.has(k)) continue;
                const aktiv = an[k].filter(a => !gefunden.has(a.stab));
                const setze = (stab, regel) => { if (!gefunden.has(stab)) { gefunden.set(stab, { regel, knoten: k }); weiter = true; } };
                if (!belastet(k) && aktiv.length === 2 && !parallel(aktiv[0].weg, aktiv[1].weg)) {
                    aktiv.forEach(a => setze(a.stab, 1));
                } else if (belastet(k) && aktiv.length === 2) {
                    const f = last(k);
                    const p0 = parallel(aktiv[0].weg, f), p1 = parallel(aktiv[1].weg, f);
                    if (p0 && !p1) setze(aktiv[1].stab, 2);
                    if (p1 && !p0) setze(aktiv[0].stab, 2);
                } else if (!belastet(k) && aktiv.length === 3) {
                    for (let i = 0; i < 3; i++) {
                        const [a, b] = aktiv.filter((_, j) => j !== i);
                        if (parallel(a.weg, b.weg) && !parallel(a.weg, aktiv[i].weg)) setze(aktiv[i].stab, 3);
                    }
                }
            }
        }
        return [...gefunden].map(([stab, g]) => ({ stab, ...g }));
    }

    // ---------- 2. Lagerreaktionen am Gesamtsystem (eben, r = 3) ----------
    function lagerGesamt(m, erg) {
        if (!erg.A || erg.dim !== 2 || erg.r !== 3 || !erg.R) return null;
        const idx = new Map(m.knoten.map((k, i) => [k.id, i]));
        const pos = (k) => [Number(m.knoten[k].x) || 0, Number(m.knoten[k].y) || 0];
        const lagerK = m.lager.map(l => idx.get(l.k));
        // Bezugspunkt: Knoten mit den meisten Lagerreaktionen (dort fallen sie aus der Momentengleichung)
        const zaehl = new Map();
        lagerK.forEach(k => zaehl.set(k, (zaehl.get(k) || 0) + 1));
        const bezug = [...zaehl].sort((a, b) => b[1] - a[1])[0][0];
        const P = pos(bezug);
        const moment = (k, f) => { const p = pos(k); return (p[0] - P[0]) * f[1] - (p[1] - P[1]) * f[0]; };
        const zeilen = [[], [], []], rechts = [0, 0, 0];
        m.lager.forEach((l, j) => {
            const d = erg.lagerRichtung[j];
            zeilen[0].push(d[0]); zeilen[1].push(d[1]); zeilen[2].push(moment(lagerK[j], d));
        });
        const lasten = [];
        for (let k = 0; k < m.knoten.length; k++) {
            const f = [erg.F[2 * k], erg.F[2 * k + 1]];
            if (Math.hypot(...f) < EPS) continue;
            lasten.push({ k, f });
            rechts[0] -= f[0]; rechts[1] -= f[1]; rechts[2] -= moment(k, f);
        }
        // Reihenfolge wie von Hand: erst Moment (oft nur eine Unbekannte), dann Kräfte
        const ordnung = [2, 0, 1];
        const R = loese(ordnung.map(i => zeilen[i]), ordnung.map(i => rechts[i]));
        if (!R) return { ausnahme: true, bezug };
        return {
            bezug,
            gleichungen: ordnung.map(i => ({ art: i === 2 ? 'M' : i === 0 ? 'x' : 'y', koeff: zeilen[i], lastSumme: -rechts[i] })),
            lasten, R,
        };
    }

    // ---------- 3. Knotenschnitt in der richtigen Reihenfolge ----------
    // bekanntR: Lagerreaktionen schon vom Gesamtsystem bekannt?
    function knotenFolge(m, erg, { bekanntR = true, nullRegeln = [] } = {}) {
        if (!erg.A || !erg.S) return null;
        const D = erg.dim, s = erg.s, r = erg.r;
        const wert = new Map();          // Variable (0..s-1 = S, s.. = R) → Wert
        if (bekanntR) erg.R.forEach((v, j) => wert.set(s + j, v));
        nullRegeln.forEach(n => wert.set(n.stab, 0));
        const schritte = [];
        const erledigt = new Set();
        const n = m.knoten.length;
        const varsAm = (k) => {
            const v = [];
            for (let j = 0; j < s + r; j++) {
                for (let d = 0; d < D; d++) if (Math.abs(erg.A[D * k + d][j]) > EPS) { v.push(j); break; }
            }
            return v;
        };
        let fortschritt = true;
        while (fortschritt) {
            fortschritt = false;
            // Kandidaten: Knoten mit 1..D Unbekannten, lösbar; die mit den wenigsten zuerst
            let best = null;
            for (let k = 0; k < n; k++) {
                if (erledigt.has(k)) continue;
                const vars = varsAm(k);
                const offen = vars.filter(j => !wert.has(j));
                if (offen.length === 0) { erledigt.add(k); continue; }
                if (offen.length > D) continue;
                const zeilen = [...Array(D).keys()].map(d => offen.map(j => erg.A[D * k + d][j]));
                const wahl = unabhaengigeZeilen(zeilen, offen.length);
                if (wahl.length < offen.length) continue;
                if (!best || offen.length < best.offen.length) best = { k, vars, offen, wahl };
            }
            if (!best) break;
            const { k, vars, offen, wahl } = best;
            const gleich = [...Array(D).keys()].map(d => {
                const z = D * k + d;
                return { achse: 'xyz'[d], terme: vars.map(j => ({ j, a: erg.A[z][j] })).filter(t => Math.abs(t.a) > EPS), last: erg.F[z] };
            });
            const M = wahl.map(d => offen.map(j => erg.A[D * k + d][j]));
            const b = wahl.map(d => {
                const z = D * k + d;
                let t = -erg.F[z];
                vars.forEach(j => { if (wert.has(j)) t -= erg.A[z][j] * wert.get(j); });
                return t;
            });
            const x = loese(M, b);
            if (!x) break;
            const bekannt = vars.filter(j => wert.has(j)).map(j => ({ j, v: wert.get(j) }));
            offen.forEach((j, i) => wert.set(j, Math.abs(x[i]) < 1e-10 ? 0 : x[i]));
            schritte.push({ knoten: k, gleichungen: gleich, bekannt, ergebnis: offen.map((j, i) => ({ j, v: wert.get(j) })) });
            erledigt.add(k);
            fortschritt = true;
        }
        const offenStaebe = [...Array(s).keys()].filter(i => !wert.has(i));
        const offenR = [...Array(r).keys()].filter(j => !wert.has(s + j));
        return { schritte, offenStaebe, offenR, vollstaendig: !offenStaebe.length && !offenR.length };
    }

    // ---------- 4. Ritterschnitt ----------
    function ritter(m, erg, staebe) {
        if (!erg.A || erg.dim !== 2 || !erg.S) return { fehler: 'Ritterschnitt gibt es hier nur für ebene, gelöste Fachwerke.' };
        if (new Set(staebe).size !== 3) return { fehler: 'Bitte drei verschiedene Stäbe wählen.' };
        const idx = new Map(m.knoten.map((k, i) => [k.id, i]));
        const n = m.knoten.length;
        // Zusammenhang ohne die geschnittenen Stäbe
        const nachbarn = m.knoten.map(() => []);
        m.staebe.forEach((st, i) => {
            if (staebe.includes(i)) return;
            const a = idx.get(st.a), b = idx.get(st.b);
            nachbarn[a].push(b); nachbarn[b].push(a);
        });
        const st0 = m.staebe[staebe[0]];
        const start = idx.get(st0.a);
        const teil = new Set([start]);
        const stapel = [start];
        while (stapel.length) { const k = stapel.pop(); nachbarn[k].forEach(j => { if (!teil.has(j)) { teil.add(j); stapel.push(j); } }); }
        // Jeder geschnittene Stab muss genau einen Knoten im Teil haben
        const ende = staebe.map(i => {
            const st = m.staebe[i];
            const a = idx.get(st.a), b = idx.get(st.b);
            if (teil.has(a) === teil.has(b)) return null;
            return teil.has(a) ? { innen: a, aussen: b } : { innen: b, aussen: a };
        });
        if (ende.some(x => !x)) return { fehler: 'Diese drei Stäbe zerschneiden das Fachwerk nicht in zwei Teile. Für einen Ritterschnitt muss der Schnitt das Fachwerk ganz durchtrennen.' };
        // Der andere Teil muss auch zusammenhängen (sonst mehr als 2 Teile)
        const rest = [...Array(n).keys()].filter(k => !teil.has(k));
        if (!rest.length) return { fehler: 'Der Schnitt trennt nichts ab.' };
        const pos = (k) => [Number(m.knoten[k].x) || 0, Number(m.knoten[k].y) || 0];
        // Kräfte am gewählten Teil: Lasten + Lagerreaktionen
        const aussenKraefte = [];
        for (const k of teil) {
            const f = [erg.F[2 * k], erg.F[2 * k + 1]];
            if (Math.hypot(...f) > EPS) aussenKraefte.push({ art: 'last', k, f });
        }
        m.lager.forEach((l, j) => {
            const k = idx.get(l.k);
            if (teil.has(k)) aussenKraefte.push({ art: 'lager', j, k, f: erg.lagerRichtung[j].slice(0, 2).map(v => v * erg.R[j]) });
        });
        // Zugkraft wirkt am Teil in Richtung vom inneren Knoten zum äußeren
        const linien = ende.map(({ innen, aussen }) => {
            const p = pos(innen), q = pos(aussen);
            const L = Math.hypot(q[0] - p[0], q[1] - p[1]);
            return { p, e: [(q[0] - p[0]) / L, (q[1] - p[1]) / L], innen };
        });
        const schnittpunkt = (l1, l2) => {
            const det = l1.e[0] * (-l2.e[1]) - l1.e[1] * (-l2.e[0]);
            if (Math.abs(det) < 1e-9) return null;
            const dx = l2.p[0] - l1.p[0], dy = l2.p[1] - l1.p[1];
            const t = (dx * (-l2.e[1]) - dy * (-l2.e[0])) / det;
            return [l1.p[0] + t * l1.e[0], l1.p[1] + t * l1.e[1]];
        };
        const momentUm = (P, p, f) => (p[0] - P[0]) * f[1] - (p[1] - P[1]) * f[0];
        // Gemeinsamer Schnittpunkt aller drei → Ausnahmefall
        const p01 = schnittpunkt(linien[0], linien[1]);
        if (p01 && Math.abs(momentUm(p01, linien[2].p, linien[2].e)) < 1e-9) return { fehler: 'Die drei Stäbe schneiden sich in einem Punkt – dann liefert der Ritterschnitt keine Lösung (Ausnahmefall).' };
        if (parallel(linien[0].e, linien[1].e) && parallel(linien[1].e, linien[2].e)) return { fehler: 'Alle drei Stäbe sind parallel – Ritterschnitt nicht möglich.' };

        const ergebnisse = staebe.map((stab, i) => {
            const andere = [0, 1, 2].filter(j => j !== i);
            const P = schnittpunkt(linien[andere[0]], linien[andere[1]]);
            if (P) {
                // ΣM um Ritterpunkt: S_i · h_i + Σ M(äußere) = 0
                const h = momentUm(P, linien[i].p, linien[i].e);
                const mAussen = aussenKraefte.reduce((t, a) => t + momentUm(P, pos(a.k), a.f), 0);
                return { stab, art: 'moment', punkt: P, h, mAussen, S: -mAussen / h };
            }
            // Die beiden anderen sind parallel: Kräfte senkrecht zu ihnen
            const nrm = [-linien[andere[0]].e[1], linien[andere[0]].e[0]];
            const a = linien[i].e[0] * nrm[0] + linien[i].e[1] * nrm[1];
            const fAussen = aussenKraefte.reduce((t, x) => t + x.f[0] * nrm[0] + x.f[1] * nrm[1], 0);
            return { stab, art: 'kraft', richtung: nrm, a, fAussen, S: -fAussen / a };
        });
        return { teil: [...teil], aussenKraefte, ergebnisse };
    }

    const FachwerkHand = { nullstabRegeln, lagerGesamt, knotenFolge, ritter };
    if (typeof module !== 'undefined' && module.exports) module.exports = FachwerkHand;
    else wurzel.FachwerkHand = FachwerkHand;
})(typeof window !== 'undefined' ? window : globalThis);
