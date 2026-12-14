/*
 * "Auf dem Startbildschirm" (Einstellungen): Unisono as an app on the Home Screen.
 *
 * Phones do not let a web page put a widget on the Home Screen. What a web app can have is an icon of its
 * own (manifest.webmanifest) that opens without the address bar, and on Android shortcuts on that icon
 * (long press: Diktat, Aufnahme, Datei), which also go on the Home Screen one by one. The shortcuts open
 * ?view=… (handled in app.js). The Android app diktat has a widget with the same three buttons.
 *
 *   - Chrome, Edge, Samsung Internet on Android and desktop: the browser offers the install
 *     (beforeinstallprompt), so the button installs directly.
 *   - Safari on iPhone and iPad: no such event; the steps for "Zum Home-Bildschirm" are shown.
 *   - Already running as the app: says so.
 */
window.Unisono = window.Unisono || {};
(function (S) {
    const $ = id => document.getElementById(id);
    let deferred = null;     // the browser's install prompt, once offered
    let installed = false;

    // Registered at load, before the browser may fire it.
    window.addEventListener('beforeinstallprompt', e => {
        e.preventDefault();
        deferred = e;
        render();
    });
    window.addEventListener('appinstalled', () => {
        installed = true;
        deferred = null;
        render();
    });

    const standalone = () => window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true;
    const isIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const isAndroid = () => /Android/.test(navigator.userAgent);

    function steps(list) {
        const ol = $('install-steps');
        ol.replaceChildren(...list.map(text => { const li = document.createElement('li'); li.textContent = text; return li; }));
        ol.classList.toggle('hidden', !list.length);
    }

    function render() {
        const status = $('install-status');
        const button = $('install-app');
        if (!status || !button) return;
        button.classList.toggle('hidden', !deferred || standalone());
        if (standalone()) {
            status.textContent = 'Unisono läuft gerade als App vom Startbildschirm.';
            steps([]);
        } else if (installed) {
            status.textContent = 'Hinzugefügt. Du findest Unisono jetzt auf dem Startbildschirm.';
            steps([]);
        } else if (deferred) {
            status.textContent = '';
            steps([]);
        } else if (isIos()) {
            status.textContent = 'In Safari so:';
            steps([
                'Unten auf das Teilen-Symbol tippen (Quadrat mit Pfeil nach oben).',
                '„Zum Home-Bildschirm“ wählen. Steht es nicht da, die Liste nach unten schieben.',
                '„Hinzufügen“ tippen.'
            ]);
        } else if (isAndroid()) {
            status.textContent = 'Im Browser so:';
            steps([
                'Das Browser-Menü öffnen (⋮ oben rechts, in Samsung Internet ☰ unten).',
                '„App installieren“ oder „Zum Startbildschirm hinzufügen“ wählen.',
                'Danach auf dem Startbildschirm lange auf das Unisono-Icon drücken: Diktat, Aufnahme und Datei erscheinen.'
            ]);
        } else {
            status.textContent = 'In Chrome oder Edge über das Installieren-Symbol rechts in der Adressleiste. In anderen Browsern über ein Lesezeichen.';
            steps([]);
        }
    }

    async function install() {
        if (!deferred) return;
        const prompt = deferred;
        deferred = null;
        prompt.prompt();
        const { outcome } = await prompt.userChoice.catch(() => ({ outcome: 'dismissed' }));
        if (outcome === 'accepted') installed = true;
        render();
    }

    function init() {
        $('install-app')?.addEventListener('click', install);
        window.matchMedia?.('(display-mode: standalone)').addEventListener?.('change', render);
        render();
    }

    S.install = { init };
})(window.Unisono);
