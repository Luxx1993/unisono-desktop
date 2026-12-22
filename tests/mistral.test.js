/* Tests for js/apis/mistral.js with a fake network. Run with:  node tests/mistral.test.js */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

let failed = 0;
async function test(name, fn) {
    try { await fn(); console.log('ok   ' + name); } catch (err) { failed += 1; console.log('FAIL ' + name + '\n     ' + err.message); }
}

const region = require('../js/apis/mistral-region.js');
const SMALL = 'voxtral-small-transcribe-3-1';
function load({ models = [SMALL], answer = {}, status = 200 } = {}) {
    const calls = [];
    const store = { unisono_provider_settings: '{}' };
    const reply = (code, data) => ({ status: code, statusText: '', text: async () => JSON.stringify(data) });
    class XHR {
        constructor() { this.upload = {}; }
        open(method, url) { this.url = url; }
        setRequestHeader() {}
        send(body) {
            calls.push({ url: this.url, body });
            this.status = status; this.statusText = ''; this.responseText = JSON.stringify(answer);
            this.onload();
        }
    }
    const win = {};
    const ctx = vm.createContext({
        window: win, FormData, Blob, File, Set, Map, DOMException, setTimeout, XMLHttpRequest: XHR,
        localStorage: { getItem: k => store[k] ?? null, setItem() {} },
        fetch: async url => { calls.push({ url }); return reply(200, { data: models.map(id => ({ id, aliases: [] })) }); }
    });
    win.Unisono = ctx.Unisono = { speakerLetter: i => String.fromCharCode(65 + i) };
    win.Unisono.mistralRegion = region;
    for (const f of ['common.js', 'mistral.js']) vm.runInContext(fs.readFileSync(path.join(__dirname, '../js/apis', f), 'utf8'), ctx);
    const run = (opts = {}) => win.Unisono.apis.mistral.transcribe(new File(['x'], 'a.wav'), { key: 'k', model: SMALL, language: 'de', diarize: true, vocabulary: [], onStage() {}, onUpload() {}, ...opts });
    return { S: win.Unisono, calls, run };
}

(async () => {
    await test('the form has language, diarize, segment timestamps and one context_bias per term', async () => {
        const { calls, run } = load();
        await run({ vocabulary: ['Bauleitung', 'Muster und Partner, Mainz'] });
        const form = calls.at(-1).body;
        assert.equal(form.get('model'), SMALL);
        assert.equal(form.get('language'), 'de');
        assert.equal(form.get('diarize'), 'true');
        assert.deepEqual(form.getAll('timestamp_granularities'), ['segment']);
        assert.deepEqual(form.getAll('context_bias'), ['Bauleitung', 'Muster und Partner, Mainz']);
    });

    await test('no language is German, "auto" sends none', async () => {
        const { calls, run } = load();
        await run({ language: undefined });
        assert.equal(calls.at(-1).body.get('language'), 'de');
        await run({ language: 'auto' });
        assert.equal(calls.at(-1).body.has('language'), false);
    });

    await test('EU is the default; the model list is asked once', async () => {
        const { calls, run } = load();
        await run(); await run();
        assert.deepEqual(calls.map(c => c.url), [
            'https://api.eu.mistral.ai/v1/models',
            'https://api.eu.mistral.ai/v1/audio/transcriptions', 'https://api.eu.mistral.ai/v1/audio/transcriptions']);
    });

    await test('a model missing in the EU stops with a message, nothing is sent anywhere', async () => {
        const { calls, run } = load({ models: ['mistral-small-2603'] });
        await assert.rejects(run(), /gibt es am EU-Endpunkt von Mistral nicht/);
        assert.deepEqual(calls.map(c => c.url), ['https://api.eu.mistral.ai/v1/models']);
    });

    await test('Global only when chosen', async () => {
        const { calls, run } = load();
        await run({ model: SMALL + '@global' });
        assert.equal(calls.at(-1).body.get('model'), SMALL);
        assert.deepEqual(calls.map(c => c.url), ['https://api.mistral.ai/v1/audio/transcriptions']);
    });

    await test('segments keep times and speakers', async () => {
        const { run } = load({ answer: { text: 'a b', segments: [
            { start: 0, end: 1.5, text: ' Guten Tag.', speaker_id: 'speaker_0' }, { start: 1.5, end: 3, text: ' Hallo.', speaker_id: 'speaker_1' }] } });
        const { segments } = await run();
        assert.equal(JSON.stringify(segments), JSON.stringify([
            { speaker: 'A', start: 0, end: 1.5, text: 'Guten Tag.' }, { speaker: 'B', start: 1.5, end: 3, text: 'Hallo.' }]));
    });

    await test('key, limit, size and context errors are explained; others keep the API text', async () => {
        const cases = [[401, {}, /lehnt den API-Key ab/], [429, {}, /Limit bei Mistral/], [413, {}, /zu groß für Mistral/],
            [400, { type: 'invalid_request_prompt_too_long', message: 'x' }, /zu lang für Mistral/],
            [422, { message: { detail: [{ msg: 'bad field' }] } }, /HTTP 422 – .*bad field/]];
        for (const [status, answer, re] of cases) await assert.rejects(load({ status, answer }).run(), re);
    });

    await test('the key check names models the EU endpoint lacks', () => {
        const { check } = load().S.apis.mistral.test('k');
        const result = check({ data: [{ id: SMALL }] });
        assert.equal(result.ok, true);
        assert.match(result.message, /voxtral-mini-transcribe-3-1/);
        assert.equal(check({ data: [] }).ok, false);
    });

    await test('an account set to Global keeps that through its models; any other stays in the EU', () => {
        const run = value => {
            const store = {
                unisono_provider_settings: JSON.stringify({ mistral: { region: value }, soniox: { region: 'eu' } }),
                unisono_config: JSON.stringify({ provider: 'mistral', 'model-select': SMALL }),
                unisono_dictation: JSON.stringify({ engine: 'gladia', model: 'solaria-3', llmProvider: 'mistral', llmModel: 'mistral-5-nano', liveModel: 'voxtral-mini-transcribe-realtime-3-1' })
            };
            const storage = { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = v; } };
            region.migrate(storage); region.migrate(storage);
            return Object.fromEntries(Object.entries(store).map(([k, v]) => [k, JSON.parse(v)]));
        };
        const global = run('global');
        assert.deepEqual(global.unisono_provider_settings, { mistral: {}, soniox: { region: 'eu' } });
        assert.equal(global.unisono_config['model-select'], SMALL + '@global');
        assert.equal(global.unisono_dictation.model, 'solaria-3');
        assert.equal(global.unisono_dictation.llmModel, 'mistral-5-nano@global');
        assert.equal(global.unisono_dictation.liveModel, 'voxtral-mini-transcribe-realtime-3-1@global');
        assert.equal(run('').unisono_dictation.llmModel, 'mistral-5-nano');
    });

    if (failed) { console.log(failed + ' FEHLER'); process.exit(1); }
    console.log('Alles gut');
})();
