/* Tests for js/sync-core.js. Run with:  node tests/sync-core.test.js */
const assert = require('node:assert/strict');
const core = require('../js/sync-core.js');

let failed = 0;
function test(name, fn) {
    try { fn(); console.log('ok   ' + name); } catch (err) { failed += 1; console.log('FAIL ' + name + '\n     ' + err.message); }
}

const T1 = '2026-12-01T10:00:00.000Z';
const T2 = '2026-12-02T10:00:00.000Z';
const T3 = '2026-12-03T10:00:00.000Z';
const rec = (version, text = version) => ({ version, entry: { text } });
const plan = (local, known, remote) => core.planRecords({
    local: new Map(Object.entries(local)),
    known,
    remote: new Map(Object.entries(remote))
});

// --- Records ---------------------------------------------------------------------------------------
test('first run: local entries go up, the account\'s come down', () => {
    const p = plan({ a: rec(T1) }, {}, { b: { version: T2, entry: { text: 'b' } } });
    assert.deepEqual(p.upload.map(u => u.id), ['a']);
    assert.deepEqual(p.applyLocal.map(u => u.id), ['b']);
    assert.deepEqual(p.known, { a: T1, b: T2 });
});

test('nothing changed: nothing to do', () => {
    const p = plan({ a: rec(T1) }, { a: T1 }, {});
    assert.equal(p.upload.length + p.uploadDeletes.length + p.applyLocal.length + p.removeLocal.length, 0);
});

test('edited here: goes up', () => {
    const p = plan({ a: rec(T2) }, { a: T1 }, {});
    assert.deepEqual(p.upload.map(u => [u.id, u.version]), [['a', T2]]);
    assert.equal(p.known.a, T2);
});

test('our own upload coming back is no change', () => {
    const p = plan({ a: rec(T2) }, { a: T2 }, { a: { version: T2, entry: {} } });
    assert.equal(p.applyLocal.length + p.upload.length, 0);
});

test('edited there: taken over', () => {
    const p = plan({ a: rec(T1) }, { a: T1 }, { a: { version: T2, entry: { text: 'neu' } } });
    assert.deepEqual(p.applyLocal.map(u => [u.id, u.entry.text]), [['a', 'neu']]);
    assert.equal(p.known.a, T2);
});

test('edited on both sides: the newer edit wins', () => {
    const remoteNewer = plan({ a: rec(T2) }, { a: T1 }, { a: { version: T3, entry: { text: 'dort' } } });
    assert.deepEqual(remoteNewer.applyLocal.map(u => u.id), ['a']);
    assert.equal(remoteNewer.upload.length, 0);
    const localNewer = plan({ a: rec(T3) }, { a: T1 }, { a: { version: T2, entry: {} } });
    assert.deepEqual(localNewer.upload.map(u => u.id), ['a']);
    assert.equal(localNewer.applyLocal.length, 0);
});

test('deleted here: the deletion goes up', () => {
    const p = plan({}, { a: T1 }, {});
    assert.deepEqual(p.uploadDeletes, ['a']);
    assert.equal('a' in p.known, false);
});

test('deleted there: removed here, unless edited here since', () => {
    const removed = plan({ a: rec(T1) }, { a: T1 }, { a: { version: T2, deleted: true } });
    assert.deepEqual(removed.removeLocal, ['a']);
    assert.equal('a' in removed.known, false);
    const kept = plan({ a: rec(T3) }, { a: T1 }, { a: { version: T2, deleted: true } });
    assert.deepEqual(kept.upload.map(u => u.id), ['a']);
    assert.equal(kept.removeLocal.length, 0);
});

test('deleted here but edited there: the entry comes back', () => {
    const p = plan({}, { a: T1 }, { a: { version: T2, entry: { text: 'bearbeitet' } } });
    assert.deepEqual(p.applyLocal.map(u => u.id), ['a']);
    assert.equal(p.uploadDeletes.length, 0);
});

test('deleted on both sides, or a deletion of something never seen: nothing to do', () => {
    const both = plan({}, { a: T1 }, { a: { version: T2, deleted: true } });
    assert.equal(both.uploadDeletes.length + both.removeLocal.length, 0);
    assert.equal('a' in both.known, false);
    const unseen = plan({}, {}, { a: { version: T2, deleted: true } });
    assert.equal(unseen.removeLocal.length + unseen.uploadDeletes.length, 0);
});

test('screening: a few deletions pass, many at once need a question', () => {
    const known = { a: T1, b: T1, c: T1, d: T1 };
    const few = core.screenDeletes({ deletes: ['a'], known, local: new Map([['b', rec(T1)], ['c', rec(T1)], ['d', rec(T1)]]) });
    assert.deepEqual(few, { deletes: ['a'], evicted: [], suspicious: [] });
    const many = core.screenDeletes({ deletes: ['a', 'b', 'c'], known, local: new Map([['d', rec(T1)]]) });
    assert.deepEqual(many.suspicious, ['a', 'b', 'c']);
    assert.equal(many.deletes.length, 0);
});

test('screening: dictations that only fell off a full history are not deleted anywhere', () => {
    const local = new Map([['n1', rec(T2)], ['n2', rec(T3)]]);
    const s = core.screenDeletes({ deletes: ['old', 'mid'], known: { old: T1, mid: T3, n1: T2, n2: T3 }, local, historyMax: 2 });
    assert.deepEqual(s.evicted, ['old']);
    assert.deepEqual(s.deletes, ['mid']);
    const notFull = core.screenDeletes({ deletes: ['old'], known: { old: T1, n1: T2, n2: T3, x: T3 }, local, historyMax: 50 });
    assert.deepEqual(notFull.deletes, ['old']);
});

// --- Documents -------------------------------------------------------------------------------------
test('documents: change on one side travels to the other', () => {
    const k = core.hash('alt');
    assert.deepEqual(core.planDoc({ local: 'neu', known: k, remote: 'alt' }), { upload: 'neu', known: core.hash('neu') });
    assert.deepEqual(core.planDoc({ local: 'alt', known: k, remote: 'neu' }), { applyLocal: 'neu', known: core.hash('neu') });
    assert.deepEqual(core.planDoc({ local: 'alt', known: k, remote: 'alt' }), { known: k });
});

test('documents: both changed are merged, first run included', () => {
    const p = core.planDoc({ local: 'A', known: undefined, remote: 'B', merge: (l, r) => l + r });
    assert.equal(p.upload, 'AB');
    assert.equal(p.applyLocal, 'AB');
    const same = core.planDoc({ local: 'X', known: undefined, remote: 'X' });
    assert.deepEqual(same, { known: core.hash('X') });
});

test('documents: a value only here goes up on the first run, a cleared value is passed on', () => {
    assert.equal(core.planDoc({ local: 'dark', known: undefined, remote: null, merge: (l, r) => r ?? l }).upload, 'dark');
    const cleared = core.planDoc({ local: null, known: core.hash('5'), remote: '5' });
    assert.equal('upload' in cleared, true);
    assert.equal(cleared.upload, null);
});

// --- Glossary --------------------------------------------------------------------------------------
test('terms: this browser\'s text stays, terms only there are added', () => {
    const local = '# Baustelle\nEstrich\nUnterzug';
    const remote = 'estrich\nAttika\n# Kommentar dort\n  Ringanker  ';
    assert.equal(core.mergeTerms(local, remote), '# Baustelle\nEstrich\nUnterzug\nAttika\nRinganker');
    assert.equal(core.mergeTerms(local, 'Unterzug'), local);
    assert.equal(core.mergeTerms(null, 'A'), 'A');
});

test('replacements: union by from/to, local order first', () => {
    const a = JSON.stringify([{ from: 'Komma', to: ',' }]);
    const b = JSON.stringify([{ from: 'Punkt', to: '.' }, { from: 'Komma', to: ',' }]);
    assert.deepEqual(JSON.parse(core.mergeReplacements(a, b)).map(r => r.from), ['Komma', 'Punkt']);
    assert.equal(core.mergeReplacements(a, a), a);
});

// --- Transcripts -----------------------------------------------------------------------------------
test('transcripts go up without the audio flag; huge raw answers stay local', () => {
    const entry = { id: 'ar-1', hasAudio: true, updatedAt: T1, data: { segments: [], raw: { x: 1 } } };
    const up = core.transcriptForUpload(entry);
    assert.equal('hasAudio' in up, false);
    assert.deepEqual(up.data.raw, { x: 1 });
    const huge = { ...entry, data: { segments: [], raw: 'x'.repeat(core.MAX_TRANSCRIPT_CHARS + 10) } };
    const small = core.transcriptForUpload(huge);
    assert.equal(small.data.raw, null);
    assert.equal(small.rawOmitted, true);
    const back = core.transcriptFromRemote(small, huge);
    assert.equal(back.hasAudio, true);
    assert.equal(back.data.raw.length, huge.data.raw.length);
    assert.equal('rawOmitted' in back, false);
});

test('versions: archive entries by updatedAt, dictations by their time', () => {
    assert.equal(core.transcriptVersion({ updatedAt: T2, createdAt: T1 }), T2);
    assert.equal(core.dictationVersion({ at: Date.parse(T1) }), T1);
    assert.equal(core.dictationVersion({ at: Date.parse(T1), editedAt: Date.parse(T2) }), T2);
});

// --- Backup ----------------------------------------------------------------------------------------
test('backup: everything except keys and audio', () => {
    const b = core.buildBackup({
        transcripts: [{ id: 'ar-1', hasAudio: true, data: {} }],
        dictations: [{ id: 'd1', text: 'Hallo' }],
        glossary: { terms: 'Estrich', replacements: [{ from: 'a', to: 'b' }] },
        settings: { appearance: '{"mode":"dark"}' },
        exportedAt: T1
    });
    assert.equal(b.format, 'unisono-backup');
    assert.equal('hasAudio' in b.transcripts[0], false);
    assert.equal(b.glossary.terms, 'Estrich');
    assert.equal(JSON.stringify(b).includes('unisono_key_'), false);
});

test('import summary counts terms without comments', () => {
    const s = core.importSummary({ transcripts: 2, dictations: 5, terms: '# Gruppe\nA\n\nB', replacements: [{}], settings: 3 });
    assert.deepEqual(s, { transcripts: 2, dictations: 5, terms: 2, replacements: 1, settings: 3 });
});

test('settings sections never include API keys', () => {
    for (const key of Object.values(core.SETTINGS_SECTIONS)) assert.equal(key.startsWith('unisono_key_'), false);
});

if (failed) { console.log(`\n${failed} test(s) failed`); process.exit(1); }
console.log('\nall tests passed');
