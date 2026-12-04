// ============================================================
// Fachwerk — Beispiele und Vorlagen
// ============================================================
// dazu 3D-Beispiele und ein Träger-Baukasten (Pratt, Howe, Warren).
// ============================================================

(function (wurzel) {
    'use strict';

    function ausListen(name, dim, koord, staebe, lager, last) {
        const knoten = koord.map((p, i) => ({ id: 'k' + i, x: p[0], y: p[1], z: dim === 3 ? p[2] : 0 }));
        const lasten = [];
        last.forEach((v, i) => {
            if (!v) return;
            const k = Math.floor(i / dim), j = i % dim;
            let f = lasten.find(x => x.k === 'k' + k);
            if (!f) { f = { id: 'f' + k, k: 'k' + k, F: [0, 0, 0] }; lasten.push(f); }
            f.F[j] = v;
        });
        return {
            name, dim,
            knoten,
            staebe: staebe.map((s, i) => ({ id: 's' + i, a: 'k' + s[0], b: 'k' + s[1] })),
            lager: lager.map((l, i) => ({ id: 'l' + i, k: 'k' + l[0], r: [...l.slice(1, 1 + dim), ...(dim === 2 ? [0] : [])] })),
            lasten,
        };
    }

    // Last als Liste je Knoten: { knotenNr: [Fx, Fy, Fz] }
    function lastVektor(n, dim, je) {
        const v = new Array(n * dim).fill(0);
        Object.entries(je).forEach(([k, F]) => F.forEach((f, j) => { if (j < dim) v[dim * k + j] = f; }));
        return v;
    }

    const allgemein = (x) => ({ ...x, einheitF: 'F', einheitL: 'a' });

    const BEISPIELE = [
        {
            id: 'pratt', gruppe: 'Ebene Träger', name: 'Pratt-Träger', text: '4 Felder, Lasten am Untergurt',
            bau: () => traeger('pratt', 4, 2, 1.5, 10),
        },
        {
            id: 'howe', gruppe: 'Ebene Träger', name: 'Howe-Träger', text: '6 Felder, Diagonalen auf Druck',
            bau: () => traeger('howe', 6, 2, 2, 10),
        },
        {
            id: 'warren', gruppe: 'Ebene Träger', name: 'Warren-Träger', text: '5 Felder, nur Diagonalen',
            bau: () => traeger('warren', 5, 2, 1.5, 10),
        },
        {
            id: 'dreibein', gruppe: '3D', name: 'Dreibein', text: 'Drei Stäbe, Spitze belastet',
            bau: () => ausListen('Dreibein', 3,
                [[2, 0, 0], [-1, 0, 1.732], [-1, 0, -1.732], [0, 3, 0]],
                [[0, 3], [1, 3], [2, 3]],
                [0, 1, 2].flatMap(k => [[k, 1, 0, 0], [k, 0, 1, 0], [k, 0, 0, 1]]),
                lastVektor(4, 3, { 3: [5, -10, 0] })),
        },
        {
            id: 'pyramide', gruppe: '3D', name: 'Pyramide', text: 'Quadratische Grundfläche, 3 + 2 + 1 Lager',
            bau: () => ausListen('Pyramide', 3,
                [[0, 0, 0], [4, 0, 0], [4, 0, 4], [0, 0, 4], [2, 3, 2]],
                [[0, 1], [1, 2], [2, 3], [3, 0], [0, 2], [0, 4], [1, 4], [2, 4], [3, 4]],
                [[0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1], [1, 0, 1, 0], [1, 0, 0, 1], [3, 0, 1, 0]],
                lastVektor(5, 3, { 4: [0, -20, 0] })),
        },
        {
            id: 'kragarm3d', gruppe: '3D', name: 'Raumfachwerk-Kragarm', text: 'Dreieckiger Querschnitt, an der Wand eingespannt',
            bau: () => kragarm3D(4, 1.5),
        },
        {
            id: 'mast', gruppe: '3D', name: 'Gittermast', text: 'Vier Fußpunkte eingespannt – 3-fach statisch unbestimmt',
            bau: () => mast3D(3, 1.2, 2),
        },
        {
            id: 'unbestimmt', gruppe: 'Zum Ausprobieren', name: 'Statisch unbestimmt', text: 'Drei Stäbe an der Decke – Kräfte hängen von EA ab',
            bau: () => {
                const m = ausListen('Drei Stäbe an der Decke', 2,
                    [[-2, 2], [0, 2], [2, 2], [0, 0]],
                    [[0, 3], [1, 3], [2, 3]],
                    [0, 1, 2].flatMap(k => [[k, 1, 0], [k, 0, 1]]),
                    lastVektor(4, 2, { 3: [0, -10] }));
                m.staebe[1].EA = 200000;
                return m;
            },
        },
        {
            id: 'verschieblich', gruppe: 'Zum Ausprobieren', name: 'Verschieblich (Ausnahmefall)', text: 'Abzählkriterium stimmt – trotzdem kein Tragwerk',
            bau: () => ausListen('Ausnahmefall', 2,
                [[0, 0], [2, 0], [4, 0], [1, 1], [3, 1]],
                [[0, 1], [1, 2], [0, 3], [1, 3], [1, 4], [2, 4], [3, 4]],
                [[0, 1, 0], [0, 0, 1], [2, 1, 0]],
                lastVektor(5, 2, { 1: [0, -1] })),
        },
    ];

    function kragarm3D(felder, a) {
        const koord = [], staebe = [], lager = [];
        for (let i = 0; i <= felder; i++) koord.push([i * a, 0, -0.6], [i * a, 0, 0.6], [i * a, 1.2, 0]);
        for (let i = 0; i < felder; i++) {
            const p = 3 * i, q = 3 * (i + 1);
            staebe.push([p, q], [p + 1, q + 1], [p + 2, q + 2]);            // Gurte
            staebe.push([q, q + 1], [q + 1, q + 2], [q + 2, q]);            // Querschnitt
            staebe.push([p, q + 1], [p + 1, q + 2], [p + 2, q]);            // Diagonalen
        }
        [0, 1, 2].forEach(k => lager.push([k, 1, 0, 0], [k, 0, 1, 0], [k, 0, 0, 1]));
        const n = koord.length;
        return ausListen('Raumfachwerk-Kragarm', 3, koord, staebe, lager, lastVektor(n, 3, { [n - 1]: [0, -10, 0], [n - 2]: [0, 0, 3] }));
    }

    function mast3D(geschosse, b, h) {
        const koord = [], staebe = [], lager = [];
        const ecken = [[0, 0], [b, 0], [b, b], [0, b]];
        for (let g = 0; g <= geschosse; g++) ecken.forEach(([x, z]) => koord.push([x, g * h, z]));
        for (let g = 0; g < geschosse; g++) {
            const u = 4 * g, o = 4 * (g + 1);
            for (let e = 0; e < 4; e++) {
                staebe.push([u + e, o + e]);                         // Eckstiele
                staebe.push([o + e, o + (e + 1) % 4]);               // Riegel oben
                staebe.push([u + e, o + (e + 1) % 4]);               // Diagonale je Seite
            }
            staebe.push([o, o + 2]);                                  // Querverband oben
        }
        // Fuß: alle vier Ecken unverschieblich
        [0, 1, 2, 3].forEach(k => lager.push([k, 1, 0, 0], [k, 0, 1, 0], [k, 0, 0, 1]));
        const n = koord.length;
        return ausListen('Gittermast', 3, koord, staebe, lager, lastVektor(n, 3, { [n - 4]: [4, -10, 0], [n - 3]: [0, -10, 0], [n - 2]: [0, -10, 0], [n - 1]: [0, -10, 0] }));
    }

    // ---------- Träger-Baukasten ----------
    // art: pratt | howe | warren; felder n; feldlaenge a; hoehe h; last F je Untergurtknoten
    function traeger(art, n, a, h, F) {
        n = Math.max(1, Math.min(30, Math.round(n)));
        const koord = [], staebe = [];
        const last = {};
        if (art === 'warren') {
            for (let i = 0; i <= n; i++) koord.push([i * a, 0]);
            for (let i = 0; i < n; i++) koord.push([(i + 0.5) * a, h]);
            const o = (i) => n + 1 + i;
            for (let i = 0; i < n; i++) staebe.push([i, i + 1], [i, o(i)], [o(i), i + 1]);
            for (let i = 0; i < n - 1; i++) staebe.push([o(i), o(i + 1)]);
            for (let i = 1; i < n; i++) last[i] = [0, -F];
        } else {
            for (let i = 0; i <= n; i++) koord.push([i * a, 0]);
            for (let i = 0; i <= n; i++) koord.push([i * a, h]);
            const o = (i) => n + 1 + i;
            for (let i = 0; i < n; i++) staebe.push([i, i + 1], [o(i), o(i + 1)]);
            for (let i = 0; i <= n; i++) staebe.push([i, o(i)]);
            for (let i = 0; i < n; i++) {
                const links = (i + 0.5) < n / 2;
                // Pratt: Diagonalen fallen zur Mitte hin (Zug), Howe umgekehrt (Druck)
                const pratt = art === 'pratt';
                if (links === pratt) staebe.push([o(i), i + 1]); else staebe.push([i, o(i + 1)]);
            }
            for (let i = 1; i < n; i++) last[i] = [0, -F];
        }
        const name = { pratt: 'Pratt-Träger', howe: 'Howe-Träger', warren: 'Warren-Träger' }[art] + ` (${n} Felder)`;
        return ausListen(name, 2, koord, staebe, [[0, 1, 0], [0, 0, 1], [n, 0, 1]], lastVektor(koord.length, 2, last));
    }

    const FachwerkBeispiele = { BEISPIELE, traeger, ausListen };
    if (typeof module !== 'undefined' && module.exports) module.exports = FachwerkBeispiele;
    else wurzel.FachwerkBeispiele = FachwerkBeispiele;
})(typeof window !== 'undefined' ? window : globalThis);
