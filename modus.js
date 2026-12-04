// Fachwerk (eigenständige Fassung) — Hell/Dunkel umschalten
// Läuft im <head>, damit die Seite gleich in der richtigen Farbe erscheint.
// Gewählt wird gespeichert; ohne Wahl folgt die Seite dem System.
(function () {
    'use strict';
    const SCHLUESSEL = 'fachwerk-modus';
    const html = document.documentElement;
    const system = () => (matchMedia('(prefers-color-scheme: light)').matches ? 'hell' : 'dunkel');
    const jetzt = () => localStorage.getItem(SCHLUESSEL) || system();
    function setzen(modus) {
        html.classList.toggle('hell', modus === 'hell');
        html.classList.toggle('dunkel', modus === 'dunkel');
        const knopf = document.getElementById('modusBtn');
        if (knopf) {
            const zu = modus === 'hell' ? 'dunkel' : 'hell';
            knopf.innerHTML = modus === 'hell'
                ? '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>'
                : '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4.5"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';
            knopf.setAttribute('aria-label', zu === 'hell' ? 'Heller Modus' : 'Dunkler Modus');
            knopf.title = knopf.getAttribute('aria-label');
        }
    }
    setzen(jetzt());
    document.addEventListener('DOMContentLoaded', () => {
        setzen(jetzt());
        document.getElementById('modusBtn')?.addEventListener('click', () => {
            const neu = jetzt() === 'hell' ? 'dunkel' : 'hell';
            localStorage.setItem(SCHLUESSEL, neu);
            setzen(neu);
        });
    });
    matchMedia('(prefers-color-scheme: light)').addEventListener('change', () => {
        if (!localStorage.getItem(SCHLUESSEL)) setzen(system());
    });
})();
