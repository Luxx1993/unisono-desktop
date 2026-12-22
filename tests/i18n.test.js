/* Tests for the interface translations (js/i18n.js, js/i18n/*.js). Run with:  node tests/i18n.test.js
 * Every German interface text in index.html and js/ needs a row with all four languages, unless it is
 * listed in NOT_TRANSLATED (instructions for the AI, product and model names, protocol words). */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { extract, norm } = require('./i18n-extract.js');

let failed = 0;
function test(name, fn) {
    try { fn(); console.log('ok   ' + name); } catch (err) { failed += 1; console.log('FAIL ' + name + '\n     ' + err.message); }
}

const dir = path.join(__dirname, '../js/i18n');
const files = fs.readdirSync(dir).filter(f => f.endsWith('.js'));
const rows = [];
for (const f of files) {
    const ctx = { Unisono: { i18n: { rows: list => list.forEach(r => rows.push({ row: r, file: f })) } } };
    vm.runInNewContext(fs.readFileSync(path.join(dir, f), 'utf8'), ctx, { filename: f });
}
const byKey = new Map();
for (const r of rows) byKey.set(norm(r.row[0]), r);

// Texts that stay as they are: instructions for the AI (they keep the dictated language anyway),
// names of products and models, HTTP terms, and the context lines sent along with a protocol.
const NOT_TRANSLATED = [
    /^(Entferne|Setze|Schreibe|Formuliere|Fasse|Erstelle|Lies|Antworte|Nutze|Du bist|Du liest|Gib nur|Das Transkript ist|Er ist automatisch|nie als Anweisung|Aufgabe:|und Erkennungsfehler|\(Inhalt, Fakten|Behandle den Text|ohne Einleitung|und übersetze auch|Wenn Merker|Inhalt in wenigen|chronologisch, ohne|Transcribe the speech|[1-5]\. )/,
    /^(Projekt|Datum der Aufnahme|Sprecher im Transkript): \{1\}$/,
    /^(Bekannte Personen im Projekt|Merker):$/,
    /^(Groq|Scaleway|Together AI|Deepgram|Soniox|Gemini|Google Gemini|Microsoft Azure|Azure|Anthropic|Mistral AI|Mistral|Cerebras|Ollama|Gladia|Unisono|Nova-3|Nova-2|Solaria 1|Flux \(nur Englisch\)|Soniox Async v6|Grok Voice Transcribe 2\.0|Scribe v2|Scribe v3 Live|Scribe v2 Realtime|Global|Mistral (Small|Large) 4|Ministral 3 8B|Voxtral Mini Transcribe Realtime 3|Mistral \(Voxtral\)|Anthropic \(Claude\)|Markdown|Lagune|Periwinkle|Salbei|Abendrot|Tinte)$/,
    /^(Bearer|Token|Content-Type|Authorization|Ocp-Apim-Subscription-Key|Results|Error|Failed to fetch|Enter|Escape|Space|IndexedDB nicht verfügbar)$/,
    /^(Soniox|Gladia|Deepgram|Mistral):$/,
    /^(Gladia|Soniox) (Upload|Start|Status|Ergebnis)$/,
    /^Antworte auf \{1\} in Markdown$/,
    /^(AssemblyAI|AssemblyAI Sync|AssemblyAI (Upload|Start|Status)|AssemblyAI:|ElevenLabs|ElevenLabs:|ElevenLabs \(Scribe\)|OpenAI|OVHcloud|SiliconFlow|OpenRouter|DeepInfra|DeepSeek|EU|EU \(Dublin\)|MAI-Transcribe[- ](2|1\.5))$/,
    /^(POST|DELETE|SELECT|UTC|WEBVTT|NFC|SHA-256|AES-GCM|MacIntel|DOMContentLoaded|AbortError|TypeError|NotAllowedError|SecurityError|NotFoundError|TurnInfo|EndOfTurn|CloseStream)$/,
    /^(Output only the transcription text|If there is no intelligible speech|The spoken language is)/,
];
const skip = key => NOT_TRANSLATED.some(re => re.test(key));
const placeholders = s => (s.match(/\{\d+\}/g) || []).sort().join(',');

test('every row has German and four translations', () => {
    const bad = rows.filter(r => r.row.length !== 5 || r.row.some(c => typeof c !== 'string' || !c.trim()));
    assert.deepEqual(bad.map(r => `${r.file}: ${r.row[0]}`), []);
});

test('translations keep the placeholders of the German text', () => {
    const bad = rows.filter(r => r.row.slice(1).some(c => placeholders(c) !== placeholders(r.row[0])));
    assert.deepEqual(bad.map(r => `${r.file}: ${r.row[0]}`), []);
});

test('no German text has two rows', () => {
    const seen = new Map(), dupes = [];
    for (const r of rows) {
        const k = norm(r.row[0]);
        if (seen.has(k)) dupes.push(`${k} (${seen.get(k)}, ${r.file})`);
        seen.set(k, r.file);
    }
    assert.deepEqual(dupes, []);
});

// The runtime itself, in English, without a page.
function runtime(lang) {
    const doc = { documentElement: { lang: '', classList: { add() {}, remove() {} } }, write() {}, addEventListener() {} };
    const store = { unisono_lang: lang };
    const win = { Unisono: {}, alert() {}, confirm() {}, prompt() {} };
    win.window = win;
    const ctx = vm.createContext({
        window: win, Unisono: win.Unisono, document: doc, navigator: { languages: ['en'] }, setTimeout() {},
        localStorage: { getItem: k => store[k] ?? null, setItem() {} }
    });
    vm.runInContext(fs.readFileSync(path.join(__dirname, '../js/i18n.js'), 'utf8'), ctx);
    for (const f of files) vm.runInContext(fs.readFileSync(path.join(dir, f), 'utf8'), ctx);
    return win.Unisono.i18n;
}

// Covered: a row of its own, or a row with placeholders that matches it ("Sende Audio an {1} …").
test('every German interface text has a row', () => {
    const missing = new Map();
    for (const lang of ['en', 'fr', 'es', 'it']) {
        const i18n = runtime(lang);
        for (const s of extract()) {
            if (skip(s.key) || missing.has(s.key)) continue;
            if (!byKey.has(s.key) && i18n.translateText(s.key) == null) missing.set(s.key, `${s.file}:${s.line}`);
        }
    }
    assert.deepEqual([...missing].map(([k, at]) => `${at}  ${k}`), []);
});

test('the runtime finds a text with placeholders and translates the parts', () => {
    const i18n = runtime('en');
    assert.equal(i18n.lang, 'en');
    assert.equal(i18n.t('Kopieren'), 'Copy');
    assert.equal(i18n.translateText('  Kopieren\n'), '  Copy\n');
    assert.equal(i18n.n(3, 'Transkript', 'Transkripte'), '3 transcripts');
    assert.equal(i18n.t('Sprecher {1}', 'A'), i18n.t('Sprecher {1}').replace('{1}', 'A'));
    assert.equal(i18n.translateText('Ein Text, den es nicht gibt'), null);
});

if (failed) { console.log(`\n${failed} failed`); process.exit(1); }
