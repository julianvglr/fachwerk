// ============================================================
// Fachwerk — Editor (2D-Zeichenfläche, 3D-Ansicht, Seitenleiste)
// ============================================================
// dreidimensional, robust gegen Eingabefehler, grafisch eingeben.
// Gerechnet wird in loeser.js (window.Fachwerk), Beispiele in beispiele.js.
//
// Modell: { name, dim, EA, einheitF, einheitL, nummerAb, raster,
//           knoten: [{id,x,y,z}], staebe: [{id,a,b,EA?}],
//           lager: [{id,k,r:[x,y,z]}], lasten: [{id,k,F:[x,y,z]}] }
// 2D = zwei Einträge. Nummern sind die Positionen in den Listen.
//
// 2D: eigene Umrechnung Welt → Bildschirmpixel (y nach oben).
// 3D: three.js, y nach oben; neue Knoten landen auf der Arbeitsebene.
// ============================================================

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const FW = window.Fachwerk;
const BSP = window.FachwerkBeispiele;
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const SPEICHER = 'fachwerk-aktuell';

// ---------- Zustand ----------
function leer(dim = 2) {
    return { name: '', dim, EA: 100000, einheitF: 'kN', einheitL: 'm', nummerAb: 0, raster: 0.5, knoten: [], staebe: [], lager: [], lasten: [] };
}
let m = leer();
let erg = null;
let auswahl = null;            // { art: 'knoten' | 'stab', id }
let werkzeug = 'auswahl';
let stabStart = null;          // { p: [x,y,z], k: id | null }
let gespeichertId = null;
let tab = 'ergebnis';
let anzeige = { werte: true, nummern: true, verformung: false, ueberhoehung: 1, figur: true };
let ebene = { art: 'xy', wert: 0 };
const rueck = [], vor = [];

const neueId = (p) => p + Math.random().toString(36).slice(2, 8);
const knoten = (id) => m.knoten.find(k => k.id === id);
const kIndex = (id) => m.knoten.findIndex(k => k.id === id);
// (Knoten römisch I, II, …, Stäbe ab 1, Lagerreaktionen A₁, A₂, B₂ …)
const nr = (i) => i + (m.nummerAb ? 1 : 0);
function roemisch(n) {
    if (n <= 0 || n >= 4000) return String(n);
    const t = [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']];
    let s = '';
    for (const [w, z] of t) while (n >= w) { s += z; n -= w; }
    return s;
}
const kNr = (i) => (m.nummerAb === 2 ? roemisch(i + 1) : nr(i));
const knotenNr = (id) => { const i = kIndex(id); return i < 0 ? '?' : kNr(i); };
const TIEF = '₀₁₂₃₄₅₆₇₈₉';
const tief = (n) => String(n).split('').map(c => TIEF[c] || c).join('');
function rName(j) {
    if (m.nummerAb !== 2) return 'R' + nr(j);
    const knotenFolge = [...new Set(m.lager.map(l => l.k))];
    const l = m.lager[j];
    if (!l) return 'R' + nr(j);
    const kpos = knotenFolge.indexOf(l.k);
    const buchstabe = kpos < 26 ? String.fromCharCode(65 + kpos) : 'R' + kpos;
    const r = l.r.map(Number);
    const L = Math.hypot(...r) || 1;
    const achse = r.findIndex(v => Math.abs(Math.abs(v / L) - 1) < 1e-9);
    const amKnoten = m.lager.filter(x => x.k === l.k);
    const eindeutig = achse >= 0 && amKnoten.filter(x => { const q = x.r.map(Number); const Lq = Math.hypot(...q) || 1; return Math.abs(Math.abs(q[achse] / Lq) - 1) < 1e-9; }).length === 1;
    return buchstabe + tief(eindeutig ? achse + 1 : amKnoten.indexOf(l) + 1);
}
const sName = (i) => 'S' + (m.nummerAb === 2 ? tief(nr(i)) : nr(i));
const pos3 = (k) => [Number(k.x) || 0, Number(k.y) || 0, Number(k.z) || 0];
const ACHSEN = () => (m.dim === 3 ? ['x', 'y', 'z'] : ['x', 'y']);
const uFaktor = () => ({ m: 1000, cm: 10, mm: 1 }[m.einheitL] || 1);   // Verschiebung immer in mm

function fmt(v, st = 4) {
    if (v === null || v === undefined || !Number.isFinite(v)) return '–';
    if (Math.abs(v) < 1e-12) return '0';
    const t = Number(v.toPrecision(st));
    const s = Math.abs(t) >= 1e-4 && Math.abs(t) < 1e7 ? String(t) : t.toExponential(st - 1);
    return s.replace('.', ',').replace('-', '−');
}
const kraft = (v) => fmt(v) + ' ' + m.einheitF;

// Zahlen aus Feldern: Komma, π, Wurzeln, sin/cos in Grad
function zahlLesen(text) {
    let s = String(text ?? '').trim().toLowerCase().replace(/,/g, '.').replace(/−/g, '-').replace(/π/g, 'pi').replace(/√/g, 'sqrt').replace(/\^/g, '**');
    if (!s) return NaN;
    if (/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/.test(s)) return Number(s);
    if (!/^[\d\s.+\-*/()e]*$/.test(s.replace(/sqrt|wurzel|sin|cos|tan|pi/g, ''))) return NaN;
    try {
        const g = (f) => (d) => f(d * Math.PI / 180);
        const v = Function('sqrt', 'wurzel', 'sin', 'cos', 'tan', 'pi', `"use strict"; return (${s});`)(Math.sqrt, Math.sqrt, g(Math.sin), g(Math.cos), g(Math.tan), Math.PI);
        return typeof v === 'number' && Number.isFinite(v) ? v : NaN;
    } catch { return NaN; }
}
const einrasten = (v) => (m.raster > 0 ? Number((Math.round(v / m.raster) * m.raster).toFixed(10)) : Number(v.toFixed(3)));

// ---------- Rückgängig ----------
function merken() {
    rueck.push(JSON.stringify(m));
    if (rueck.length > 150) rueck.shift();
    vor.length = 0;
    knoepfeZeigen();
}
function rueckgaengig() {
    if (!rueck.length) return;
    vor.push(JSON.stringify(m));
    m = JSON.parse(rueck.pop());
    nachWechsel();
}
function wiederholen() {
    if (!vor.length) return;
    rueck.push(JSON.stringify(m));
    m = JSON.parse(vor.pop());
    nachWechsel();
}
function nachWechsel() {
    if (auswahl && !(auswahl.art === 'knoten' ? knoten(auswahl.id) : m.staebe.find(s => s.id === auswahl.id))) auswahl = null;
    stabStart = null;
    dimZeigen();
    werkzeugeZeigen();
    geaendert();
}
function knoepfeZeigen() { $('rueckBtn').disabled = !rueck.length; $('vorBtn').disabled = !vor.length; }

// ---------- Rechnen und alles neu zeigen ----------
function rechnen() {
    try { erg = FW.rechne({ ...m, nummerAb: m.nummerAb }); }
    catch (err) { erg = { status: 'fehler', fehler: [{ text: 'Interner Fehler: ' + err.message }], hinweise: [], dim: m.dim }; }
}
function lokalSpeichern() {
    try { localStorage.setItem(SPEICHER, JSON.stringify({ m, gespeichertId, anzeige, ebene, tab })); } catch { /* voll */ }
}
// teile: welche Bereiche der Seite neu gebaut werden (Eingabefelder, in denen
// gerade getippt wird, bleiben stehen)
function geaendert({ inspektor = true, tabNeu = true } = {}) {
    rechnen();
    lokalSpeichern();
    zeichnen();
    statusZeigen();
    if (inspektor) inspektorZeigen(); else inspektorErgebnis();
    // Reiter mit Textfeldern nur neu bauen, wenn nicht gerade darin getippt wird
    if (tabNeu || tab === 'ergebnis' || tab === 'rechenweg') tabZeigen();
    knoepfeZeigen();
    titelZeigen();
}

// ---------- Bearbeiten ----------
function knotenBei(p) {
    return m.knoten.find(k => Math.hypot(k.x - p[0], k.y - p[1], (k.z || 0) - (p[2] || 0)) < 1e-9);
}
function knotenAn(f) {
    if (f.k && knoten(f.k)) return f.k;
    const da = knotenBei(f.p);
    if (da) return da.id;
    const k = { id: neueId('k'), x: f.p[0], y: f.p[1], z: m.dim === 3 ? (f.p[2] || 0) : 0 };
    m.knoten.push(k);
    return k.id;
}
function stabZiehen(von, bis) {
    const gleich = (von.k && von.k === bis.k) || (!von.k && !bis.k && Math.hypot(...von.p.map((v, i) => v - (bis.p[i] || 0))) < 1e-9);
    if (gleich) return null;
    merken();
    const a = knotenAn(von), b = knotenAn(bis);
    if (a === b) { rueck.pop(); return null; }
    if (m.staebe.some(s => (s.a === a && s.b === b) || (s.a === b && s.b === a))) { toast('Diesen Stab gibt es schon.'); geaendert(); return b; }
    const s = { id: neueId('s'), a, b };
    m.staebe.push(s);
    auswahl = { art: 'stab', id: s.id };
    geaendert();
    return b;
}
function stabTippen(f) {
    if (!stabStart) { stabStart = f; zeichnen(); tippZeigen(); return; }
    const gleich = (stabStart.k && stabStart.k === f.k) || Math.hypot(...stabStart.p.map((v, i) => v - (f.p[i] || 0))) < 1e-9;
    if (gleich) { stabStart = null; zeichnen(); tippZeigen(); return; }
    const b = stabZiehen(stabStart, f);
    stabStart = b ? { p: pos3(knoten(b)), k: b } : null;
    zeichnen(); tippZeigen();
}
function knotenSetzen(p) {
    const da = knotenBei(p);
    if (da) { auswahl = { art: 'knoten', id: da.id }; inspektorZeigen(); zeichnen(); return; }
    merken();
    const k = { id: neueId('k'), x: p[0], y: p[1], z: m.dim === 3 ? (p[2] || 0) : 0 };
    m.knoten.push(k);
    auswahl = { art: 'knoten', id: k.id };
    geaendert();
}
function knotenLoeschen(id) {
    merken();
    m.knoten = m.knoten.filter(k => k.id !== id);
    m.staebe = m.staebe.filter(s => s.a !== id && s.b !== id);
    m.lager = m.lager.filter(l => l.k !== id);
    m.lasten = m.lasten.filter(f => f.k !== id);
    if (auswahl?.id === id) auswahl = null;
    if (stabStart?.k === id) stabStart = null;
    geaendert();
}
function stabLoeschen(id) {
    merken();
    m.staebe = m.staebe.filter(s => s.id !== id);
    if (auswahl?.id === id) auswahl = null;
    geaendert();
}

// Lager-Vorlagen
const LAGER2D = [
    { name: 'Festlager', r: [[1, 0, 0], [0, 1, 0]] },
    { name: 'Loslager ↕', r: [[0, 1, 0]] },
    { name: 'Loslager ↔', r: [[1, 0, 0]] },
];
const LAGER3D = [
    { name: 'Fest (x, y, z)', r: [[1, 0, 0], [0, 1, 0], [0, 0, 1]] },
    { name: 'y und z', r: [[0, 1, 0], [0, 0, 1]] },
    { name: 'x und y', r: [[1, 0, 0], [0, 1, 0]] },
    { name: 'Nur y', r: [[0, 1, 0]] },
];
const lagerVon = (kid) => m.lager.filter(l => l.k === kid);
function lagerSetzen(kid, richtungen) {
    merken();
    const erste = m.lager.findIndex(l => l.k === kid);
    const neu = richtungen.map(r => ({ id: neueId('l'), k: kid, r: [...r] }));
    m.lager = m.lager.filter(l => l.k !== kid);
    m.lager.splice(erste < 0 ? m.lager.length : Math.min(erste, m.lager.length), 0, ...neu);
    geaendert();
}
function lagerWeiter(kid) {
    const vorlagen = m.dim === 3 ? LAGER3D : LAGER2D;
    const jetzt = lagerVon(kid).map(l => l.r.slice(0, 3).map(Number).join(',')).join('|');
    const i = vorlagen.findIndex(v => v.r.map(r => r.join(',')).join('|') === jetzt);
    auswahl = { art: 'knoten', id: kid };
    if (!lagerVon(kid).length) lagerSetzen(kid, vorlagen[0].r);
    else if (i < 0 || i === vorlagen.length - 1) lagerSetzen(kid, []);
    else lagerSetzen(kid, vorlagen[i + 1].r);
}
function lastTippen(kid, richtung) {
    auswahl = { art: 'knoten', id: kid };
    const da = m.lasten.find(f => f.k === kid);
    if (da && !richtung) { zeichnen(); inspektorZeigen(); return; }
    merken();
    if (richtung) {
        const betrag = da ? Math.hypot(...da.F) || 10 : 10;
        const F = richtung.map(v => Number((v * betrag).toFixed(6)));
        if (da) da.F = F; else m.lasten.push({ id: neueId('f'), k: kid, F });
    } else m.lasten.push({ id: neueId('f'), k: kid, F: [0, -10, 0] });
    geaendert();
}

// ============================================================
// 2D-Zeichenfläche
// ============================================================
const svg = $('bild');
let ansicht = { cx: 2, cy: 1, z: 60 };      // Weltmitte und Pixel je Längeneinheit
let flaecheGroesse = [600, 400];
let vorschau = null;                         // { von:[x,y], bis:[x,y] } oder { last: kid, richtung }
let fang = null;                             // Fangpunkt unter dem Mauszeiger

function groesseMessen() {
    const r = svg.getBoundingClientRect();
    flaecheGroesse = [r.width || 600, r.height || 400];
    return flaecheGroesse;
}
const w2s = (x, y) => [flaecheGroesse[0] / 2 + (x - ansicht.cx) * ansicht.z, flaecheGroesse[1] / 2 - (y - ansicht.cy) * ansicht.z];
const s2w = (px, py) => [ansicht.cx + (px - flaecheGroesse[0] / 2) / ansicht.z, ansicht.cy - (py - flaecheGroesse[1] / 2) / ansicht.z];
function evPunkt(ev, el = svg) { const r = el.getBoundingClientRect(); return [ev.clientX - r.left, ev.clientY - r.top]; }

function einpassen2D() {
    const [W, H] = groesseMessen();
    if (!m.knoten.length) { ansicht = { cx: 3, cy: 1.5, z: Math.min(W / 8, 80) }; return; }
    const xs = m.knoten.map(k => k.x), ys = m.knoten.map(k => k.y);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const rand = 80;
    const zx = (x1 - x0) > 1e-9 ? (W - 2 * rand) / (x1 - x0) : Infinity;
    const zy = (y1 - y0) > 1e-9 ? (H - 2 * rand) / (y1 - y0) : Infinity;
    let z = Math.min(zx, zy);
    if (!Number.isFinite(z)) z = 60;
    ansicht = { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, z: Math.max(4, Math.min(600, z)) };
}

function pfeil(x1, y1, x2, y2, cls) {
    const dx = x2 - x1, dy = y2 - y1, L = Math.hypot(dx, dy) || 1, ux = dx / L, uy = dy / L;
    const s = 10, b = 5;
    const bx = x2 - ux * s, by = y2 - uy * s;
    return `<line class="fw-pfeil ${cls}" x1="${x1}" y1="${y1}" x2="${bx}" y2="${by}"/>` +
        `<polygon class="fw-pfeilspitze ${cls}" points="${x2},${y2} ${bx - uy * b},${by + ux * b} ${bx + uy * b},${by - ux * b}"/>`;
}

// Farbe/Stärke eines Stabes nach seiner Kraft
function stabStil(i) {
    if (!erg?.S) return { farbe: 'var(--text)', breite: 3, art: 'roh' };
    const S = erg.S[i];
    if (erg.nullstaebe.includes(i)) return { farbe: 'var(--text-muted)', breite: 2, art: 'null' };
    const t = erg.maxS > 0 ? Math.abs(S) / erg.maxS : 0;
    const basis = S > 0 ? 'var(--zug)' : 'var(--druck)';
    return { farbe: `color-mix(in srgb, ${basis} ${Math.round(45 + 55 * t)}%, var(--text-muted))`, breite: 2.5 + 4.5 * t, art: S > 0 ? 'zug' : 'druck', t };
}

function lagerSymbol2D(k, liste) {
    const [sx, sy] = w2s(k.x, k.y);
    const rs = liste.map(l => { const v = [Number(l.r[0]) || 0, Number(l.r[1]) || 0]; const L = Math.hypot(...v) || 1; return [v[0] / L, v[1] / L]; });
    const fest = rs.length >= 2 && rs.some((a, i) => rs.some((b, j) => j > i && Math.abs(a[0] * b[1] - a[1] * b[0]) > 1e-6));
    const d = fest ? [0, 1] : rs[0];
    const ux = -d[0], uy = d[1];            // Bildschirmrichtung Knoten → Lager
    const px = -uy, py = ux;
    const h = 20, w = 12, r0 = 6;
    const ax = sx + ux * r0, ay = sy + uy * r0;
    const cx = sx + ux * h, cy = sy + uy * h;
    let s = `<g data-lager="${k.id}"><polygon class="fw-lagersym" points="${ax},${ay} ${cx + px * w},${cy + py * w} ${cx - px * w},${cy - py * w}"/>`;
    if (fest) {
        const ex = 16;
        s += `<line class="fw-lagerlinie" x1="${cx + px * ex}" y1="${cy + py * ex}" x2="${cx - px * ex}" y2="${cy - py * ex}"/>`;
        for (let i = -3; i <= 3; i++) {
            const bx = cx + px * i * 5, by = cy + py * i * 5;
            s += `<line class="fw-schraffur" x1="${bx}" y1="${by}" x2="${bx + ux * 6 - px * 5}" y2="${by + uy * 6 - py * 5}"/>`;
        }
    } else {
        // Loslager: zwei Rollen zwischen Dreieck und Linie
        const rr = 3, lx = cx + ux * (2 * rr + 1), ly = cy + uy * (2 * rr + 1), ex = 15;
        for (const o of [-6, 6]) s += `<circle class="fw-rolle" cx="${cx + ux * rr + px * o}" cy="${cy + uy * rr + py * o}" r="${rr}"/>`;
        s += `<line class="fw-lagerlinie" x1="${lx + px * ex}" y1="${ly + py * ex}" x2="${lx - px * ex}" y2="${ly - py * ex}"/>`;
    }
    return s + `<circle cx="${sx + ux * 13}" cy="${sy + uy * 13}" r="16" fill="transparent"/></g>`;
}

// Verschobene Lage der Knoten (Verformung oder Verschiebungsfigur)
function verschobenePositionen(art) {
    if (!erg) return null;
    const groesse = erg.groesse || 1;
    let u = null, faktor = 1;
    if (art === 'figur' && erg.status === 'verschieblich' && erg.figur) {
        u = erg.figur;
        const mx = Math.max(...u.map(v => Math.hypot(...v)), 1e-12);
        faktor = 0.18 * groesse / mx;
    } else if (art === 'verformung' && erg.u) {
        u = erg.u;
        const mx = Math.max(...u.map(v => Math.hypot(...v)), 0);
        if (mx < 1e-15) return null;
        faktor = 0.08 * groesse / mx * anzeige.ueberhoehung;
    }
    if (!u) return null;
    return { pos: m.knoten.map((k, i) => pos3(k).map((v, j) => v + (u[i]?.[j] || 0) * faktor)), faktor };
}

function zeichnen2D() {
    const [W, H] = groesseMessen();
    const z = ansicht.z;
    let h = '';
    // Raster
    const [wx0, wy1] = s2w(0, 0), [wx1, wy0] = s2w(W, H);
    let haupt = 1;
    while (haupt * z < 36) haupt *= haupt.toString().startsWith('1') ? 5 : 2;
    while (haupt * z > 300) haupt /= haupt.toString().startsWith('5') ? 5 : 2;
    const fein = m.raster > 0 && m.raster * z >= 9 && m.raster < haupt ? m.raster : 0;
    const linien = (schritt, cls) => {
        let s = '';
        for (let x = Math.ceil(wx0 / schritt) * schritt; x <= wx1; x += schritt) { const [px] = w2s(x, 0); s += `<line class="fw-raster ${cls}" x1="${px}" y1="0" x2="${px}" y2="${H}"/>`; }
        for (let y = Math.ceil(wy0 / schritt) * schritt; y <= wy1; y += schritt) { const [, py] = w2s(0, y); s += `<line class="fw-raster ${cls}" x1="0" y1="${py}" x2="${W}" y2="${py}"/>`; }
        return s;
    };
    if (fein && (wx1 - wx0) / fein < 400) h += `<g opacity=".45">${linien(fein, '')}</g>`;
    if ((wx1 - wx0) / haupt < 400) h += linien(haupt, 'haupt');
    const [ox, oy] = w2s(0, 0);
    h += `<line class="fw-achse" x1="${ox}" y1="0" x2="${ox}" y2="${H}"/><line class="fw-achse" x1="0" y1="${oy}" x2="${W}" y2="${oy}"/>`;
    h += `<text class="fw-stabnr" x="${W - 14}" y="${oy - 6}">x</text><text class="fw-stabnr" x="${ox + 6}" y="52">y</text>`;
    const problemKnoten = new Set((erg?.fehler || []).flatMap(f => f.knoten || []));
    const problemStaebe = new Set((erg?.fehler || []).flatMap(f => f.stab || []));

    // Verschiebungsfigur / Verformung
    const figurLinien = (lage, cls) => m.staebe.map(st => {
        const a = kIndex(st.a), b = kIndex(st.b);
        if (a < 0 || b < 0) return '';
        const [x1, y1] = w2s(lage[a][0], lage[a][1]), [x2, y2] = w2s(lage[b][0], lage[b][1]);
        return `<line class="${cls}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`;
    }).join('');
    if (anzeige.figur) { const f = verschobenePositionen('figur'); if (f) h += figurLinien(f.pos, 'fw-figur'); }
    if (anzeige.verformung) { const f = verschobenePositionen('verformung'); if (f) h += figurLinien(f.pos, 'fw-verformt'); }

    // Stäbe
    let texte = '';
    m.staebe.forEach((st, i) => {
        const a = knoten(st.a), b = knoten(st.b);
        if (!a || !b) return;
        const [x1, y1] = w2s(a.x, a.y), [x2, y2] = w2s(b.x, b.y);
        const stil = stabStil(i);
        const gew = auswahl?.art === 'stab' && auswahl.id === st.id;
        if (gew) h += `<line class="fw-gewaehlt" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`;
        const farbe = problemStaebe.has(i) ? 'var(--ctp-red)' : stil.farbe;
        h += `<g data-stab="${st.id}"><line class="fw-treffer" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>` +
            `<line class="fw-stab" style="stroke:${farbe};stroke-width:${stil.breite}px" ${stil.art === 'null' ? 'stroke-dasharray="7 5"' : ''} x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/></g>`;
        const L = Math.hypot(x2 - x1, y2 - y1);
        if (L < 24) return;
        let nx = -(y2 - y1) / L, ny = (x2 - x1) / L;
        if (ny > 0 || (Math.abs(ny) < 1e-9 && nx < 0)) { nx = -nx; ny = -ny; }   // Wert nach oben/rechts
        const mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
        if (anzeige.nummern) texte += `<text class="fw-stabnr" text-anchor="middle" dominant-baseline="middle" x="${mx - nx * 11}" y="${my - ny * 11}">${nr(i)}</text>`;
        if (anzeige.werte && erg?.S && L > 40) {
            const art = stil.art === 'null' ? 'null' : stil.art;
            texte += `<text class="fw-wert ${art}" text-anchor="middle" dominant-baseline="middle" x="${mx + nx * 13}" y="${my + ny * 13}">${fmt(erg.S[i], 3)}</text>`;
        }
    });

    // Lager
    const lagerJeKnoten = new Map();
    m.lager.forEach(l => { if (!lagerJeKnoten.has(l.k)) lagerJeKnoten.set(l.k, []); lagerJeKnoten.get(l.k).push(l); });
    lagerJeKnoten.forEach((liste, kid) => { const k = knoten(kid); if (k && liste.some(l => Math.hypot(Number(l.r[0]) || 0, Number(l.r[1]) || 0) > 1e-12)) h += lagerSymbol2D(k, liste.filter(l => Math.hypot(Number(l.r[0]) || 0, Number(l.r[1]) || 0) > 1e-12)); });

    // Lagerreaktionen (Ergebnis)
    if (anzeige.werte && erg?.R) {
        m.lager.forEach((l, j) => {
            const k = knoten(l.k), R = erg.R[j];
            if (!k || !R) return;
            const d = erg.lagerRichtung[j];
            const vx = d[0] * Math.sign(R), vy = d[1] * Math.sign(R);
            const [sx, sy] = w2s(k.x, k.y);
            const tx = sx - vx * 8, ty = sy + vy * 8, ax = sx - vx * 58, ay = sy + vy * 58;
            h += pfeil(ax, ay, tx, ty, 'lager');
            texte += `<text class="fw-wert lager" text-anchor="middle" dominant-baseline="middle" x="${ax - vx * 4 + (Math.abs(vy) > 0.5 ? 26 : 0)}" y="${ay + vy * 10}">${fmt(Math.abs(R), 3)}</text>`;
        });
    }

    // Lasten
    m.lasten.forEach(f => {
        const k = knoten(f.k);
        if (!k) return;
        const F = [Number(f.F[0]) || 0, Number(f.F[1]) || 0];
        const b = Math.hypot(...F);
        if (b < 1e-12) return;
        const vx = F[0] / b, vy = F[1] / b;
        const [sx, sy] = w2s(k.x, k.y);
        const tx = sx - vx * 8, ty = sy + vy * 8, ax = sx - vx * 64, ay = sy + vy * 64;
        h += `<g data-last="${f.id}"><line x1="${ax}" y1="${ay}" x2="${tx}" y2="${ty}" class="fw-treffer"/>${pfeil(ax, ay, tx, ty, 'last')}</g>`;
        texte += `<text class="fw-wert last" text-anchor="middle" dominant-baseline="middle" x="${ax - vx * 12}" y="${ay + vy * 12}">${fmt(b, 3)}</text>`;
    });

    // Vorschau Last-Richtung
    if (vorschau?.last) {
        const k = knoten(vorschau.last);
        if (k) {
            const [sx, sy] = w2s(k.x, k.y);
            const [vx, vy] = vorschau.richtung;
            h += `<g opacity=".7">${pfeil(sx - vx * 64, sy + vy * 64, sx - vx * 8, sy + vy * 8, 'last')}</g>`;
        }
    }

    // Knoten
    m.knoten.forEach((k, i) => {
        const [sx, sy] = w2s(k.x, k.y);
        const cls = ['fw-knoten'];
        if (auswahl?.art === 'knoten' && auswahl.id === k.id) cls.push('gewaehlt');
        if (stabStart?.k === k.id) cls.push('start');
        if (problemKnoten.has(i) || (erg?.status === 'verschieblich' && anzeige.figur && erg.bewegt?.includes(i))) cls.push('problem');
        h += `<circle class="${cls.join(' ')}" data-knoten="${k.id}" cx="${sx}" cy="${sy}" r="6"/>`;
        if (anzeige.nummern) texte += `<text class="fw-knotennr" x="${sx + 8}" y="${sy - 8}">${kNr(i)}</text>`;
    });

    // Stab-Vorschau, Startpunkt ohne Knoten, Fangpunkt
    if (stabStart && !stabStart.k) { const [sx, sy] = w2s(stabStart.p[0], stabStart.p[1]); h += `<circle class="fw-knoten start" cx="${sx}" cy="${sy}" r="5"/>`; }
    if (vorschau?.von) {
        const [x1, y1] = w2s(vorschau.von[0], vorschau.von[1]), [x2, y2] = w2s(vorschau.bis[0], vorschau.bis[1]);
        h += `<line class="fw-vorschau" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`;
        const L = Math.hypot(vorschau.bis[0] - vorschau.von[0], vorschau.bis[1] - vorschau.von[1]);
        texte += `<text class="fw-wert" style="fill:var(--accent)" x="${x2 + 12}" y="${y2 + 18}">${fmt(L, 3)} ${m.einheitL}</text>`;
    } else if (stabStart && fang && werkzeug === 'stab') {
        const [x1, y1] = w2s(stabStart.p[0], stabStart.p[1]), [x2, y2] = w2s(fang.p[0], fang.p[1]);
        h += `<line class="fw-vorschau" opacity=".55" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`;
    }
    if (fang && (werkzeug === 'knoten' || werkzeug === 'stab')) {
        const [x, y] = w2s(fang.p[0], fang.p[1]);
        h += `<circle class="fw-fang" cx="${x}" cy="${y}" r="${fang.k ? 10 : 5}"/>`;
        if (!fang.k) texte += `<text class="fw-stabnr" x="${x + 9}" y="${y + 16}">(${fmt(fang.p[0], 4)} | ${fmt(fang.p[1], 4)})</text>`;
    }
    svg.innerHTML = h + texte;
}

// ---------- 2D: Zeiger ----------
const zeiger = new Map();
let geste = null;

function trefferKnoten2D(px, py, ausser) {
    let best = null, bd = 16;
    m.knoten.forEach(k => {
        if (k.id === ausser) return;
        const [sx, sy] = w2s(k.x, k.y);
        const d = Math.hypot(sx - px, sy - py);
        if (d < bd) { bd = d; best = k; }
    });
    return best ? { k: best, d: bd } : null;
}
function fangPunkt2D(px, py, ausser) {
    const t = trefferKnoten2D(px, py, ausser);
    if (t) return { p: pos3(t.k), k: t.k.id };
    const w = s2w(px, py);
    return { p: [einrasten(w[0]), einrasten(w[1]), 0], k: null };
}

svg.addEventListener('pointerdown', (ev) => {
    if (ev.button === 2) return;
    svg.setPointerCapture(ev.pointerId);
    zeiger.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    if (zeiger.size === 2) {
        if (geste?.gemerkt) { m = JSON.parse(geste.vorher); rueck.pop(); rechnen(); }
        vorschau = null;
        const [p, q] = [...zeiger.values()];
        geste = { art: 'zoom', abstand: Math.hypot(p.x - q.x, p.y - q.y), mitte: [(p.x + q.x) / 2, (p.y + q.y) / 2], ansicht: { ...ansicht } };
        zeichnen2D();
        return;
    }
    if (zeiger.size > 2) return;
    const [px, py] = evPunkt(ev);
    const lastEl = ev.target.closest('[data-last]'), lagerEl = ev.target.closest('[data-lager]'), stabEl = ev.target.closest('[data-stab]');
    let t = trefferKnoten2D(px, py);
    if (t && (lastEl || lagerEl) && t.d > 8) t = null;
    const start = {
        x: ev.clientX, y: ev.clientY, px, py, bewegt: false, ansicht: { ...ansicht },
        k: t?.k.id || null, stab: !t && stabEl ? stabEl.dataset.stab : null,
        last: !t && lastEl ? lastEl.dataset.last : null, lager: !t && lagerEl ? lagerEl.dataset.lager : null,
    };
    if (werkzeug === 'auswahl') geste = start.k ? { ...start, art: 'knotenZiehen', vorher: JSON.stringify(m) } : { ...start, art: 'tippen' };
    else if (werkzeug === 'stab') geste = { ...start, art: 'stab', von: stabStart || fangPunkt2D(px, py) };
    else if (werkzeug === 'last' && start.k) geste = { ...start, art: 'lastZiehen' };
    else geste = { ...start, art: 'tippen' };
});

svg.addEventListener('pointermove', (ev) => {
    const [px, py] = evPunkt(ev);
    if (!zeiger.has(ev.pointerId)) {
        // Maus ohne Taste: Fangpunkt zeigen
        if (ev.pointerType === 'mouse' && (werkzeug === 'knoten' || werkzeug === 'stab')) { fang = fangPunkt2D(px, py); zeichnen2D(); }
        return;
    }
    zeiger.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    if (!geste) return;
    if (geste.art === 'zoom') {
        if (zeiger.size < 2) return;
        const [p, q] = [...zeiger.values()];
        const ab = Math.hypot(p.x - q.x, p.y - q.y), mitte = [(p.x + q.x) / 2, (p.y + q.y) / 2];
        const r = svg.getBoundingClientRect(), a = geste.ansicht;
        const zNeu = Math.max(4, Math.min(600, a.z * ab / geste.abstand));
        const alt = [geste.mitte[0] - r.left, geste.mitte[1] - r.top];
        const welt = [a.cx + (alt[0] - flaecheGroesse[0] / 2) / a.z, a.cy - (alt[1] - flaecheGroesse[1] / 2) / a.z];
        const neu = [mitte[0] - r.left, mitte[1] - r.top];
        ansicht = { z: zNeu, cx: welt[0] - (neu[0] - flaecheGroesse[0] / 2) / zNeu, cy: welt[1] + (neu[1] - flaecheGroesse[1] / 2) / zNeu };
        zeichnen2D();
        return;
    }
    if (Math.hypot(ev.clientX - geste.x, ev.clientY - geste.y) > 6) geste.bewegt = true;
    if (!geste.bewegt) return;
    if (geste.art === 'knotenZiehen') {
        const k = knoten(geste.k);
        const w = s2w(px, py);
        if (!geste.gemerkt) { rueck.push(geste.vorher); vor.length = 0; geste.gemerkt = true; }
        k.x = einrasten(w[0]); k.y = einrasten(w[1]);
        rechnen(); zeichnen2D();
    } else if (geste.art === 'stab') {
        fang = fangPunkt2D(px, py);
        vorschau = { von: geste.von.p, bis: fang.p };
        zeichnen2D();
    } else if (geste.art === 'lastZiehen') {
        const k = knoten(geste.k);
        const [sx, sy] = w2s(k.x, k.y);
        // Pfeil zeigt vom Zeiger zum Knoten → Kraftrichtung = Knoten − Zeiger
        let w = Math.atan2(-(sy - py), sx - px);
        w = Math.round(w / (Math.PI / 12)) * (Math.PI / 12);
        vorschau = { last: k.id, richtung: [Math.cos(w), Math.sin(w)] };
        zeichnen2D();
    } else {
        const a = geste.ansicht;
        ansicht = { ...a, cx: a.cx - (ev.clientX - geste.x) / a.z, cy: a.cy + (ev.clientY - geste.y) / a.z };
        zeichnen2D();
    }
});

function zeigerEnde(ev) {
    if (!zeiger.has(ev.pointerId)) return;
    zeiger.delete(ev.pointerId);
    if (!geste) return;
    if (geste.art === 'zoom') { if (zeiger.size === 0) geste = null; return; }
    const g = geste;
    geste = null;
    const v = vorschau;
    vorschau = null;
    if (ev.type === 'pointercancel') { zeichnen2D(); return; }
    const [px, py] = evPunkt(ev);

    if (g.art === 'knotenZiehen') {
        if (g.bewegt) { auswahl = { art: 'knoten', id: g.k }; geaendert(); }
        else { auswahl = { art: 'knoten', id: g.k }; zeichnen2D(); inspektorZeigen(); tabZeigen(); }
        return;
    }
    if (g.art === 'stab') {
        if (g.bewegt) {
            const b = stabZiehen(g.von, fangPunkt2D(px, py));
            stabStart = null;
            if (!b) zeichnen2D();
        } else stabTippen(fangPunkt2D(px, py));
        tippZeigen();
        return;
    }
    if (g.art === 'lastZiehen') {
        if (g.bewegt && v?.richtung) lastTippen(g.k, [v.richtung[0], v.richtung[1], 0]);
        else lastTippen(g.k);
        return;
    }
    if (g.bewegt) return;   // war Schieben
    tippen2D(g, px, py);
}
function tippen2D(g, px, py) {
    const kid = g.k || (g.lager ? g.lager : null) || (g.last ? m.lasten.find(f => f.id === g.last)?.k : null);
    switch (werkzeug) {
        case 'auswahl':
            if (g.stab) auswahl = { art: 'stab', id: g.stab };
            else if (kid) auswahl = { art: 'knoten', id: kid };
            else auswahl = null;
            zeichnen2D(); inspektorZeigen(); tabZeigen();
            break;
        case 'knoten':
            if (g.k) { auswahl = { art: 'knoten', id: g.k }; zeichnen2D(); inspektorZeigen(); }
            else { const w = s2w(px, py); knotenSetzen([einrasten(w[0]), einrasten(w[1]), 0]); }
            break;
        case 'lager':
            if (kid) lagerWeiter(kid);
            break;
        case 'last':
            if (kid) lastTippen(kid);
            break;
        case 'loeschen':
            if (g.last) { merken(); m.lasten = m.lasten.filter(f => f.id !== g.last); geaendert(); }
            else if (g.lager) lagerSetzen(g.lager, []);
            else if (g.k) knotenLoeschen(g.k);
            else if (g.stab) stabLoeschen(g.stab);
            break;
    }
}
svg.addEventListener('pointerup', zeigerEnde);
svg.addEventListener('pointercancel', zeigerEnde);
svg.addEventListener('pointerleave', (ev) => { if (ev.pointerType === 'mouse' && fang && !zeiger.size) { fang = null; zeichnen2D(); } });
svg.addEventListener('contextmenu', (ev) => ev.preventDefault());

// Mac: Trackpad schieben, Kneifen (ctrlKey) bzw. ⌘/Strg + Rad zoomen; Mausrad zoomt
svg.addEventListener('wheel', (ev) => {
    ev.preventDefault();
    const [px, py] = evPunkt(ev);
    const mausrad = ev.deltaMode === 1 || (Math.abs(ev.deltaY) >= 50 && Number.isInteger(ev.deltaY) && ev.deltaX === 0);
    if (ev.ctrlKey || ev.metaKey || mausrad) {
        const f = Math.exp(-ev.deltaY * (mausrad ? 0.0015 : 0.01));
        const welt = s2w(px, py);
        const zNeu = Math.max(4, Math.min(600, ansicht.z * f));
        ansicht = { z: zNeu, cx: welt[0] - (px - flaecheGroesse[0] / 2) / zNeu, cy: welt[1] + (py - flaecheGroesse[1] / 2) / zNeu };
    } else {
        ansicht = { ...ansicht, cx: ansicht.cx + ev.deltaX / ansicht.z, cy: ansicht.cy - ev.deltaY / ansicht.z };
    }
    zeichnen2D();
}, { passive: false });

// ============================================================
// 3D-Ansicht
// ============================================================
let drei = null;
const leinwand = $('leinwand');

function farbe(name) {
    const v = getComputedStyle(document.body).getPropertyValue(name).trim();
    try { return new THREE.Color(v || '#888'); } catch { return new THREE.Color('#888'); }
}

function dreiStarten() {
    if (drei) return drei;
    const renderer = new THREE.WebGLRenderer({ canvas: leinwand, antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    const szene = new THREE.Scene();
    const kamera = new THREE.PerspectiveCamera(40, 1, 0.01, 2000);
    kamera.position.set(7, 6, 10);
    szene.add(kamera);
    szene.add(new THREE.AmbientLight(0xffffff, 1.6));
    const licht = new THREE.DirectionalLight(0xffffff, 1.8);
    licht.position.set(2, 4, 3);
    kamera.add(licht);
    const steuerung = new OrbitControls(kamera, leinwand);
    steuerung.enableDamping = false;
    steuerung.addEventListener('change', () => render3D());
    const gruppe = new THREE.Group();
    szene.add(gruppe);
    drei = { renderer, szene, kamera, steuerung, gruppe, etiketten: [], zylinder: new THREE.CylinderGeometry(1, 1, 1, 12), kugel: new THREE.SphereGeometry(1, 16, 12), kegel: new THREE.ConeGeometry(1, 1, 12) };
    groesse3D();
    return drei;
}
function groesse3D() {
    if (!drei) return;
    const r = $('flaeche').getBoundingClientRect();
    drei.renderer.setSize(r.width, r.height, false);
    drei.kamera.aspect = r.width / Math.max(r.height, 1);
    drei.kamera.updateProjectionMatrix();
}
function modellMitte() {
    if (!m.knoten.length) return { c: new THREE.Vector3(1.5, 1, 0), R: 4 };
    const b = new THREE.Box3();
    m.knoten.forEach(k => b.expandByPoint(new THREE.Vector3(...pos3(k))));
    const c = b.getCenter(new THREE.Vector3());
    return { c, R: Math.max(b.getSize(new THREE.Vector3()).length() / 2, 1) };
}
function einpassen3D() {
    const d = dreiStarten();
    const { c, R } = modellMitte();
    const richtung = d.kamera.position.clone().sub(d.steuerung.target);
    if (richtung.length() < 1e-9) richtung.set(0.7, 0.55, 1);
    richtung.normalize();
    d.kamera.position.copy(c).add(richtung.multiplyScalar(R * 3.2));
    d.kamera.near = R / 200; d.kamera.far = R * 200;
    d.kamera.updateProjectionMatrix();
    d.steuerung.target.copy(c);
    d.steuerung.update();
}

function zeichnen3D() {
    const d = dreiStarten();
    const g = d.gruppe;
    g.children.slice().forEach(o => { g.remove(o); if (o.material && !o.material.geteilt) o.material.dispose?.(); if (o.geometry && o.eigeneGeometrie) o.geometry.dispose(); });
    d.etiketten = [];
    const { c, R } = modellMitte();
    const rb = R * 0.008;
    const C = { text: farbe('--text'), muted: farbe('--text-muted'), zug: farbe('--ctp-red'), druck: farbe('--ctp-blue'), lager: farbe('--ctp-green'), last: farbe('--ctp-peach'), akzent: farbe('--accent'), rot: farbe('--ctp-red'), mauve: farbe('--ctp-mauve'), teal: farbe('--ctp-teal'), rand: farbe('--border-strong') };
    const mat = (farbe) => new THREE.MeshLambertMaterial({ color: farbe });
    const zyl = (a, b, r, material) => {
        const va = new THREE.Vector3(...a), vb = new THREE.Vector3(...b);
        const dir = vb.clone().sub(va), L = dir.length();
        if (L < 1e-12) return null;
        const o = new THREE.Mesh(d.zylinder, material);
        o.scale.set(r, L, r);
        o.position.copy(va).add(vb).multiplyScalar(0.5);
        o.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
        g.add(o);
        return o;
    };
    const pfeil3 = (ziel, richtung, laenge, farbe) => {
        const dir = new THREE.Vector3(...richtung).normalize();
        const start = new THREE.Vector3(...ziel).sub(dir.clone().multiplyScalar(laenge + rb * 3));
        const a = new THREE.ArrowHelper(dir, start, laenge, farbe, laenge * 0.28, laenge * 0.14);
        a.line.material.linewidth = 2;
        g.add(a);
        return start;
    };

    // Arbeitsebene als Gitter
    const schritt = m.raster > 0 ? m.raster : 1;
    let groesse = Math.max(6, Math.ceil(R * 3));
    let teilung = Math.round(groesse / schritt);
    if (teilung > 120) { teilung = 120; groesse = teilung * schritt; }
    const gitter = new THREE.GridHelper(groesse, teilung, C.rand, C.rand);
    gitter.material.transparent = true; gitter.material.opacity = (werkzeug === 'knoten' || werkzeug === 'stab') ? 0.55 : 0.28;
    const rund = (v) => Math.round(v / schritt) * schritt;
    if (ebene.art === 'xz') gitter.position.set(rund(c.x), ebene.wert, rund(c.z));
    else if (ebene.art === 'xy') { gitter.rotation.x = Math.PI / 2; gitter.position.set(rund(c.x), rund(c.y), ebene.wert); }
    else { gitter.rotation.z = Math.PI / 2; gitter.position.set(ebene.wert, rund(c.y), rund(c.z)); }
    g.add(gitter);

    // Achsen am Ursprung
    const al = Math.max(1, R * 0.35);
    [[1, 0, 0, 'x', C.rot], [0, 1, 0, 'y', C.lager], [0, 0, 1, 'z', farbe('--ctp-blue')]].forEach(([x, y, z, n, f]) => {
        const geo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0), new THREE.Vector3(x * al, y * al, z * al)]);
        const l = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: f, transparent: true, opacity: 0.7 }));
        l.eigeneGeometrie = true;
        g.add(l);
        d.etiketten.push({ v: new THREE.Vector3(x * al * 1.08, y * al * 1.08, z * al * 1.08), text: n, cls: 'achse' });
    });

    const problemKnoten = new Set((erg?.fehler || []).flatMap(f => f.knoten || []));
    const problemStaebe = new Set((erg?.fehler || []).flatMap(f => f.stab || []));

    // Figur / Verformung
    const figur = (lage, farbe) => {
        const pkt = [];
        m.staebe.forEach(st => { const a = kIndex(st.a), b = kIndex(st.b); if (a >= 0 && b >= 0) pkt.push(new THREE.Vector3(...lage[a]), new THREE.Vector3(...lage[b])); });
        const geo = new THREE.BufferGeometry().setFromPoints(pkt);
        const l = new THREE.LineSegments(geo, new THREE.LineDashedMaterial({ color: farbe, dashSize: R * 0.04, gapSize: R * 0.03 }));
        l.computeLineDistances();
        l.eigeneGeometrie = true;
        g.add(l);
    };
    if (anzeige.figur) { const f = verschobenePositionen('figur'); if (f) figur(f.pos, C.mauve); }
    if (anzeige.verformung) { const f = verschobenePositionen('verformung'); if (f) figur(f.pos, C.teal); }

    // Stäbe
    m.staebe.forEach((st, i) => {
        const a = knoten(st.a), b = knoten(st.b);
        if (!a || !b) return;
        let f = C.text, r = rb, art = 'roh';
        if (erg?.S) {
            const S = erg.S[i];
            if (erg.nullstaebe.includes(i)) { f = C.muted; r = rb * 0.7; art = 'null'; }
            else {
                const t = erg.maxS > 0 ? Math.abs(S) / erg.maxS : 0;
                f = C.muted.clone().lerp(S > 0 ? C.zug : C.druck, 0.45 + 0.55 * t);
                r = rb * (0.9 + 1.8 * t);
                art = S > 0 ? 'zug' : 'druck';
            }
        }
        if (problemStaebe.has(i)) f = C.rot;
        if (auswahl?.art === 'stab' && auswahl.id === st.id) { f = C.akzent; r = Math.max(r, rb * 1.6); }
        zyl(pos3(a), pos3(b), r, mat(f));
        const mitte = new THREE.Vector3(...pos3(a)).add(new THREE.Vector3(...pos3(b))).multiplyScalar(0.5);
        if (anzeige.werte && erg?.S) d.etiketten.push({ v: mitte, text: fmt(erg.S[i], 3), cls: art, versatz: anzeige.nummern ? -9 : 0 });
        if (anzeige.nummern) d.etiketten.push({ v: mitte, text: String(nr(i)), cls: 'snr', versatz: anzeige.werte && erg?.S ? 9 : 0 });
    });

    // Knoten
    m.knoten.forEach((k, i) => {
        let f = C.text, r = rb * 2.4;
        if (problemKnoten.has(i) || (erg?.status === 'verschieblich' && anzeige.figur && erg.bewegt?.includes(i))) f = C.rot;
        if (stabStart?.k === k.id) { f = C.akzent; r = rb * 3.4; }
        if (auswahl?.art === 'knoten' && auswahl.id === k.id) { f = C.akzent; r = rb * 3.4; }
        const o = new THREE.Mesh(d.kugel, mat(f));
        o.scale.setScalar(r);
        o.position.set(...pos3(k));
        g.add(o);
        if (anzeige.nummern) d.etiketten.push({ v: o.position.clone(), text: String(kNr(i)), cls: 'knr' });
    });
    if (stabStart && !stabStart.k) { const o = new THREE.Mesh(d.kugel, mat(C.akzent)); o.scale.setScalar(rb * 3); o.position.set(...stabStart.p); g.add(o); }

    // Lager: Kegel je Reaktionsrichtung, Spitze am Knoten
    const kh = rb * 9;
    m.lager.forEach((l, j) => {
        const k = knoten(l.k);
        if (!k) return;
        const v = new THREE.Vector3(...[0, 1, 2].map(i => Number(l.r[i]) || 0));
        if (v.length() < 1e-12) return;
        v.normalize();
        const o = new THREE.Mesh(d.kegel, mat(C.lager));
        o.scale.set(kh * 0.45, kh, kh * 0.45);
        o.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), v);
        o.position.set(...pos3(k)).sub(v.clone().multiplyScalar(kh / 2 + rb * 2));
        g.add(o);
        if (anzeige.werte && erg?.R && erg.R[j]) {
            const R = erg.R[j], dir = erg.lagerRichtung[j].map(x => x * Math.sign(R));
            while (dir.length < 3) dir.push(0);
            const start = pfeil3(pos3(k), dir, kh * 2.2, C.lager);
            d.etiketten.push({ v: start, text: fmt(Math.abs(R), 3), cls: 'lager' });
        }
    });

    // Lasten
    m.lasten.forEach(f => {
        const k = knoten(f.k);
        if (!k) return;
        const F = [0, 1, 2].map(i => Number(f.F[i]) || 0);
        if (m.dim === 2) F[2] = 0;
        const b = Math.hypot(...F);
        if (b < 1e-12) return;
        const start = pfeil3(pos3(k), F, R * 0.3, C.last);
        d.etiketten.push({ v: start, text: fmt(b, 3), cls: 'last' });
    });

    render3D();
}

function render3D() {
    if (!drei || m.dim !== 3) return;
    const d = drei;
    d.renderer.render(d.szene, d.kamera);
    const r = leinwand.getBoundingClientRect();
    const html = d.etiketten.map(e => {
        const p = e.v.clone().project(d.kamera);
        if (p.z > 1 || p.z < -1) return '';
        const x = (p.x + 1) / 2 * r.width, y = (1 - p.y) / 2 * r.height + (e.versatz || 0);
        if (x < -40 || y < -20 || x > r.width + 40 || y > r.height + 20) return '';
        return `<span class="${e.cls}" style="left:${x.toFixed(1)}px;top:${y.toFixed(1)}px">${esc(e.text)}</span>`;
    }).join('');
    $('etiketten').innerHTML = html;
}

// Bildschirmpunkt eines Weltpunkts (für das Antippen)
function aufSchirm(p) {
    const v = new THREE.Vector3(...p).project(drei.kamera);
    const r = leinwand.getBoundingClientRect();
    return [(v.x + 1) / 2 * r.width, (1 - v.y) / 2 * r.height, v.z];
}
function treffer3D(px, py) {
    let best = null, bd = 18;
    m.knoten.forEach(k => {
        const [x, y, z] = aufSchirm(pos3(k));
        if (z > 1) return;
        const dd = Math.hypot(x - px, y - py);
        if (dd < bd) { bd = dd; best = { art: 'knoten', id: k.id }; }
    });
    if (best) return best;
    bd = 10;
    m.staebe.forEach(st => {
        const a = knoten(st.a), b = knoten(st.b);
        if (!a || !b) return;
        const [x1, y1] = aufSchirm(pos3(a)), [x2, y2] = aufSchirm(pos3(b));
        const dx = x2 - x1, dy = y2 - y1, L2 = dx * dx + dy * dy || 1;
        const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / L2));
        const dd = Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
        if (dd < bd) { bd = dd; best = { art: 'stab', id: st.id }; }
    });
    return best;
}
function ebenenPunkt(px, py) {
    const r = leinwand.getBoundingClientRect();
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(px / r.width * 2 - 1, -(py / r.height) * 2 + 1), drei.kamera);
    const n = ebene.art === 'xy' ? [0, 0, 1] : ebene.art === 'xz' ? [0, 1, 0] : [1, 0, 0];
    const plane = new THREE.Plane(new THREE.Vector3(...n), -ebene.wert);
    const p = new THREE.Vector3();
    if (!ray.ray.intersectPlane(plane, p)) return null;
    const q = [einrasten(p.x), einrasten(p.y), einrasten(p.z)];
    q['xyz'.indexOf(ebene.art === 'xy' ? 'z' : ebene.art === 'xz' ? 'y' : 'x')] = ebene.wert;
    return q;
}
let druck3D = null;
leinwand.addEventListener('pointerdown', (ev) => { druck3D = { x: ev.clientX, y: ev.clientY, knopf: ev.button }; });
leinwand.addEventListener('pointerup', (ev) => {
    if (!druck3D || druck3D.knopf !== 0 || Math.hypot(ev.clientX - druck3D.x, ev.clientY - druck3D.y) > 6) { druck3D = null; return; }
    druck3D = null;
    const [px, py] = evPunkt(ev, leinwand);
    const t = treffer3D(px, py);
    const kid = t?.art === 'knoten' ? t.id : null;
    switch (werkzeug) {
        case 'auswahl':
            auswahl = t; zeichnen3D(); inspektorZeigen(); tabZeigen();
            break;
        case 'knoten': {
            if (kid) { auswahl = t; zeichnen3D(); inspektorZeigen(); break; }
            const p = ebenenPunkt(px, py);
            if (p) knotenSetzen(p);
            break;
        }
        case 'stab': {
            if (kid) stabTippen({ p: pos3(knoten(kid)), k: kid });
            else { const p = ebenenPunkt(px, py); if (p) stabTippen({ p, k: null }); }
            break;
        }
        case 'lager': if (kid) lagerWeiter(kid); break;
        case 'last': if (kid) lastTippen(kid); break;
        case 'loeschen':
            if (kid) knotenLoeschen(kid);
            else if (t?.art === 'stab') stabLoeschen(t.id);
            break;
    }
});

// ============================================================
// Anzeige umschalten
// ============================================================
function zeichnen() {
    if (m.dim === 3) zeichnen3D(); else zeichnen2D();
    legendeZeigen();
}
function einpassen() { if (m.dim === 3) einpassen3D(); else einpassen2D(); }

function dimZeigen() {
    document.querySelectorAll('[data-dim]').forEach(b => b.classList.toggle('an', Number(b.dataset.dim) === m.dim));
    svg.toggleAttribute('hidden', m.dim === 3);   // SVG kennt .hidden nicht
    leinwand.hidden = m.dim !== 3;
    $('etiketten').hidden = m.dim !== 3;
    if (m.dim === 3) { dreiStarten(); groesse3D(); }
}
function dimWechseln(neu) {
    if (neu === m.dim) return;
    if (neu === 2) {
        const zDa = m.knoten.some(k => Math.abs(k.z || 0) > 1e-12) || m.lasten.some(f => Math.abs(f.F[2] || 0) > 1e-12) || m.lager.some(l => Math.abs(l.r[2] || 0) > 1e-12);
        if (zDa && !confirm('Im 2D-Modus fallen alle z-Werte weg (Koordinaten, Lasten, Lager in z-Richtung). Weiter?')) return;
        merken();
        m.knoten.forEach(k => { k.z = 0; });
        m.lasten.forEach(f => { f.F[2] = 0; });
        m.lager = m.lager.filter(l => Math.hypot(Number(l.r[0]) || 0, Number(l.r[1]) || 0) > 1e-12).map(l => ({ ...l, r: [l.r[0], l.r[1], 0] }));
        m.dim = 2;
    } else {
        merken();
        m.dim = 3;
        if (m.knoten.length && m.knoten.every(k => Math.abs(k.z || 0) < 1e-12)) ebene = { art: 'xy', wert: 0 };
    }
    stabStart = null;
    dimZeigen();
    werkzeugeZeigen();
    rechnen();
    einpassen();
    geaendert();
    if (neu === 3 && erg?.status === 'verschieblich') toast('Ebenes Fachwerk in 3D: Knoten brauchen Halt in z – siehe Hinweis rechts.');
}
document.querySelectorAll('[data-dim]').forEach(b => b.addEventListener('click', () => dimWechseln(Number(b.dataset.dim))));

function legendeZeigen() {
    const teile = [];
    if (erg?.S) teile.push(['var(--zug)', 'Zug'], ['var(--druck)', 'Druck'], ['var(--text-muted)', 'Nullstab']);
    if (anzeige.figur && erg?.status === 'verschieblich') teile.push(['var(--ctp-mauve)', 'Verschiebungsfigur']);
    const vf = anzeige.verformung && verschobenePositionen('verformung');
    if (vf) teile.push(['var(--ctp-teal)', `Verformung ×${fmt(vf.faktor, 2)}`]);
    $('legende').innerHTML = teile.map(([f, t]) => `<span><i style="--f:${f}"></i>${esc(t)}</span>`).join('');
}

// ============================================================
// Werkzeugleiste
// ============================================================
const WERKZEUGE = [
    ['auswahl', 'Wählen', '<path d="M6 3.5l12 7.5-5.4 1.2L10 18.5z"/>'],
    ['knoten', 'Knoten', '<circle cx="12" cy="12" r="4.5"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3"/>'],
    ['stab', 'Stab', '<path d="M6.5 17.5l11-11"/><circle cx="5.5" cy="18.5" r="2.2"/><circle cx="18.5" cy="5.5" r="2.2"/>'],
    ['lager', 'Lager', '<circle cx="12" cy="6" r="2"/><path d="M12 8l5.5 9h-11z"/><path d="M4 20h16"/>'],
    ['last', 'Last', '<path d="M12 3v14"/><path d="M7 12.5l5 5 5-5"/><circle cx="12" cy="20.5" r="1.4"/>'],
    ['loeschen', 'Löschen', '<path d="M6 6l12 12M18 6L6 18"/>'],
];
function werkzeugeZeigen() {
    const ebeneHtml = m.dim === 3 ? `<div class="fw-ebene" title="Neue Knoten landen auf dieser Ebene">Ebene
        <select id="ebeneArt"><option value="xy">x-y (z =)</option><option value="xz">x-z (y =)</option><option value="yz">y-z (x =)</option></select>
        <input id="ebeneWert" inputmode="decimal" value="${esc(String(ebene.wert).replace('.', ','))}"></div>` : '';
    $('werkzeuge').innerHTML = WERKZEUGE.map(([w, name, d]) => `<button type="button" data-w="${w}" class="${w === werkzeug ? 'an' : ''}" title="${name} (${WERKZEUGE.findIndex(x => x[0] === w) + 1})">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${d}</svg><span>${name}</span></button>`).join('') + ebeneHtml;
    $('werkzeuge').querySelectorAll('[data-w]').forEach(b => b.addEventListener('click', () => werkzeugWaehlen(b.dataset.w)));
    if (m.dim === 3) {
        $('ebeneArt').value = ebene.art;
        $('ebeneArt').addEventListener('change', (e) => { ebene.art = e.target.value; lokalSpeichern(); zeichnen(); tippZeigen(); });
        $('ebeneWert').addEventListener('input', (e) => { const v = zahlLesen(e.target.value); e.target.classList.toggle('falsch', !Number.isFinite(v)); if (Number.isFinite(v)) { ebene.wert = v; lokalSpeichern(); zeichnen(); } });
    }
}
function werkzeugWaehlen(w) {
    werkzeug = w;
    stabStart = null; vorschau = null; fang = null;
    $('flaeche').dataset.werkzeug = w;
    $('werkzeuge').querySelectorAll('[data-w]').forEach(b => b.classList.toggle('an', b.dataset.w === w));
    tippZeigen();
    zeichnen();
}
function tippZeigen() {
    const r = m.raster > 0 ? `, Raster ${fmt(m.raster)} ${m.einheitL}` : '';
    const e = { xy: `x-y-Ebene bei z = ${fmt(ebene.wert)}`, xz: `x-z-Ebene bei y = ${fmt(ebene.wert)}`, yz: `y-z-Ebene bei x = ${fmt(ebene.wert)}` }[ebene.art];
    const t = m.dim === 3 ? {
        auswahl: 'Ziehen = drehen · Rechtsklick/zwei Finger = schieben · Antippen = auswählen',
        knoten: `Antippen setzt einen Knoten auf die ${e}${r}`,
        stab: stabStart ? 'Nächsten Knoten (oder Punkt auf der Ebene) antippen · gleicher Knoten = fertig' : `Zwei Knoten nacheinander antippen – leere Stelle legt einen Knoten auf der ${e} an`,
        lager: 'Knoten antippen: Fest (x,y,z) → y und z → x und y → nur y → kein Lager',
        last: 'Knoten antippen = Last setzen (dann rechts Werte eintragen)',
        loeschen: 'Knoten oder Stab antippen',
    }[werkzeug] : {
        auswahl: 'Antippen = auswählen · Knoten ziehen = verschieben · leer ziehen = Bild schieben',
        knoten: `Antippen = Knoten setzen${r}`,
        stab: stabStart ? 'Nächsten Punkt antippen (Kette) · gleichen Punkt nochmal = fertig · Esc' : 'Von Punkt zu Punkt ziehen – oder nacheinander antippen',
        lager: 'Knoten antippen: Festlager → Loslager ↕ → Loslager ↔ → kein Lager',
        last: 'Knoten antippen = Last 10 nach unten · vom Knoten wegziehen = Richtung',
        loeschen: 'Knoten, Stab, Last oder Lager antippen',
    }[werkzeug];
    $('tipp').textContent = t || '';
}

// ============================================================
// Seitenleiste: Status
// ============================================================
function statusZeigen() {
    if (!erg) { $('status').innerHTML = ''; return; }
    const e = erg;
    const D = e.dim;
    let punkt = 'var(--ok)', titel = '', text = '';
    const abz = e.n ? `Abzählen: ${D}·k = ${D}·${e.n} = ${e.neq}, s + r = ${e.s} + ${e.r} = ${e.nunk}` : '';
    if (e.status === 'bestimmt') {
        titel = 'Statisch bestimmt – gelöst';
        text = `${abz}. Rang ${e.rang} = ${e.neq}: eindeutig lösbar.`;
    } else if (e.status === 'unbestimmt') {
        punkt = 'var(--ctp-sapphire, var(--info))';
        titel = `${e.statisch}-fach statisch unbestimmt – gelöst`;
        text = `${abz}. Die Kräfte hängen von den Steifigkeiten ab und wurden mit EA gerechnet (Standard ${fmt(m.EA)} ${m.einheitF}, je Stab änderbar).`;
    } else if (e.status === 'verschieblich') {
        punkt = 'var(--ctp-red)';
        const ausnahme = e.abzaehl >= 0;
        titel = ausnahme ? 'Verschieblich – Ausnahmefall' : 'Verschieblich – kein Tragwerk';
        const kn = (e.bewegt || []).map(kNr).join(', ');
        const lf = e.lagerFehlt;
        if (lf) {
            titel = 'Lager reichen nicht';
            const ri = lf.richtung.map((x, j) => (x ? 'xyz'[j] : '')).filter(Boolean).join(' und ');
            const was = lf.anzahl >= (D === 2 ? 3 : 6) ? 'frei bewegen – es gibt noch keine wirksamen Lager' : lf.art === 'verschieben' ? `in ${ri}-Richtung verschieben` : 'drehen';
            text = `${abz}. Die Stäbe sind in Ordnung, aber nichts hält das Fachwerk fest: es lässt sich als Ganzes ${was}.` +
                (D === 2 && lf.art === 'verschieben' && lf.richtung[0] ? ' Meist ist ein Lager ein Loslager ↕, das ein Festlager sein müsste.' : '') +
                (D === 2 && lf.art === 'drehen' && lf.anzahl < 3 ? ' Ein Festlager allein oder Lager, die alle auf einen Punkt zeigen, verhindern das Drehen nicht – an einem zweiten Knoten ein Loslager setzen.' : '');
        } else text = `${abz}. ` + (ausnahme
            ? `Das Abzählkriterium ist erfüllt, aber die Matrix hat nur Rang ${e.rang} < ${e.neq}.`
            : `Es ${-e.abzaehl === 1 ? 'fehlt 1 Stab oder Lager' : `fehlen ${-e.abzaehl} Stäbe oder Lager`} (Rang ${e.rang} < ${e.neq}).`) +
            ` ${kn ? `Die gestrichelte Figur zeigt, wie sich Knoten ${kn} ohne Widerstand bewegen können.` : ''}` +
            (e.lastPasst ? ' Für genau diese Last wäre zufällig Gleichgewicht möglich – stabil ist es trotzdem nicht.' : '');
    } else {
        punkt = 'var(--ctp-red)';
        titel = m.knoten.length ? 'Eingabe prüfen' : 'Leeres Fachwerk';
    }
    let h = `<div class="fw-karte"><div class="fw-status"><span class="fw-status-punkt" style="--f:${punkt}"></span><div><b>${esc(titel)}</b>${text ? `<p>${esc(text)}</p>` : ''}</div></div>`;
    const meldung = (f, art) => {
        const ziel = f.stab?.length ? `stab:${m.staebe[f.stab[0]]?.id}` : f.knoten?.length ? `knoten:${m.knoten[f.knoten[0]]?.id}` : f.lager?.length ? `knoten:${m.lager[f.lager[0]]?.k}` : '';
        return `<div class="fw-meldung ${art}" ${ziel ? `data-ziel="${esc(ziel)}"` : ''}>${esc(f.text)}</div>`;
    };
    (e.fehler || []).forEach(f => { h += meldung(f, 'fehler'); });
    (e.hinweise || []).forEach(f => { h += meldung(f, 'hinweis'); });
    // Ein Knopf, der das fehlende Lager ergänzt: erstes Lager mit nur einer Richtung → Festlager
    if (e.status === 'verschieblich' && e.lagerFehlt && D === 2) {
        const kandidat = [...new Set(m.lager.map(l => l.k))].find(kid => lagerVon(kid).length === 1);
        if (kandidat !== undefined) {
            const kNrText = kNr(m.knoten.findIndex(k => k.id === kandidat));
            h += `<div class="fw-meldung hinweis"><button type="button" class="fw-knopf klein" id="festlagerBtn" data-k="${esc(kandidat)}">Lager an Knoten ${kNrText} zum Festlager machen</button></div>`;
        } else if (!m.lager.length) h += `<div class="fw-meldung hinweis">Noch kein Lager gesetzt: Werkzeug „Lager“ wählen und Knoten antippen (1× = Festlager, 2× = Loslager ↕).</div>`;
    }
    if (e.status === 'verschieblich' && D === 3 && m.knoten.length > 1) {
        const zs = m.knoten.map(k => k.z || 0);
        if (Math.max(...zs) - Math.min(...zs) < 1e-9) h += `<div class="fw-meldung hinweis">Alle Knoten liegen in einer Ebene – ein ebenes Fachwerk kann in 3D aus der Ebene kippen.<br><button type="button" class="fw-knopf klein" id="zHaltenBtn">Alle Knoten in z halten</button></div>`;
    }
    if (e.maxRes !== undefined) h += `<p class="fw-klein">Kontrolle: größter Rest in den Gleichgewichtsbedingungen ${fmt(e.maxRes, 2)} ${m.einheitF} ✓</p>`;
    $('status').innerHTML = h + '</div>';
    $('status').querySelectorAll('[data-ziel]').forEach(el => el.addEventListener('click', () => {
        const [art, id] = el.dataset.ziel.split(':');
        if (!id || id === 'undefined') return;
        auswahl = { art, id };
        zeichnen(); inspektorZeigen(); tabZeigen();
    }));
    $('festlagerBtn')?.addEventListener('click', (ev) => {
        lagerSetzen(ev.currentTarget.dataset.k, LAGER2D[0].r);
    });
    $('zHaltenBtn')?.addEventListener('click', () => {
        merken();
        m.knoten.forEach(k => { if (!m.lager.some(l => l.k === k.id && Math.abs(Number(l.r[2]) || 0) > 1e-12)) m.lager.push({ id: neueId('l'), k: k.id, r: [0, 0, 1] }); });
        geaendert();
    });
}

// ============================================================
// Seitenleiste: ausgewähltes Teil
// ============================================================
// Felder ändern das Modell beim Tippen; die Karte selbst bleibt stehen,
// damit der Cursor nicht springt. Nur der Ergebnisteil wird neu gebaut.
function feld(beschriftung, schluessel, wert, platzhalter = '') {
    return `<label class="fw-feld">${esc(beschriftung)}<input class="fw-eingabe" data-f="${esc(schluessel)}" inputmode="decimal" value="${esc(wert === undefined || wert === null || wert === '' ? '' : String(wert).replace('.', ','))}" placeholder="${esc(platzhalter)}"></label>`;
}
const winkelVon = (r) => Number((Math.atan2(Number(r[1]) || 0, Number(r[0]) || 0) * 180 / Math.PI).toFixed(4));

function inspektorZeigen() {
    const el = $('inspektor');
    if (!auswahl) { el.innerHTML = ''; return; }
    if (auswahl.art === 'knoten') {
        const k = knoten(auswahl.id);
        if (!k) { auswahl = null; el.innerHTML = ''; return; }
        const i = kIndex(k.id);
        const vorlagen = m.dim === 3 ? LAGER3D : LAGER2D;
        const lg = m.lager.map((l, j) => ({ l, j })).filter(x => x.l.k === k.id);
        const ls = m.lasten.filter(f => f.k === k.id);
        let h = `<div class="fw-karte"><div class="fw-karte-kopf"><b>Knoten ${kNr(i)}</b><span>${m.staebe.filter(s => s.a === k.id || s.b === k.id).length} Stäbe</span><button type="button" class="fw-x" id="inspZu" aria-label="Schließen">×</button></div>
            <div class="fw-felder" style="--n:${m.dim}">${feld('x', 'k:x', k.x)}${feld('y', 'k:y', k.y)}${m.dim === 3 ? feld('z', 'k:z', k.z || 0) : ''}</div>
            <div class="fw-unter">Lager</div>
            <div class="fw-knoepfe">${vorlagen.map((v, n) => `<button type="button" class="fw-knopf klein" data-vorlage="${n}">${esc(v.name)}</button>`).join('')}
                ${m.dim === 2 ? '<button type="button" class="fw-knopf klein" data-vorlage="schraeg">Schräg</button>' : '<button type="button" class="fw-knopf klein" data-vorlage="richtung">+ Richtung</button>'}
                ${lg.length ? '<button type="button" class="fw-knopf klein warn" data-vorlage="keins">Kein Lager</button>' : ''}</div>`;
        lg.forEach(({ l, j }) => {
            h += `<div class="fw-posten"><span>${rName(j)}</span>` + (m.dim === 2
                ? `<div class="fw-felder" style="--n:1">${feld('Richtung (Winkel zur x-Achse, °)', `l:${l.id}:w`, winkelVon(l.r))}</div>`
                : `<div class="fw-felder" style="--n:3">${feld('x', `l:${l.id}:0`, l.r[0])}${feld('y', `l:${l.id}:1`, l.r[1])}${feld('z', `l:${l.id}:2`, l.r[2])}</div>`) +
                `<button type="button" class="fw-x" data-lagerweg="${esc(l.id)}" aria-label="Lagerreaktion löschen">×</button></div>`;
        });
        h += `<div class="fw-unter">Last (${esc(m.einheitF)})</div>`;
        ls.forEach(f => {
            h += `<div class="fw-posten"><span>F</span><div class="fw-felder" style="--n:${m.dim}">${feld('Fx', `f:${f.id}:0`, f.F[0])}${feld('Fy', `f:${f.id}:1`, f.F[1])}${m.dim === 3 ? feld('Fz', `f:${f.id}:2`, f.F[2]) : ''}</div><button type="button" class="fw-x" data-lastweg="${esc(f.id)}" aria-label="Last löschen">×</button></div>`;
        });
        h += `<div class="fw-knoepfe"><button type="button" class="fw-knopf klein" id="lastNeu">+ Last</button></div>
            <div id="inspErgebnis"></div>
            <div class="fw-knoepfe"><button type="button" class="fw-knopf klein warn" id="knotenWeg">Knoten löschen</button></div></div>`;
        el.innerHTML = h;
        el.querySelectorAll('[data-vorlage]').forEach(b => b.addEventListener('click', () => {
            const v = b.dataset.vorlage;
            if (v === 'keins') lagerSetzen(k.id, []);
            else if (v === 'schraeg') { merken(); m.lager.push({ id: neueId('l'), k: k.id, r: [Math.cos(Math.PI / 4), Math.sin(Math.PI / 4), 0].map(x => Number(x.toFixed(12))) }); geaendert(); }
            else if (v === 'richtung') { merken(); m.lager.push({ id: neueId('l'), k: k.id, r: [0, 1, 0] }); geaendert(); }
            else lagerSetzen(k.id, vorlagen[Number(v)].r);
        }));
        el.querySelectorAll('[data-lagerweg]').forEach(b => b.addEventListener('click', () => { merken(); m.lager = m.lager.filter(l => l.id !== b.dataset.lagerweg); geaendert(); }));
        el.querySelectorAll('[data-lastweg]').forEach(b => b.addEventListener('click', () => { merken(); m.lasten = m.lasten.filter(f => f.id !== b.dataset.lastweg); geaendert(); }));
        $('lastNeu').addEventListener('click', () => { merken(); m.lasten.push({ id: neueId('f'), k: k.id, F: [0, -10, 0] }); geaendert(); });
        $('knotenWeg').addEventListener('click', () => knotenLoeschen(k.id));
    } else {
        const st = m.staebe.find(s => s.id === auswahl.id);
        if (!st) { auswahl = null; el.innerHTML = ''; return; }
        const i = m.staebe.indexOf(st);
        const opt = (sel) => m.knoten.map((k, j) => `<option value="${esc(k.id)}" ${k.id === sel ? 'selected' : ''}>${kNr(j)}</option>`).join('');
        el.innerHTML = `<div class="fw-karte"><div class="fw-karte-kopf"><b>Stab ${nr(i)}</b><span>Knoten ${knotenNr(st.a)} → ${knotenNr(st.b)}</span><button type="button" class="fw-x" id="inspZu" aria-label="Schließen">×</button></div>
            <div class="fw-felder" style="--n:3">
                <label class="fw-feld">von<select class="fw-eingabe" data-sel="a">${opt(st.a)}</select></label>
                <label class="fw-feld">nach<select class="fw-eingabe" data-sel="b">${opt(st.b)}</select></label>
                ${feld(`EA (${m.einheitF})`, 's:EA', st.EA ?? '', fmt(m.EA).replace('−', '-'))}
            </div>
            <p class="fw-klein">EA leer = Standard aus den Optionen. Wirkt nur bei statisch unbestimmten Fachwerken und auf die Verformung.</p>
            <div id="inspErgebnis"></div>
            <div class="fw-knoepfe"><button type="button" class="fw-knopf klein" id="stabDrehen">Richtung umdrehen</button><button type="button" class="fw-knopf klein warn" id="stabWeg">Stab löschen</button></div></div>`;
        el.querySelectorAll('[data-sel]').forEach(s => s.addEventListener('change', () => {
            const a = s.dataset.sel === 'a' ? s.value : st.a, b = s.dataset.sel === 'b' ? s.value : st.b;
            if (a === b) { toast('Anfang und Ende müssen verschiedene Knoten sein.'); inspektorZeigen(); return; }
            merken(); st[s.dataset.sel] = s.value; geaendert();
        }));
        $('stabDrehen').addEventListener('click', () => { merken(); [st.a, st.b] = [st.b, st.a]; geaendert(); });
        $('stabWeg').addEventListener('click', () => stabLoeschen(st.id));
    }
    $('inspZu').addEventListener('click', () => { auswahl = null; zeichnen(); inspektorZeigen(); tabZeigen(); });
    el.querySelectorAll('input[data-f]').forEach(inp => {
        inp.addEventListener('focus', () => { inp.dataset.gemerkt = ''; });
        inp.addEventListener('input', () => {
            const roh = inp.value.trim();
            const leerErlaubt = inp.dataset.f === 's:EA';
            const v = zahlLesen(roh);
            const ok = Number.isFinite(v) || (leerErlaubt && roh === '');
            inp.classList.toggle('falsch', !ok);
            if (!ok) return;
            if (inp.dataset.gemerkt !== '1') { merken(); inp.dataset.gemerkt = '1'; }
            feldSetzen(inp.dataset.f, roh === '' ? null : v);
            geaendert({ inspektor: false });
        });
    });
    inspektorErgebnis();
}
function feldSetzen(schluessel, v) {
    const [art, id, teil] = schluessel.split(':');
    if (art === 'k') { const k = knoten(auswahl.id); k[id] = v; return; }
    if (art === 's') { const st = m.staebe.find(s => s.id === auswahl.id); if (v === null || !(v > 0)) delete st.EA; else st.EA = v; return; }
    if (art === 'l') {
        const l = m.lager.find(x => x.id === id);
        if (!l) return;
        if (teil === 'w') { const w = v * Math.PI / 180; l.r = [Number(Math.cos(w).toFixed(12)), Number(Math.sin(w).toFixed(12)), 0]; }
        else l.r[Number(teil)] = v;
        return;
    }
    if (art === 'f') { const f = m.lasten.find(x => x.id === id); if (f) f.F[Number(teil)] = v; }
}
function inspektorErgebnis() {
    const el = $('inspErgebnis');
    if (!el || !auswahl) return;
    if (auswahl.art === 'knoten') {
        const i = kIndex(auswahl.id);
        if (i < 0) return;
        let h = '';
        if (erg?.R) m.lager.forEach((l, j) => { if (l.k === auswahl.id) h += `<div class="fw-ergebnis">${rName(j)} = <b>${kraft(erg.R[j])}</b> <span class="fw-klein">(${ACHSEN().map((a, n) => `${a}: ${fmt(erg.R[j] * erg.lagerRichtung[j][n], 3)}`).join(', ')})</span></div>`; });
        if (erg?.u) {
            const u = erg.u[i].map(v => v * uFaktor());
            h += `<div class="fw-ergebnis">Verschiebung: ${ACHSEN().map((a, n) => `u${a} = ${fmt(u[n], 3)}`).join(', ')} mm</div>`;
        }
        el.innerHTML = h ? `<div class="fw-unter">Ergebnis</div>${h}` : '';
    } else {
        const i = m.staebe.findIndex(s => s.id === auswahl.id);
        if (i < 0) return;
        let h = erg?.laengen ? `<div class="fw-ergebnis">Länge ${fmt(erg.laengen[i])} ${m.einheitL}</div>` : '';
        if (erg?.S) {
            const S = erg.S[i];
            const art = erg.nullstaebe.includes(i) ? 'Nullstab' : S > 0 ? 'Zug' : 'Druck';
            h += `<div class="fw-ergebnis">${sName(i)} = <b class="${S > 0 ? 'zug' : S < 0 ? 'druck' : ''}">${kraft(S)}</b> · ${art}</div>`;
            if (erg.u) {
                const st = m.staebe[i], ea = Number(st.EA) > 0 ? Number(st.EA) : m.EA;
                h += `<div class="fw-klein">Längenänderung Δl = S·l/EA = ${fmt(S * erg.laengen[i] / ea * uFaktor(), 3)} mm</div>`;
            }
        }
        el.innerHTML = h ? `<div class="fw-unter">Ergebnis</div>${h}` : '';
    }
}

// ============================================================
// Seitenleiste: Reiter
// ============================================================
document.querySelectorAll('[data-tab]').forEach(b => b.addEventListener('click', () => { tab = b.dataset.tab; lokalSpeichern(); tabZeigen(); }));

function tabZeigen() {
    document.querySelectorAll('[data-tab]').forEach(b => b.classList.toggle('an', b.dataset.tab === tab));
    const el = $('tabInhalt');
    if (tab === 'ergebnis') el.innerHTML = ergebnisHtml();
    else if (tab === 'eingabe') el.innerHTML = eingabeHtml();
    else if (tab === 'rechenweg') el.innerHTML = rechenwegHtml();
    else el.innerHTML = optionenHtml();
    tabVerdrahten();
}

function ergebnisHtml() {
    const e = erg;
    let h = `<div class="fw-karte">
        <label class="fw-haken"><input type="checkbox" data-anz="werte" ${anzeige.werte ? 'checked' : ''}> Werte im Bild</label>
        <label class="fw-haken"><input type="checkbox" data-anz="nummern" ${anzeige.nummern ? 'checked' : ''}> Nummern im Bild</label>
        <label class="fw-haken"><input type="checkbox" data-anz="verformung" ${anzeige.verformung ? 'checked' : ''} ${e?.u ? '' : 'disabled'}> Verformung zeigen</label>
        ${anzeige.verformung && e?.u ? `<div class="fw-regler">Überhöhung<input type="range" min="-1.5" max="1.5" step="0.05" value="${Math.log10(anzeige.ueberhoehung)}" data-anz="ueberhoehung"></div>` : ''}
        ${e?.status === 'verschieblich' ? `<label class="fw-haken"><input type="checkbox" data-anz="figur" ${anzeige.figur ? 'checked' : ''}> Verschiebungsfigur zeigen</label>` : ''}
    </div>`;
    if (!e?.S) return h + `<p class="fw-leer fw-klein">${e?.status === 'verschieblich' ? 'Noch keine Stabkräfte: das Fachwerk ist verschieblich (rote Karte oben sagt, woran es liegt). Sobald der Status grün oder blau ist, stehen hier alle Stab- und Lagerkräfte.' : 'Sobald das Fachwerk vollständig ist, stehen hier die Stabkräfte.'}</p>`;
    const F = m.einheitF;
    // Zusammenfassung
    let maxZ = -1, maxD = -1;
    e.S.forEach((S, i) => { if (S > 0 && (maxZ < 0 || S > e.S[maxZ])) maxZ = i; if (S < 0 && (maxD < 0 || S < e.S[maxD])) maxD = i; });
    h += `<div class="fw-karte"><div class="fw-karte-kopf"><b>Stabkräfte</b><span>Zug positiv, in ${esc(F)}</span></div>
        <p class="fw-klein">${maxZ >= 0 ? `Größter Zug: Stab ${nr(maxZ)} mit ${kraft(e.S[maxZ])}. ` : ''}${maxD >= 0 ? `Größter Druck: Stab ${nr(maxD)} mit ${kraft(e.S[maxD])}. ` : ''}${e.nullstaebe.length ? `Nullstäbe: ${e.nullstaebe.map(nr).join(', ')}.` : 'Keine Nullstäbe.'}</p>
        <div class="fw-scroll"><table class="fw-tabelle"><thead><tr><th>Stab</th><th>Knoten</th><th>l</th><th>S</th><th></th></tr></thead><tbody>` +
        m.staebe.map((st, i) => {
            const S = e.S[i], art = e.nullstaebe.includes(i) ? 'null' : S > 0 ? 'zug' : 'druck';
            return `<tr data-waehle="stab:${esc(st.id)}" class="${auswahl?.id === st.id ? 'gewaehlt' : ''}"><td>${nr(i)}</td><td>${knotenNr(st.a)}–${knotenNr(st.b)}</td><td>${fmt(e.laengen[i], 3)}</td><td class="${art}">${fmt(S)}</td><td class="${art}">${art === 'null' ? '0' : art === 'zug' ? 'Z' : 'D'}</td></tr>`;
        }).join('') + '</tbody></table></div></div>';
    // Lager
    h += `<div class="fw-karte"><div class="fw-karte-kopf"><b>Lagerreaktionen</b><span>positiv in Lagerrichtung</span></div><div class="fw-scroll"><table class="fw-tabelle"><thead><tr><th>R</th><th>Knoten</th><th>Richtung</th><th>Wert</th>${ACHSEN().map(a => `<th>${a}</th>`).join('')}</tr></thead><tbody>` +
        m.lager.map((l, j) => `<tr data-waehle="knoten:${esc(l.k)}"><td>${rName(j)}</td><td>${knotenNr(l.k)}</td><td>${richtungText(e.lagerRichtung[j])}</td><td><b>${fmt(e.R[j])}</b></td>${e.lagerRichtung[j].map(d => `<td>${fmt(e.R[j] * d, 3)}</td>`).join('')}</tr>`).join('') + '</tbody></table></div>';
    // Gesamtgleichgewicht
    const sum = ACHSEN().map((_, n) => m.lasten.reduce((t, f) => t + (Number(f.F[n]) || 0), 0) + m.lager.reduce((t, l, j) => t + e.R[j] * e.lagerRichtung[j][n], 0));
    h += `<p class="fw-klein">Gesamt: ${ACHSEN().map((a, n) => `ΣF${a} = ${fmt(Math.abs(sum[n]) < 1e-9 ? 0 : sum[n], 3)}`).join(', ')} ✓</p></div>`;
    // Parameterstudie: Betrag gewählter Lasten variieren 
    h += studieHtml();
    // Verschiebungen
    if (e.u) {
        h += `<details class="fw-karte"><summary>Knotenverschiebungen (mm)</summary><p class="fw-klein">Mit EA = ${fmt(m.EA)} ${esc(F)} (Standard) und Längen in ${esc(m.einheitL)}.</p><div class="fw-scroll"><table class="fw-tabelle"><thead><tr><th>Knoten</th>${ACHSEN().map(a => `<th>u${a}</th>`).join('')}<th>|u|</th></tr></thead><tbody>` +
            m.knoten.map((k, i) => { const u = e.u[i].map(v => v * uFaktor()); return `<tr data-waehle="knoten:${esc(k.id)}"><td>${kNr(i)}</td>${u.map(v => `<td>${fmt(v, 3)}</td>`).join('')}<td>${fmt(Math.hypot(...u), 3)}</td></tr>`; }).join('') +
            '</tbody></table></div></details>';
    }
    return h;
}
let studie = { lasten: new Set(), von: '0,5', bis: '5', schritte: '10', staebe: '', offen: false };
function studieHtml() {
    if (!m.lasten.length) return '';
    let h = `<details class="fw-karte" ${studie.offen ? 'open' : ''} data-studie-box><summary>Last variieren (Parameterstudie)</summary>
        <p class="fw-klein">Gewählte Lasten bekommen nacheinander den Betrag „von … bis“ (Richtung bleibt).</p>
        <div class="fw-liste-haken">${m.lasten.map(f => `<label class="fw-haken"><input type="checkbox" data-studie-last="${esc(f.id)}" ${studie.lasten.has(f.id) ? 'checked' : ''}> Knoten ${knotenNr(f.k)}: (${f.F.slice(0, m.dim).map(v => fmt(v, 3)).join('; ')})</label>`).join('')}</div>
        <div class="fw-felder" style="--n:3">
            <label class="fw-feld">von<input class="fw-eingabe" data-studie="von" inputmode="decimal" value="${esc(studie.von)}"></label>
            <label class="fw-feld">bis<input class="fw-eingabe" data-studie="bis" inputmode="decimal" value="${esc(studie.bis)}"></label>
            <label class="fw-feld">Schritte<input class="fw-eingabe" data-studie="schritte" inputmode="numeric" value="${esc(studie.schritte)}"></label>
        </div>
        <label class="fw-feld">Diese Stäbe zusätzlich zeigen (z. B. 0, 4, 19)<input class="fw-eingabe" data-studie="staebe" value="${esc(studie.staebe)}"></label>
        <div id="studieTabelle">${studieTabelle()}</div></details>`;
    return h;
}
function studieTabelle() {
    if (!studie.lasten.size) return '<p class="fw-klein">Erst mindestens eine Last ankreuzen.</p>';
    const von = zahlLesen(studie.von), bis = zahlLesen(studie.bis), n = Math.round(zahlLesen(studie.schritte));
    if (![von, bis].every(Number.isFinite) || !(n >= 1 && n <= 200)) return '<p class="fw-klein">von, bis und Schritte (1–200) prüfen.</p>';
    const staebe = studie.staebe.split(/[,;\s]+/).filter(Boolean).map(s => Number(s) - (m.nummerAb ? 1 : 0)).filter(i => Number.isInteger(i) && i >= 0 && i < m.staebe.length);
    const zeilen = [];
    for (let s = 0; s <= n; s++) {
        const w = von + (bis - von) * s / n;
        const kopie = JSON.parse(JSON.stringify(m));
        kopie.lasten.forEach(f => {
            if (!studie.lasten.has(f.id)) return;
            const b = Math.hypot(...f.F.map(Number)) || 1;
            f.F = f.F.map(v => Number(v) / b * w);
        });
        let e;
        try { e = FW.rechne(kopie); } catch { e = null; }
        if (!e?.S) { zeilen.push(`<tr><td>${fmt(w, 3)}</td><td colspan="${2 + staebe.length}">nicht lösbar</td></tr>`); continue; }
        let iz = -1, id = -1;
        e.S.forEach((v, i) => { if (v > 0 && (iz < 0 || v > e.S[iz])) iz = i; if (v < 0 && (id < 0 || v < e.S[id])) id = i; });
        zeilen.push(`<tr><td>${fmt(w, 3)}</td><td class="zug">${iz >= 0 ? `${fmt(e.S[iz], 3)} <span class="fw-klein">(${sName(iz)})</span>` : '–'}</td><td class="druck">${id >= 0 ? `${fmt(e.S[id], 3)} <span class="fw-klein">(${sName(id)})</span>` : '–'}</td>${staebe.map(i => `<td class="${e.S[i] > 0 ? 'zug' : e.S[i] < 0 ? 'druck' : ''}">${fmt(e.S[i], 3)}</td>`).join('')}</tr>`);
    }
    return `<div class="fw-scroll"><table class="fw-tabelle"><thead><tr><th>Betrag</th><th>max. Zug</th><th>max. Druck</th>${staebe.map(i => `<th>${sName(i)}</th>`).join('')}</tr></thead><tbody>${zeilen.join('')}</tbody></table></div>`;
}

function richtungText(d) {
    const ach = ACHSEN();
    const i = d.findIndex(v => Math.abs(Math.abs(v) - 1) < 1e-9);
    if (i >= 0) return (d[i] < 0 ? '−' : '') + ach[i];
    if (m.dim === 2) return fmt(winkelVon(d), 3) + '°';
    return '(' + d.map(v => fmt(v, 2)).join('; ') + ')';
}

function eingabeHtml() {
    const ach = ACHSEN();
    const zelle = (key, v) => `<td><input data-t="${esc(key)}" inputmode="decimal" value="${esc(String(v ?? '').replace('.', ','))}"></td>`;
    const weg = (key) => `<td class="eng"><button type="button" class="fw-x" data-tweg="${esc(key)}" aria-label="Löschen">×</button></td>`;
    let h = `<div class="fw-karte"><div class="fw-karte-kopf"><b>Knoten</b><span>${m.knoten.length} · Koordinaten in ${esc(m.einheitL)}</span></div><div class="fw-scroll"><table class="fw-tabelle"><thead><tr><th>Nr</th>${ach.map(a => `<th>${a}</th>`).join('')}<th></th></tr></thead><tbody>` +
        m.knoten.map((k, i) => `<tr><td>${kNr(i)}</td>${ach.map(a => zelle(`k:${k.id}:${a}`, k[a] ?? 0)).join('')}${weg(`k:${k.id}`)}</tr>`).join('') +
        `</tbody></table></div><div class="fw-knoepfe"><button type="button" class="fw-knopf klein" data-tneu="k">+ Knoten</button></div></div>`;
    h += `<div class="fw-karte"><div class="fw-karte-kopf"><b>Stäbe</b><span>${m.staebe.length} · Anfangs- und Endknoten</span></div><div class="fw-scroll"><table class="fw-tabelle"><thead><tr><th>Nr</th><th>von</th><th>nach</th><th>EA</th><th></th></tr></thead><tbody>` +
        m.staebe.map((s, i) => `<tr><td>${nr(i)}</td>${zelle(`s:${s.id}:a`, knotenNr(s.a))}${zelle(`s:${s.id}:b`, knotenNr(s.b))}<td><input data-t="s:${esc(s.id)}:EA" inputmode="decimal" placeholder="Std." value="${esc(s.EA ?? '')}"></td>${weg(`s:${s.id}`)}</tr>`).join('') +
        `</tbody></table></div><div class="fw-knoepfe"><button type="button" class="fw-knopf klein" data-tneu="s">+ Stab</button></div></div>`;
    h += `<div class="fw-karte"><div class="fw-karte-kopf"><b>Lagerreaktionen</b><span>je Reaktion eine Zeile: Knoten + Richtung</span></div><div class="fw-scroll"><table class="fw-tabelle"><thead><tr><th>Nr</th><th>Knoten</th>${ach.map(a => `<th>${a}</th>`).join('')}<th></th></tr></thead><tbody>` +
        m.lager.map((l, i) => `<tr><td>${rName(i)}</td>${zelle(`l:${l.id}:k`, knotenNr(l.k))}${ach.map((a, n) => zelle(`l:${l.id}:${n}`, l.r[n] ?? 0)).join('')}${weg(`l:${l.id}`)}</tr>`).join('') +
        `</tbody></table></div><div class="fw-knoepfe"><button type="button" class="fw-knopf klein" data-tneu="l">+ Lagerreaktion</button></div></div>`;
    h += `<div class="fw-karte"><div class="fw-karte-kopf"><b>Lasten</b><span>in ${esc(m.einheitF)}, Vorzeichen nach den Achsen</span></div><div class="fw-scroll"><table class="fw-tabelle"><thead><tr><th>Knoten</th>${ach.map(a => `<th>F${a}</th>`).join('')}<th></th></tr></thead><tbody>` +
        m.lasten.map(f => `<tr>${zelle(`f:${f.id}:k`, knotenNr(f.k))}${ach.map((a, n) => zelle(`f:${f.id}:${n}`, f.F[n] ?? 0)).join('')}${weg(`f:${f.id}`)}</tr>`).join('') +
        `</tbody></table></div><div class="fw-knoepfe"><button type="button" class="fw-knopf klein" data-tneu="f">+ Last</button></div></div>`;
    return h + '<p class="fw-klein">In Zahlenfeldern gehen auch Ausdrücke: <code>3/4</code>, <code>sqrt(2)/2</code>, <code>cos(30)</code> (Grad), <code>2*pi</code>.</p>';
}
function knotenAusNr(text) {
    const roh = String(text).trim();
    if (m.nummerAb === 2 && /^[ivxlcdm]+$/i.test(roh)) {
        const i = m.knoten.findIndex((_, j) => roemisch(j + 1) === roh.toUpperCase());
        return i < 0 ? null : m.knoten[i].id;
    }
    const n = Number(roh);
    if (!Number.isInteger(n)) return null;
    return m.knoten[n - (m.nummerAb ? 1 : 0)]?.id || null;
}
function tabellenWert(key, roh) {
    const [art, id, teil] = key.split(':');
    if (art === 'k') { const k = knoten(id); const v = zahlLesen(roh); if (!k || !Number.isFinite(v)) return false; k[teil] = v; return true; }
    if (art === 's') {
        const s = m.staebe.find(x => x.id === id);
        if (!s) return false;
        if (teil === 'EA') { if (roh.trim() === '') { delete s.EA; return true; } const v = zahlLesen(roh); if (!(v > 0)) return false; s.EA = v; return true; }
        const kid = knotenAusNr(roh);
        if (!kid || kid === (teil === 'a' ? s.b : s.a)) return false;
        s[teil] = kid; return true;
    }
    if (art === 'l' || art === 'f') {
        const x = (art === 'l' ? m.lager : m.lasten).find(y => y.id === id);
        if (!x) return false;
        if (teil === 'k') { const kid = knotenAusNr(roh); if (!kid) return false; x.k = kid; return true; }
        const v = zahlLesen(roh);
        if (!Number.isFinite(v)) return false;
        (art === 'l' ? x.r : x.F)[Number(teil)] = v; return true;
    }
    return false;
}

const HAND = window.FachwerkHand;
let rechenwegArt = 'hand';
let ritterWahl = [null, null, null];
const vName = (j) => (j < erg.s ? sName(j) : rName(j - erg.s));
function termText(terme, last) {
    const teile = terme.map(({ j, a, name }) => {
        const b = Math.abs(a);
        return { vz: a < 0 ? '−' : '+', t: (Math.abs(b - 1) < 1e-9 ? '' : fmt(b, 4) + '·') + (name ?? vName(j)) };
    });
    if (Math.abs(last) > 1e-12) teile.push({ vz: last < 0 ? '−' : '+', t: fmt(Math.abs(last), 4) });
    return (teile.map((x, k) => (k === 0 ? (x.vz === '−' ? '−' : '') : ' ' + x.vz + ' ') + x.t).join('') || '0') + ' = 0';
}
function handHtml() {
    const e = erg;
    if (!e.S) return '<p class="fw-klein">Erst wenn das Fachwerk gelöst ist (Status grün), gibt es hier den Rechenweg von Hand.</p>';
    const D = e.dim;
    let h = '';
    let schritt = 1;
    // Nullstäbe
    const regeln = HAND.nullstabRegeln(m, e);
    if (D === 2) {
        h += `<div class="fw-karte"><div class="fw-karte-kopf"><b>${schritt++}. Nullstäbe vorab erkennen</b></div>`;
        if (regeln.length) {
            const text = { 1: 'unbelasteter Knoten, zwei Stäbe nicht in einer Richtung → beide Nullstäbe', 2: 'belasteter Knoten mit zwei Stäben, einer in Lastrichtung → der andere ist Nullstab', 3: 'unbelasteter Knoten mit drei Stäben, zwei in einer Richtung → der dritte ist Nullstab' };
            h += '<div class="fw-gleichung">' + regeln.map(r => `<div><span>${sName(r.stab)} = 0</span>Regel ${r.regel} an Knoten ${kNr(r.knoten)}: ${text[r.regel]}</div>`).join('') + '</div>';
            const sonst = e.nullstaebe.filter(i => !regeln.some(r => r.stab === i));
            if (sonst.length) h += `<p class="fw-klein">Außerdem ergeben sich erst beim Rechnen als Nullstab: ${sonst.map(sName).join(', ')} (abhängig von der Belastung).</p>`;
            h += '<p class="fw-klein">Nullstäbe werden in der Skizze gestrichen – sie fallen aus allen weiteren Gleichungen heraus.</p>';
        } else h += `<p class="fw-klein">Keine der drei Regeln greift.${e.nullstaebe.length ? ` Nullstäbe ergeben sich erst beim Rechnen: ${e.nullstaebe.map(sName).join(', ')}.` : ''}</p>`;
        h += '</div>';
    }
    // Lagerreaktionen am Gesamtsystem
    const lg = HAND.lagerGesamt(m, e);
    if (lg && !lg.ausnahme) {
        h += `<div class="fw-karte"><div class="fw-karte-kopf"><b>${schritt++}. Lagerreaktionen am Gesamtsystem</b></div>
            <p class="fw-klein">Das ganze Fachwerk freischneiden; drei Gleichgewichtsbedingungen. Momente um Knoten ${kNr(lg.bezug)} (gegen den Uhrzeigersinn positiv) – dort greifen die meisten Lagerkräfte an und fallen heraus.</p><div class="fw-gleichung">` +
            lg.gleichungen.map(g => `<div><span>${g.art === 'M' ? `ΣM(${kNr(lg.bezug)})` : g.art === 'x' ? 'ΣFx' : 'ΣFy'}:</span>${esc(termText(g.koeff.map((a, j) => ({ a, name: rName(j) })).filter(x => Math.abs(x.a) > 1e-12), g.lastSumme))}</div>`).join('') +
            `</div><div class="fw-gleichung">${lg.R.map((v, j) => `<div><span>⇒ ${rName(j)}</span>= <b>${kraft(v)}</b></div>`).join('')}</div>
            <p class="fw-klein">Negativ heißt: die Kraft zeigt entgegen der eingezeichneten Richtung.</p></div>`;
    } else if (D === 2 && e.r !== 3) {
        h += `<div class="fw-karte"><div class="fw-karte-kopf"><b>${schritt++}. Lagerreaktionen</b></div><p class="fw-klein">${e.r} Lagerreaktionen – am Gesamtsystem gibt es nur 3 Gleichungen. Die Lagerkräfte kommen deshalb mit aus den Knotengleichungen.</p></div>`;
    }
    // Knotenschnitt in Reihenfolge
    const folge = HAND.knotenFolge(m, e, { bekanntR: !!(lg && !lg.ausnahme), nullRegeln: regeln });
    if (folge) {
        h += `<div class="fw-karte"><div class="fw-karte-kopf"><b>${schritt++}. Knotenschnitt in der richtigen Reihenfolge</b></div>
            <p class="fw-klein">Immer den Knoten freischneiden, an dem höchstens ${D} Stabkräfte unbekannt sind. Stabkräfte als Zug angetragen (vom Knoten weg); die Zahlen vor S sind die Richtungsanteile (cos α, sin α).</p>`;
        folge.schritte.forEach((st, i) => {
            h += `<div class="fw-schritt"><div class="fw-schritt-kopf">Knoten ${kNr(st.knoten)}</div><div class="fw-gleichung">` +
                st.gleichungen.map(g => `<div><span>Σ${g.achse}:</span>${esc(termText(g.terme, g.last))}</div>`).join('') + '</div>' +
                (st.bekannt.length ? `<p class="fw-klein">bekannt: ${st.bekannt.map(b => `${vName(b.j)} = ${fmt(b.v)}`).join(', ')}</p>` : '') +
                `<div class="fw-gleichung">${st.ergebnis.map(r => `<div><span>⇒ ${vName(r.j)}</span>= <b class="${r.j < e.s ? (r.v > 0 ? 'zug' : r.v < 0 ? 'druck' : '') : ''}">${kraft(r.v)}</b>${r.j < e.s ? (r.v > 0 ? ' (Zug)' : r.v < 0 ? ' (Druck)' : ' (Nullstab)') : ''}</div>`).join('')}</div></div>`;
        });
        if (!folge.vollstaendig) {
            h += `<div class="fw-meldung hinweis">Hier bleibt man stecken: an jedem übrigen Knoten sind mehr als ${D} Kräfte unbekannt (offen: ${folge.offenStaebe.map(sName).concat(folge.offenR.map(rName)).join(', ')}). Dann hilft ein Ritterschnitt (unten) – oder man löst alle Knotengleichungen zusammen als Gleichungssystem (Matrix-Weg).</div>`;
        } else h += '<p class="fw-klein">Alle Stabkräfte bestimmt ✓ – übrige Knotengleichungen dienen als Probe.</p>';
        h += '</div>';
    }
    // Ritterschnitt
    if (D === 2) {
        ritterWahl = ritterWahl.map(x => (x !== null && x < m.staebe.length ? x : null));
        const opt = (wahl) => `<option value="">–</option>` + m.staebe.map((_, i) => `<option value="${i}" ${wahl === i ? 'selected' : ''}>${sName(i)}</option>`).join('');
        h += `<div class="fw-karte"><div class="fw-karte-kopf"><b>${schritt++}. Ritterschnitt</b><span>Schnitt durch 3 Stäbe</span></div>
            <p class="fw-klein">Drei Stäbe wählen, die das Fachwerk in zwei Teile trennen. Für jeden Stab: Momente um den Schnittpunkt der beiden anderen (Ritterpunkt).</p>
            <div class="fw-zeile">${[0, 1, 2].map(i => `<select class="fw-eingabe" data-ritter="${i}">${opt(ritterWahl[i])}</select>`).join('')}</div>`;
        if (ritterWahl.every(x => x !== null)) {
            const rt = HAND.ritter(m, e, ritterWahl);
            if (rt.fehler) h += `<div class="fw-meldung fehler">${esc(rt.fehler)}</div>`;
            else {
                const teil = rt.teil.slice().sort((a, b) => a - b);
                h += `<p class="fw-klein">Betrachtet wird der Teil mit den Knoten ${teil.map(kNr).join(', ')}. Daran greifen an: ${rt.aussenKraefte.length ? rt.aussenKraefte.map(a => a.art === 'lager' ? rName(a.j) : `Last an ${kNr(a.k)}`).join(', ') : 'keine äußeren Kräfte'} und die drei Stabkräfte (als Zug).</p><div class="fw-gleichung">`;
                rt.ergebnisse.forEach(r => {
                    if (r.art === 'moment') {
                        const kp = m.knoten.findIndex(k => Math.hypot((Number(k.x) || 0) - r.punkt[0], (Number(k.y) || 0) - r.punkt[1]) < 1e-9);
                        h += `<div><span>ΣM um ${kp >= 0 ? `Knoten ${kNr(kp)}` : `(${fmt(r.punkt[0], 3)}; ${fmt(r.punkt[1], 3)})`}:</span>${esc(termText([{ a: r.h, name: sName(r.stab) }], r.mAussen))}</div><div><span>⇒ ${sName(r.stab)}</span>= <b>${kraft(r.S)}</b></div>`;
                    } else {
                        h += `<div><span>ΣF ⊥ zu den parallelen Stäben:</span>${esc(termText([{ a: r.a, name: sName(r.stab) }], r.fAussen))}</div><div><span>⇒ ${sName(r.stab)}</span>= <b>${kraft(r.S)}</b></div>`;
                    }
                });
                h += '</div><p class="fw-klein">Die Zahl vor S ist der Hebelarm der Stabkraft um den Ritterpunkt; die Zahl dahinter das Moment der äußeren Kräfte am Teil.</p>';
            }
        }
        h += '</div>';
    }
    return h;
}

function rechenwegHtml() {
    const e = erg;
    if (!e || !e.A) return '<p class="fw-klein">Der Rechenweg erscheint, sobald die Eingabe vollständig ist.</p>';
    const umschalter = `<div class="fw-schalter breit" role="tablist">
        <button type="button" data-weg="hand" class="${rechenwegArt === 'hand' ? 'an' : ''}">Von Hand</button>
        <button type="button" data-weg="matrix" class="${rechenwegArt === 'matrix' ? 'an' : ''}">Matrix</button></div>`;
    if (rechenwegArt === 'hand') return umschalter + handHtml();
    return umschalter + matrixHtml();
}

function matrixHtml() {
    const e = erg;
    const D = e.dim, nb = m.nummerAb ? 1 : 0;
    let h = `<div class="fw-karte"><div class="fw-karte-kopf"><b>1. Abzählkriterium</b></div>
        <p class="fw-klein">Je Knoten ${D} Gleichgewichtsbedingungen (${ACHSEN().map(a => 'ΣF' + a + ' = 0').join(', ')}). Unbekannt sind die Stabkräfte S und die Lagerreaktionen R.</p>
        <div class="fw-ergebnis">${D}·k = ${D}·${e.n} = <b>${e.neq}</b> Gleichungen, s + r = ${e.s} + ${e.r} = <b>${e.nunk}</b> Unbekannte</div>
        <p class="fw-klein">${e.abzaehl === 0 ? 'Gleich viele – notwendige Bedingung für statische Bestimmtheit erfüllt. Hinreichend ist erst der volle Rang der Matrix:' : e.abzaehl > 0 ? `${e.abzaehl} Unbekannte zu viel – mindestens ${e.abzaehl}-fach statisch unbestimmt.` : `${-e.abzaehl} Unbekannte zu wenig – verschieblich.`} Rang der Matrix = ${e.rang}${e.rang === e.neq ? ' (voll)' : ` < ${e.neq}`}.</p></div>`;
    h += `<div class="fw-karte"><div class="fw-karte-kopf"><b>2. Stabrichtungen</b><span>e = (Ende − Anfang) / l</span></div><div class="fw-scroll"><table class="fw-tabelle"><thead><tr><th>Stab</th><th>l</th>${ACHSEN().map(a => `<th>e${a}</th>`).join('')}</tr></thead><tbody>` +
        m.staebe.map((s, i) => `<tr><td>${nr(i)}: ${knotenNr(s.a)}→${knotenNr(s.b)}</td><td>${fmt(e.laengen[i])}</td>${e.richtungen[i].map(v => `<td>${fmt(v)}</td>`).join('')}</tr>`).join('') + '</tbody></table></div></div>';
    const gl = FW.gleichungen(e, nb, { S: sName, R: rName });
    h += `<div class="fw-karte"><div class="fw-karte-kopf"><b>3. Gleichgewicht je Knoten</b></div><p class="fw-klein">Am Anfangsknoten zieht ein Zugstab mit +S·e, am Endknoten mit −S·e. Lasten stehen mit ihrem Wert dabei.</p><div class="fw-gleichung fw-scroll">` +
        gl.map(g => `<div><span>K${kNr(g.knoten)} ${g.achse}:</span>${esc(g.text)}</div>`).join('') + '</div></div>';
    if (e.neq <= 60 && e.nunk <= 60) {
        const kopf = [...Array(e.s).keys()].map(sName).concat([...Array(e.r).keys()].map(rName));
        h += `<details class="fw-karte"><summary>4. Matrix A · x = −F</summary><div class="fw-scroll"><table class="fw-matrix"><tr><th></th>${kopf.map(k => `<th>${k}</th>`).join('')}<th>−F</th></tr>` +
            e.A.map((z, i) => `<tr><th>K${kNr(Math.floor(i / D))}${ACHSEN()[i % D]}</th>${z.map(v => `<td class="${Math.abs(v) < 1e-12 ? 'n' : ''}">${Math.abs(v) < 1e-12 ? '0' : fmt(v, 3)}</td>`).join('')}<td class="f">${fmt(-e.F[i], 3)}</td></tr>`).join('') +
            '</table></div></details>';
    } else h += '<p class="fw-klein">Die Matrix ist zu groß zum Anzeigen (über 60 Zeilen oder Spalten).</p>';
    if (e.S) {
        h += `<div class="fw-karte"><div class="fw-karte-kopf"><b>5. Lösung</b></div><p class="fw-klein">${e.verfahren === 'gleichgewicht'
            ? 'Statisch bestimmt: das quadratische System A·x = −F wird direkt gelöst (Gauß mit Pivotsuche).'
            : `Statisch unbestimmt: Gleichgewicht allein reicht nicht. Gerechnet mit dem Weggrößenverfahren: Stabkraft S = EA/l · Δl, Δl aus den Knotenverschiebungen; Lagerbedingungen als Nebenbedingungen.`}</p>
            <div class="fw-gleichung">${e.S.map((v, i) => `<div><span>${sName(i)}</span>= ${fmt(v, 6)}</div>`).join('')}${e.R.map((v, i) => `<div><span>${rName(i)}</span>= ${fmt(v, 6)}</div>`).join('')}</div>
            <p class="fw-klein">Probe: größter Rest |A·x + F| = ${fmt(e.maxRes, 2)}.</p></div>`;
    }
    return h;
}

function optionenHtml() {
    const sel = (key, werte, jetzt) => `<select class="fw-eingabe" data-opt="${key}">${werte.map(([v, t]) => `<option value="${v}" ${String(v) === String(jetzt) ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>`;
    return `<div class="fw-karte">
        <div class="fw-felder" style="--n:2">
            <label class="fw-feld">Kraft${sel('einheitF', [['N', 'N'], ['kN', 'kN'], ['MN', 'MN'], ['F', 'F (allgemein)']], m.einheitF)}</label>
            <label class="fw-feld">Länge${sel('einheitL', [['m', 'm'], ['cm', 'cm'], ['mm', 'mm'], ['a', 'a (allgemein)']], m.einheitL)}</label>
            <label class="fw-feld">Raster${sel('raster', [[0, 'aus'], [0.1, '0,1'], [0.25, '0,25'], [0.5, '0,5'], [1, '1'], [2, '2']], m.raster)}</label>
            <label class="fw-feld">Nummern${sel('nummerAb', [[0, 'ab 0 (wie Python)'], [1, 'ab 1'], [2, 'römisch: I, II … / A₁, B₂']], m.nummerAb)}</label>
        </div>
        <label class="fw-feld">EA aller Stäbe (${esc(m.einheitF)}) – Standard<input class="fw-eingabe" data-opt="EA" inputmode="decimal" value="${esc(String(m.EA).replace('.', ','))}"></label>
        <p class="fw-klein">EA ist nur für statisch unbestimmte Fachwerke und die Verformung nötig. Beispiel: Stahl E = 210 000 N/mm², A = 5 cm² → EA = 105 000 kN.</p>
    </div>
    <div class="fw-karte"><div class="fw-karte-kopf"><b>Vorzeichen und Achsen</b></div>
        <p class="fw-klein">Stabkraft positiv = Zug, negativ = Druck. Eine Lagerreaktion ist positiv, wenn sie in die eingetragene Richtung zeigt. x nach rechts, y nach oben${m.dim === 3 ? ', z zum Betrachter (Schwerkraft also −y)' : ''}.</p>
        <p class="fw-klein">Tasten: 1–6 Werkzeuge, ⌘Z rückgängig, ⇧⌘Z wiederholen, Entf löscht die Auswahl, Esc bricht ab.</p></div>`;
}

function tabVerdrahten() {
    const el = $('tabInhalt');
    el.querySelectorAll('[data-waehle]').forEach(z => z.addEventListener('click', () => {
        const [art, id] = z.dataset.waehle.split(':');
        auswahl = { art, id };
        zeichnen(); inspektorZeigen(); tabZeigen();
    }));
    el.querySelectorAll('[data-anz]').forEach(inp => inp.addEventListener(inp.type === 'range' ? 'input' : 'change', () => {
        const k = inp.dataset.anz;
        if (k === 'ueberhoehung') anzeige.ueberhoehung = Math.pow(10, Number(inp.value));
        else anzeige[k] = inp.checked;
        lokalSpeichern(); zeichnen();
        if (inp.type !== 'range') tabZeigen();
    }));
    el.querySelectorAll('input[data-t]').forEach(inp => {
        inp.addEventListener('focus', () => { inp.dataset.gemerkt = ''; });
        inp.addEventListener('input', () => {
            const vorher = JSON.stringify(m);
            const ok = tabellenWert(inp.dataset.t, inp.value);
            inp.classList.toggle('falsch', !ok);
            if (!ok) return;
            if (inp.dataset.gemerkt !== '1') { rueck.push(vorher); vor.length = 0; inp.dataset.gemerkt = '1'; }
            geaendert({ tabNeu: false });
        });
    });
    el.querySelectorAll('[data-tweg]').forEach(b => b.addEventListener('click', () => {
        const [art, id] = b.dataset.tweg.split(':');
        if (art === 'k') return knotenLoeschen(id);
        if (art === 's') return stabLoeschen(id);
        merken();
        if (art === 'l') m.lager = m.lager.filter(l => l.id !== id);
        if (art === 'f') m.lasten = m.lasten.filter(f => f.id !== id);
        geaendert();
    }));
    el.querySelectorAll('[data-tneu]').forEach(b => b.addEventListener('click', () => {
        const art = b.dataset.tneu;
        const letzter = m.knoten[m.knoten.length - 1];
        if (art !== 'k' && !m.knoten.length) return toast('Erst einen Knoten anlegen.');
        if (art === 's' && m.knoten.length < 2) return toast('Ein Stab braucht zwei Knoten.');
        merken();
        if (art === 'k') m.knoten.push({ id: neueId('k'), x: letzter ? letzter.x + 1 : 0, y: letzter ? letzter.y : 0, z: letzter?.z || 0 });
        if (art === 's') m.staebe.push({ id: neueId('s'), a: m.knoten[m.knoten.length - 2].id, b: letzter.id });
        if (art === 'l') m.lager.push({ id: neueId('l'), k: m.knoten[0].id, r: [0, 1, 0] });
        if (art === 'f') m.lasten.push({ id: neueId('f'), k: letzter.id, F: [0, -10, 0] });
        geaendert();
    }));
    el.querySelector('[data-studie-box]')?.addEventListener('toggle', (ev) => { studie.offen = ev.currentTarget.open; });
    el.querySelectorAll('[data-studie-last]').forEach(c => c.addEventListener('change', () => {
        if (c.checked) studie.lasten.add(c.dataset.studieLast); else studie.lasten.delete(c.dataset.studieLast);
        $('studieTabelle').innerHTML = studieTabelle();
    }));
    el.querySelectorAll('[data-studie]').forEach(inp => inp.addEventListener('input', () => {
        studie[inp.dataset.studie] = inp.value;
        $('studieTabelle').innerHTML = studieTabelle();
    }));
    el.querySelectorAll('[data-weg]').forEach(b => b.addEventListener('click', () => { rechenwegArt = b.dataset.weg; tabZeigen(); }));
    el.querySelectorAll('[data-ritter]').forEach(s => s.addEventListener('change', () => {
        ritterWahl[Number(s.dataset.ritter)] = s.value === '' ? null : Number(s.value);
        tabZeigen();
    }));
    el.querySelectorAll('[data-opt]').forEach(inp => inp.addEventListener(inp.tagName === 'SELECT' ? 'change' : 'input', () => {
        const k = inp.dataset.opt;
        if (k === 'EA') { const v = zahlLesen(inp.value); inp.classList.toggle('falsch', !(v > 0)); if (!(v > 0)) return; m.EA = v; geaendert({ tabNeu: false }); return; }
        merken();
        m[k] = ['raster', 'nummerAb'].includes(k) ? Number(inp.value) : inp.value;
        geaendert();
        tippZeigen();
    }));
}

// ============================================================
// Datei
// ============================================================
let gespeicherte = [];
// Ablage: standardmäßig der Server (/api/fachwerk); in der eigenständigen Fassung
// setzt ablage-lokal.js window.FachwerkAblage (Browser-Speicher).
const ABLAGE = window.FachwerkAblage || {
    async liste() { const r = await fetch('/api/fachwerk/'); if (!r.ok) throw new Error(); return (await r.json()).fachwerke || []; },
    async speichern(x, id) {
        const r = await fetch('/api/fachwerk/' + (id ? encodeURIComponent(id) : ''), { method: id ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(x) });
        if (!r.ok) throw new Error('Serverfehler ' + r.status);
        return (await r.json()).id;
    },
    async loeschen(id) { await fetch('/api/fachwerk/' + encodeURIComponent(id), { method: 'DELETE' }); },
};
function titelZeigen() { $('titel').textContent = m.name || 'Fachwerk'; }
async function dateiOeffnen() {
    $('nameFeld').value = m.name || '';
    $('dateiBlatt').hidden = false;
    $('gespeichert').innerHTML = '<p class="fw-klein">Lädt …</p>';
    try { gespeicherte = await ABLAGE.liste(); }
    catch { gespeicherte = null; }
    if (gespeicherte === null) { $('gespeichert').innerHTML = '<p class="fw-klein">Ablage gerade nicht erreichbar – der aktuelle Stand bleibt trotzdem auf diesem Gerät erhalten.</p>'; gespeicherte = []; return; }
    $('gespeichert').innerHTML = gespeicherte.length ? gespeicherte.map(x => `<div class="fw-eintrag" data-laden="${esc(x.id)}">
        <span><b>${esc(x.name)}</b><small>${x.dim}D · ${x.knoten.length} Knoten · ${x.staebe.length} Stäbe · ${new Date(x.geaendert).toLocaleDateString('de-DE')}</small></span>
        <button type="button" class="fw-x" data-weg="${esc(x.id)}" aria-label="Löschen">×</button></div>`).join('') : '<p class="fw-klein">Noch nichts gespeichert.</p>';
    $('gespeichert').querySelectorAll('[data-laden]').forEach(z => z.addEventListener('click', (ev) => {
        if (ev.target.closest('[data-weg]')) return;
        const x = gespeicherte.find(y => y.id === z.dataset.laden);
        laden(x, x.id);
    }));
    $('gespeichert').querySelectorAll('[data-weg]').forEach(b => b.addEventListener('click', async () => {
        const x = gespeicherte.find(y => y.id === b.dataset.weg);
        if (!confirm(`„${x.name}“ löschen?`)) return;
        await ABLAGE.loeschen(x.id);
        if (gespeichertId === x.id) gespeichertId = null;
        dateiOeffnen();
    }));
}
function laden(x, id = null) {
    if (m.knoten.length) merken();
    const neu = { ...leer(x.dim === 3 ? 3 : 2), ...JSON.parse(JSON.stringify(x)) };
    delete neu.id; delete neu.geaendert;
    neu.lager.forEach(l => { while (l.r.length < 3) l.r.push(0); });
    neu.lasten.forEach(f => { while (f.F.length < 3) f.F.push(0); });
    m = neu;
    gespeichertId = id;
    ritterWahl = [null, null, null];
    studie.lasten = new Set();
    auswahl = null; stabStart = null;
    rechnen();
    $('dateiBlatt').hidden = true;
    if (m.dim === 3 && m.knoten.every(k => Math.abs(k.z || 0) < 1e-12)) ebene = { art: 'xy', wert: 0 };
    else if (m.dim === 3) ebene = { art: 'xz', wert: 0 };
    dimZeigen();
    werkzeugeZeigen();
    werkzeugWaehlen(werkzeug);
    rechnen();
    einpassen();
    geaendert();
}
$('dateiBtn').addEventListener('click', dateiOeffnen);
$('dateiZuBtn').addEventListener('click', () => { $('dateiBlatt').hidden = true; });
$('dateiBlatt').addEventListener('click', (e) => { if (e.target === $('dateiBlatt')) $('dateiBlatt').hidden = true; });
document.querySelectorAll('[data-neu]').forEach(b => b.addEventListener('click', () => {
    const dim = Number(b.dataset.neu);
    const x = leer(dim);
    x.EA = m.EA; x.einheitF = m.einheitF; x.einheitL = m.einheitL; x.nummerAb = m.nummerAb; x.raster = m.raster;
    laden(x);
    werkzeugWaehlen('stab');
}));
$('speichernBtn').addEventListener('click', async () => {
    const name = $('nameFeld').value.trim();
    if (!name) return $('nameFeld').focus();
    m.name = name;
    const ziel = gespeichertId && gespeicherte.find(x => x.id === gespeichertId && x.name === name);
    try {
        gespeichertId = await ABLAGE.speichern(m, ziel ? gespeichertId : null);
        geaendert();
        $('dateiBlatt').hidden = true;
        toast('Gespeichert');
    } catch (err) { toast('Nicht gespeichert: ' + err.message); }
});

// Als Datei weitergeben und wieder öffnen (.fachwerk.json)
$('dateiExportBtn')?.addEventListener('click', () => {
    const name = ($('nameFeld').value.trim() || m.name || 'fachwerk');
    const blob = new Blob([JSON.stringify({ format: 'fachwerk', version: 1, ...m, name }, null, 1)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name.replace(/[^\wäöüÄÖÜß -]+/g, '').trim().replace(/\s+/g, '-') + '.fachwerk.json';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
});
$('dateiImport')?.addEventListener('change', async (ev) => {
    const f = ev.target.files[0];
    ev.target.value = '';
    if (!f) return;
    try {
        const x = JSON.parse(await f.text());
        if (!Array.isArray(x.knoten) || !Array.isArray(x.staebe)) throw new Error();
        delete x.format; delete x.version;
        laden({ lager: [], lasten: [], ...x });
        toast('Geöffnet: ' + (x.name || f.name));
    } catch { toast('Das ist keine Fachwerk-Datei.'); }
});
// Link teilen: Modell steckt komprimiert im Adress-Anker (#m=…), nichts liegt auf einem Server
async function packen(text) {
    const strom = new Blob([text]).stream().pipeThrough(new CompressionStream('deflate-raw'));
    const bytes = new Uint8Array(await new Response(strom).arrayBuffer());
    let s = ''; bytes.forEach(b => { s += String.fromCharCode(b); });
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
async function entpacken(code) {
    const s = atob(code.replace(/-/g, '+').replace(/_/g, '/'));
    const bytes = Uint8Array.from(s, c => c.charCodeAt(0));
    const strom = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Response(strom).text();
}
$('linkBtn')?.addEventListener('click', async () => {
    try {
        const { name, dim, EA, einheitF, einheitL, nummerAb, raster, knoten, staebe, lager, lasten } = m;
        const code = await packen(JSON.stringify({ name: $('nameFeld').value.trim() || name, dim, EA, einheitF, einheitL, nummerAb, raster, knoten, staebe, lager, lasten }));
        const url = location.href.split('#')[0] + '#m=' + code;
        if (navigator.share && /Mobi|iPhone|iPad/.test(navigator.userAgent)) await navigator.share({ title: m.name || 'Fachwerk', url });
        else { await navigator.clipboard.writeText(url); toast('Link kopiert – wer ihn öffnet, sieht dieses Fachwerk.'); }
    } catch (err) { if (err?.name !== 'AbortError') toast('Link ging nicht: ' + (err?.message || err)); }
});
async function ausLinkLaden() {
    const t = /#m=([\w-]+)/.exec(location.hash);
    if (!t) return false;
    try {
        const x = JSON.parse(await entpacken(t[1]));
        laden({ lager: [], lasten: [], ...x });
        history.replaceState(null, '', location.pathname + location.search);
        toast('Fachwerk aus dem Link geöffnet');
        return true;
    } catch { toast('Der Link enthält kein lesbares Fachwerk.'); return false; }
}

// Beispiele
(function beispieleZeigen() {
    let h = '', gruppe = '';
    BSP.BEISPIELE.forEach(b => {
        if (b.gruppe !== gruppe) { gruppe = b.gruppe; h += `<div class="fw-gruppe">${esc(gruppe)}</div>`; }
        h += `<div class="fw-eintrag" data-bsp="${esc(b.id)}"><span><b>${esc(b.name)}</b><small>${esc(b.text)}</small></span></div>`;
    });
    $('beispiele').innerHTML = h;
    $('beispiele').querySelectorAll('[data-bsp]').forEach(z => z.addEventListener('click', () => {
        const b = BSP.BEISPIELE.find(x => x.id === z.dataset.bsp);
        laden({ ...leer(), EA: m.EA, einheitF: m.einheitF, einheitL: m.einheitL, nummerAb: m.nummerAb, raster: m.raster, ...b.bau() });
    }));
})();
$('traegerBtn').addEventListener('click', () => {
    const n = zahlLesen($('tN').value), a = zahlLesen($('tA').value), hh = zahlLesen($('tH').value), F = zahlLesen($('tF').value);
    if (!(n >= 1 && n <= 30 && a > 0 && hh > 0 && Number.isFinite(F))) return toast('Felder 1–30, Feldlänge und Höhe größer 0.');
    laden({ ...leer(), EA: m.EA, einheitF: m.einheitF, einheitL: m.einheitL, nummerAb: m.nummerAb, raster: m.raster, ...BSP.traeger($('tArt').value, n, a, hh, F) });
});

// Python
function pyPruefen() {
    const t = $('pyText').value;
    $('pyNr').hidden = true;
    if (!/koord/.test(t)) return;
    try {
        const r = FW.ausPython(t);
        if (r.nummern.length > 1) {
            $('pyNr').innerHTML = r.nummern.map(n => `<option value="${n}" ${n === r.gewaehlt ? 'selected' : ''}>Beispiel ${n}</option>`).join('');
            $('pyNr').hidden = false;
        }
    } catch { /* erst beim Einlesen melden */ }
}
$('pyText').addEventListener('input', pyPruefen);
$('pyDatei').addEventListener('change', async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    $('pyText').value = await f.text();
    pyPruefen();
    e.target.value = '';
});
$('pyLadenBtn').addEventListener('click', () => {
    const t = $('pyText').value;
    if (!t.trim()) return toast('Erst Text einfügen oder eine .py-Datei wählen.');
    try {
        const nrWahl = $('pyNr').hidden ? undefined : Number($('pyNr').value);
        const r = FW.ausPython(t, nrWahl);
        const name = 'Aus Python' + (r.nummern.length > 1 || nrWahl ? ` (Beispiel ${nrWahl ?? r.gewaehlt})` : '');
        laden({ ...leer(r.modell.dim), EA: m.EA, einheitF: m.einheitF, einheitL: m.einheitL, raster: m.raster, nummerAb: 0, ...r.modell, name });
        if (r.warnung.length) toast(r.warnung.join(' '));
        else toast(`Eingelesen: ${r.modell.knoten.length} Knoten, ${r.modell.staebe.length} Stäbe.`);
    } catch (err) { toast('Konnte nicht einlesen: ' + err.message); }
});
$('pyExportBtn').addEventListener('click', async () => {
    const text = FW.alsPython(m);
    try { await navigator.clipboard.writeText(text); toast('Python-Eingabe kopiert (koord, staebe, lagerreaktionen, last).'); }
    catch { $('pyText').value = text; $('pyText').select(); toast('Steht jetzt im Textfeld – dort kopieren.'); }
});

// ============================================================
// Ecke, Tasten, Start
// ============================================================
const ikon = (d) => `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
$('rueckBtn').innerHTML = ikon('M9 14L4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3');
$('vorBtn').innerHTML = ikon('M15 14l5-5-5-5M20 9H10a6 6 0 0 0 0 12h3');
$('einpassenBtn').innerHTML = ikon('M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5');
$('rueckBtn').addEventListener('click', rueckgaengig);
$('vorBtn').addEventListener('click', wiederholen);
$('einpassenBtn').addEventListener('click', () => { einpassen(); zeichnen(); });

document.addEventListener('keydown', (ev) => {
    if (ev.target.closest('input, textarea, select')) return;
    if (!$('dateiBlatt').hidden) { if (ev.key === 'Escape') $('dateiBlatt').hidden = true; return; }
    if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === 'z') { ev.preventDefault(); ev.shiftKey ? wiederholen() : rueckgaengig(); return; }
    if ((ev.key === 'Delete' || ev.key === 'Backspace') && auswahl) { ev.preventDefault(); auswahl.art === 'knoten' ? knotenLoeschen(auswahl.id) : stabLoeschen(auswahl.id); return; }
    if (ev.key === 'Escape') { if (stabStart) { stabStart = null; zeichnen(); tippZeigen(); } else werkzeugWaehlen('auswahl'); return; }
    if (!ev.metaKey && !ev.ctrlKey && !ev.altKey && /^[1-6]$/.test(ev.key)) werkzeugWaehlen(WERKZEUGE[Number(ev.key) - 1][0]);
});

let toastTimer = null;
function toast(t) {
    $('toast').textContent = t; $('toast').hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => { $('toast').hidden = true; }, 4000);
}

let groesseAlt = null;
new ResizeObserver(() => {
    const r = $('flaeche').getBoundingClientRect();
    const neu = Math.round(r.width) + 'x' + Math.round(r.height);
    if (neu === groesseAlt) return;
    const erstes = groesseAlt === null;
    groesseAlt = neu;
    groesseMessen();
    if (m.dim === 3) groesse3D();
    if (erstes) einpassen();
    zeichnen();
}).observe($('flaeche'));

// Farbwelt gewechselt → 3D-Farben neu lesen
new MutationObserver(() => { if (m.dim === 3) zeichnen3D(); }).observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'data-theme', 'style'] });

try {
    const d = JSON.parse(localStorage.getItem(SPEICHER) || 'null');
    if (d?.m?.knoten) {
        m = { ...leer(d.m.dim), ...d.m };
        gespeichertId = d.gespeichertId || null;
        anzeige = { ...anzeige, ...(d.anzeige || {}) };
        if (d.ebene) ebene = d.ebene;
        if (d.tab) tab = d.tab;
    } else m = { ...leer(), ...BSP.BEISPIELE[0].bau() };
} catch { m = { ...leer(), ...BSP.BEISPIELE[0].bau() }; }
rechnen();
dimZeigen();
werkzeugeZeigen();
werkzeugWaehlen('auswahl');
statusZeigen();
inspektorZeigen();
tabZeigen();
titelZeigen();
knoepfeZeigen();

ausLinkLaden();
window.addEventListener('hashchange', ausLinkLaden);
if (!window.FachwerkAblage?.teilen) $('linkBtn')?.remove();

window.FachwerkApp = { get m() { return m; }, get erg() { return erg; }, laden, werkzeugWaehlen, dimWechseln, BSP };   // für Tests
