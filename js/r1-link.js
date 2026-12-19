/*
 * "Rabbit R1" (Einstellungen): API-Keys ohne Konto per QR-Code an diktat r1 geben.
 *
 * Der Inhalt kommt aus r1-link-core.js. Der Code erscheint nur auf Klick, verschwindet nach 3 Minuten und beim
 * Verlassen der Seite, und die Keys darin stehen im Klartext: darauf weist die Karte hin. Der QR-Generator
 * (js/vendor/qrcode-generator-1.4.4.js, MIT) wird erst beim ersten Zeigen geladen.
 * Vorausgewählt sind die Engine und die KI des Diktats; weitere Keys lassen sich dazunehmen.
 */
window.Unisono = window.Unisono || {};
(function (S) {
    const $ = id => document.getElementById(id);
    const SHOW_MS = 3 * 60 * 1000;
    const VENDOR = 'js/vendor/qrcode-generator-1.4.4.js';
    // Auf dem R1 nicht nutzbar: lokale Server und Anbieter, die eine eigene Adresse im Netz des Nutzers brauchen.
    const NOT_ON_R1 = new Set(['ollama', 'custom', 'azure']);

    let hideTimer = null;
    let chosen = null;   // Set der keyIds, die mitgehen

    const keyIdOf = id => S.apis[id]?.keyId || id;
    const labelOf = id => (S.apis[id] || S.llms[id])?.label || id;
    const readJson = key => { try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch (_) { return null; } };

    // Alle Anbieter mit Key, je Key einmal.
    function keyedProviders() {
        const seen = new Set();
        const out = [];
        for (const id of [...Object.keys(S.apis), ...Object.keys(S.llms)]) {
            const kid = keyIdOf(id);
            if (seen.has(kid) || NOT_ON_R1.has(kid) || !S.ui.hasKey(kid)) continue;
            seen.add(kid);
            let key = '';
            try { key = S.ui.getKey(kid); } catch (_) {}
            if (key) out.push({ id: kid, label: labelOf(kid), key });
        }
        return out;
    }

    function dictationChoice() {
        const c = readJson('unisono_dictation') || {};
        return { engine: c.engine, model: c.model, llm: c.llmProvider, llmModel: c.llmModel, style: c.style };
    }

    function loadVendor() {
        if (window.qrcode) return Promise.resolve();
        return new Promise((resolve, reject) => {
            const s = document.createElement('script');
            s.src = VENDOR;
            s.onload = resolve;
            s.onerror = () => reject(new Error('Der QR-Generator ließ sich nicht laden.'));
            document.head.append(s);
        });
    }

    function renderChecks(list) {
        $('r1-keys').replaceChildren(...list.map(p => {
            const input = document.createElement('input');
            input.type = 'checkbox';
            input.checked = chosen.has(p.id);
            input.addEventListener('change', () => { input.checked ? chosen.add(p.id) : chosen.delete(p.id); renderCode(); });
            const label = document.createElement('label');
            label.className = 'check';
            label.append(input, ' ' + p.label);
            return label;
        }));
    }

    function renderCode() {
        const list = keyedProviders();
        const keys = {};
        for (const p of list) if (chosen.has(p.id)) keys[p.id] = p.key;
        const cfg = dictationChoice();
        // Engine oder KI ohne mitgeschickten Key nicht als Auswahl übergeben: der R1 wählt dann selbst.
        if (!keys[keyIdOf(cfg.engine)]) { delete cfg.engine; delete cfg.model; }
        if (!keys[keyIdOf(cfg.llm)]) { delete cfg.llm; delete cfg.llmModel; }
        const result = S.r1LinkCore.buildPayload({
            keys,
            settings: readJson('unisono_provider_settings') || {},
            cfg,
            terms: S.vocabulary?.getTerms() || [],
            rules: S.dictation?.getRules() || [],
            glossary: $('r1-glossary').checked
        });

        const size = result.glossary === 'too-big'
            ? 'Fachbegriffe und Ersetzungen sind zu lang für einen QR-Code und bleiben weg. Mit Konto kommen sie beim Anmelden auf dem R1 mit.'
            : '';
        $('r1-size').textContent = size;

        if (!result.keys.length) {
            $('r1-qr').replaceChildren();
            $('r1-code').classList.add('hidden');
            $('r1-status').textContent = list.length ? 'Mindestens einen Key auswählen.' : 'Noch kein API-Key eingetragen. Erst unter „API-Keys“ einen Key eintragen.';
            return;
        }
        if (result.tooBig) {
            $('r1-qr').replaceChildren();
            $('r1-code').classList.add('hidden');
            $('r1-status').textContent = 'Zu viele Keys für einen gut lesbaren Code. Weniger auswählen.';
            return;
        }
        const qr = window.qrcode(0, 'L');
        window.qrcode.stringToBytes = window.qrcode.stringToBytesFuncs['UTF-8'];
        qr.addData(result.text, 'Byte');
        qr.make();
        // Lokal erzeugtes SVG, keine fremden Daten im Markup
        $('r1-qr').innerHTML = qr.createSvgTag({ cellSize: 4, margin: 16, scalable: true });
        $('r1-code').classList.remove('hidden');
        $('r1-status').textContent = result.keys.map(labelOf).join(', ') + ' · ' + qr.getModuleCount() + ' × ' + qr.getModuleCount() + ' Punkte. Auf dem R1: Einstellungen › QR aus Unisono, den R1 etwa 20 cm vor den Bildschirm halten.';
    }

    async function show() {
        const list = keyedProviders();
        if (!chosen) {
            const c = dictationChoice();
            chosen = new Set([keyIdOf(c.engine), keyIdOf(c.llm)].filter(id => list.some(p => p.id === id)));
            if (!chosen.size && list[0]) chosen.add(list[0].id);
        }
        try { await loadVendor(); } catch (err) { $('r1-status').textContent = err.message; return; }
        renderChecks(list);
        $('r1-pick').classList.toggle('hidden', !list.length);
        $('r1-show').classList.add('hidden');
        $('r1-hide').classList.remove('hidden');
        renderCode();
        clearTimeout(hideTimer);
        hideTimer = setTimeout(hide, SHOW_MS);
    }

    function hide() {
        clearTimeout(hideTimer);
        $('r1-qr').replaceChildren();
        $('r1-code').classList.add('hidden');
        $('r1-pick').classList.add('hidden');
        $('r1-status').textContent = '';
        $('r1-show').classList.remove('hidden');
        $('r1-hide').classList.add('hidden');
    }

    function init() {
        if (!$('r1-show')) return;
        $('r1-show').addEventListener('click', show);
        $('r1-hide').addEventListener('click', hide);
        $('r1-glossary').addEventListener('change', renderCode);
        // Den Code nicht offen lassen, wenn die Seite gewechselt oder der Tab verlassen wird
        document.addEventListener('visibilitychange', () => { if (document.hidden) hide(); });
        $('view-settings') && new MutationObserver(() => { if ($('view-settings').classList.contains('hidden')) hide(); })
            .observe($('view-settings'), { attributes: true, attributeFilter: ['class'] });
    }

    S.r1Link = { init };
})(window.Unisono);
