// Fachwerk (eigenständige Fassung) — Ablage im Browser
// Gespeicherte Fachwerke bleiben auf diesem Gerät (localStorage).
// Weitergeben geht über „Als Datei speichern“ oder „Link teilen“.
(function () {
    'use strict';
    const SCHLUESSEL = 'fachwerk-ablage';
    const lesen = () => { try { return JSON.parse(localStorage.getItem(SCHLUESSEL) || '[]'); } catch { return []; } };
    const schreiben = (l) => localStorage.setItem(SCHLUESSEL, JSON.stringify(l));
    window.FachwerkAblage = {
        teilen: true,
        async liste() { return lesen(); },
        async speichern(x, id) {
            const l = lesen();
            const neu = { ...JSON.parse(JSON.stringify(x)), id: id || Date.now().toString(36) + Math.random().toString(36).slice(2, 6), geaendert: Date.now() };
            const i = l.findIndex(y => y.id === neu.id);
            if (i >= 0) l[i] = neu; else l.unshift(neu);
            try { schreiben(l); } catch { throw new Error('Speicher des Browsers ist voll'); }
            return neu.id;
        },
        async loeschen(id) { schreiben(lesen().filter(y => y.id !== id)); },
    };
})();
