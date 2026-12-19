/*
 * Rabbit R1 („diktat r1“) ohne Konto verbinden: der Inhalt des QR-Codes, den Unisono zeigt und diktat r1 scannt.
 *
 * Format (diktat r1 liest genau das, r1-creations Zweig creation/diktat-r1, applyPayload):
 *   {"app":"diktat-r1","v":1,
 *    "keys":{"elevenlabs":"…","anthropic":"…"},          API-Keys, Schlüssel wie in Unisono (keyId)
 *    "set":{"azure":{"region":"…"}},                     Anbieter-Einstellungen der gewählten Anbieter
 *    "cfg":{"engine","model","llm","llmModel","style"},   Auswahl wie im Diktat
 *    "terms":"Begriff\nBegriff","rules":[{from,to,…}]}   Fachbegriffe und Ersetzungen (nur wenn sie passen)
 *
 * Die R1-Kamera liest dichte Codes schlecht. Deshalb gibt es eine Obergrenze; passt das Glossar nicht mehr,
 * bleibt es weg (mit Konto kommt es ohnehin über den Abgleich). Ohne Seite, mit Node testbar
 * (tests/r1-link-core.test.js); im Browser als Unisono.r1LinkCore.
 */
(function (root) {
    const APP = 'diktat-r1';
    const VERSION = 1;
    // Bytes im QR (UTF-8). 900 Bytes ergeben bei Fehlerkorrektur L höchstens Version 21 (101 Module).
    const MAX_BYTES = 900;

    const byteLength = text => new TextEncoder().encode(text).length;
    const clean = value => String(value || '').trim();

    /**
     * @param {object} input
     *   keys      {id: key} – nur die Keys, die mitgehen sollen
     *   settings  {id: {field: value}} – Anbieter-Einstellungen (alle; es gehen nur die der Keys mit)
     *   cfg       {engine, model, llm, llmModel, style}
     *   terms     string[] – Fachbegriffe
     *   rules     [{from, to, wholeWord, matchCase}] – Ersetzungen
     *   glossary  boolean – Fachbegriffe und Ersetzungen mitschicken, wenn sie passen
     * @returns {{text: string, bytes: number, keys: string[], glossary: 'with'|'none'|'too-big', tooBig: boolean}}
     */
    function buildPayload({ keys = {}, settings = {}, cfg = {}, terms = [], rules = [], glossary = true, maxBytes = MAX_BYTES } = {}) {
        const payload = { app: APP, v: VERSION, keys: {} };
        for (const [id, key] of Object.entries(keys)) if (clean(key)) payload.keys[id] = clean(key);
        const ids = Object.keys(payload.keys);

        const set = {};
        for (const id of ids) {
            const fields = {};
            for (const [field, value] of Object.entries(settings[id] || {})) if (clean(value)) fields[field] = clean(value);
            if (Object.keys(fields).length) set[id] = fields;
        }
        if (Object.keys(set).length) payload.set = set;

        const c = {};
        for (const k of ['engine', 'model', 'llm', 'llmModel', 'style']) if (clean(cfg[k])) c[k] = clean(cfg[k]);
        if (Object.keys(c).length) payload.cfg = c;

        const base = JSON.stringify(payload);
        let text = base;
        let glossaryState = 'none';
        const cleanTerms = terms.map(clean).filter(Boolean);
        const cleanRules = rules.filter(r => r && clean(r.from)).map(r => {
            const out = { from: clean(r.from), to: String(r.to ?? '') };
            if (r.wholeWord === false) out.wholeWord = false;
            if (r.matchCase) out.matchCase = true;
            return out;
        });
        if (glossary && (cleanTerms.length || cleanRules.length)) {
            const withGlossary = JSON.stringify({ ...payload, terms: cleanTerms.join('\n'), rules: cleanRules });
            if (byteLength(withGlossary) <= maxBytes) { text = withGlossary; glossaryState = 'with'; }
            else glossaryState = 'too-big';
        }
        const bytes = byteLength(text);
        return { text, bytes, keys: ids, glossary: glossaryState, tooBig: bytes > maxBytes };
    }

    const api = { buildPayload, byteLength, MAX_BYTES, APP, VERSION };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else { root.Unisono = root.Unisono || {}; root.Unisono.r1LinkCore = api; }
})(typeof window !== 'undefined' ? window : globalThis);
