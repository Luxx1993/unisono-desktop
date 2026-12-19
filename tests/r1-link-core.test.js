/* Tests for js/r1-link-core.js. Run with:  node tests/r1-link-core.test.js */
const assert = require('node:assert/strict');
const core = require('../js/r1-link-core.js');

let failed = 0;
const test = (name, fn) => {
    try { fn(); console.log('ok   ' + name); }
    catch (err) { failed++; console.log('FAIL ' + name + '\n     ' + err.message); }
};

const keys = { elevenlabs: 'el-key-123', anthropic: 'sk-ant-xyz' };
const cfg = { engine: 'elevenlabs', model: 'scribe_v3', llm: 'anthropic', llmModel: 'claude-haiku-5-5', style: 'cleanup' };

test('the payload has the format diktat r1 reads', () => {
    const r = core.buildPayload({ keys, cfg, terms: ['Aufmaß', 'HOAI'], rules: [{ from: 'kah geh', to: 'KG', wholeWord: true, matchCase: false }] });
    const p = JSON.parse(r.text);
    assert.equal(p.app, 'diktat-r1');
    assert.equal(p.v, 1);
    assert.deepEqual(p.keys, keys);
    assert.deepEqual(p.cfg, cfg);
    assert.equal(p.terms, 'Aufmaß\nHOAI');
    assert.deepEqual(p.rules, [{ from: 'kah geh', to: 'KG' }]);
    assert.equal(r.glossary, 'with');
    assert.deepEqual(r.keys, ['elevenlabs', 'anthropic']);
    assert.equal(r.bytes, Buffer.byteLength(r.text, 'utf8'));
});

test('empty keys and blank settings are left out; settings only for keys that go along', () => {
    const r = core.buildPayload({
        keys: { elevenlabs: ' el ', openai: '' },
        settings: { elevenlabs: { region: ' eu ', empty: ' ' }, azure: { region: 'westeurope' } }
    });
    const p = JSON.parse(r.text);
    assert.deepEqual(p.keys, { elevenlabs: 'el' });
    assert.deepEqual(p.set, { elevenlabs: { region: 'eu' } });
    assert.equal(p.cfg, undefined);
});

test('rule flags: only what differs from the default goes along', () => {
    const p = JSON.parse(core.buildPayload({ keys, rules: [{ from: 'a', to: 'b', wholeWord: false, matchCase: true }, { from: ' ', to: 'x' }] }).text);
    assert.deepEqual(p.rules, [{ from: 'a', to: 'b', wholeWord: false, matchCase: true }]);
});

test('a glossary that does not fit is left out, the keys still go', () => {
    const terms = Array.from({ length: 200 }, (_, i) => 'Fachbegriff Nummer ' + i);
    const r = core.buildPayload({ keys, cfg, terms });
    const p = JSON.parse(r.text);
    assert.equal(r.glossary, 'too-big');
    assert.equal(p.terms, undefined);
    assert.deepEqual(p.keys, keys);
    assert.ok(r.bytes <= core.MAX_BYTES);
    assert.equal(r.tooBig, false);
});

test('without the glossary option nothing of it goes along', () => {
    const r = core.buildPayload({ keys, terms: ['A'], glossary: false });
    assert.equal(r.glossary, 'none');
    assert.equal(JSON.parse(r.text).terms, undefined);
});

test('umlauts count as UTF-8 bytes', () => {
    assert.equal(core.byteLength('ä'), 2);
    const r = core.buildPayload({ keys, terms: ['Größe'] });
    assert.equal(r.bytes, Buffer.byteLength(r.text, 'utf8'));
});

test('too many keys are reported as too big', () => {
    const many = {};
    for (let i = 0; i < 12; i++) many['p' + i] = 'k'.repeat(100);
    assert.equal(core.buildPayload({ keys: many }).tooBig, true);
});

if (failed) { console.log(failed + ' failed'); process.exit(1); }
console.log('all passed');
