/*
 * Mistral's two endpoints, chosen with each model: every Mistral model is listed as "(EU)" and as "(Global)".
 * The Global entry carries a suffix in the stored id, which is taken off before anything is sent. An id
 * without it stays in the EU, so nothing reaches the global endpoint unless it was picked.
 *
 * Kept free of the page so it can be tested with plain Node. In the browser: Unisono.mistralRegion.
 */
(function (root) {
    const GLOBAL = '@global';
    const isGlobal = model => String(model || '').endsWith(GLOBAL);
    const plain = model => isGlobal(model) ? model.slice(0, -GLOBAL.length) : model;
    const host = model => isGlobal(model) ? 'api.mistral.ai' : 'api.eu.mistral.ai';
    const both = models => models.flatMap(m => [
        { ...m, name: m.name + ' (EU)' }, { ...m, id: m.id + GLOBAL, name: m.name + ' (Global)' }]);

    // Mistral's refusal of a model at the EU endpoint, in words; null for any other error.
    const notInEu = (model, message) => !isGlobal(model) && /invalid[ _]model|model.*(not found|does not exist|not available)/i.test(message || '')
        ? new Error('Dieses Mistral-Modell gibt es in der EU nicht. Bitte ein anderes Modell wählen oder dasselbe mit „(Global)“.') : null;

    // Until December 2026 the region was one setting of the key row. Whoever had set it to Global keeps that:
    // the stored Mistral models get the suffix, then the setting goes.
    function migrate(storage) {
        const read = name => { try { return JSON.parse(storage.getItem(name)) || null; } catch (_) { return null; } };
        const settings = read('unisono_provider_settings');
        if (!settings?.mistral || !('region' in settings.mistral)) return;
        const wasGlobal = settings.mistral.region === 'global';
        delete settings.mistral.region;
        const change = (name, fn) => {
            const value = read(name);
            if (value) { fn(value); storage.setItem(name, JSON.stringify(value)); }
        };
        try {
            if (wasGlobal) {
                const global = model => model && !isGlobal(model) ? model + GLOBAL : model;
                change('unisono_config', c => { if (c.provider === 'mistral') c['model-select'] = global(c['model-select']); });
                change('unisono_dictation', c => {
                    if (c.engine === 'mistral') c.model = global(c.model);
                    if (c.llmProvider === 'mistral') c.llmModel = global(c.llmModel);
                    if (/^voxtral/.test(c.liveModel || '')) c.liveModel = global(c.liveModel);
                });
            }
            storage.setItem('unisono_provider_settings', JSON.stringify(settings));
        } catch (_) {}
    }

    const api = { GLOBAL, isGlobal, plain, host, both, notInEu, migrate };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (root) {
        root.Unisono = root.Unisono || {};
        root.Unisono.mistralRegion = api;
        try { migrate(root.localStorage); } catch (_) {}
    }
})(typeof window !== 'undefined' ? window : null);
