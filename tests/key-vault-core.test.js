/* Tests for js/key-vault-core.js. Run with:  node tests/key-vault-core.test.js  (Node 20+, Web Crypto) */
const assert = require('node:assert/strict');
const vault = require('../js/key-vault-core.js');

let failed = 0;
const tests = [];
const test = (name, fn) => tests.push([name, fn]);

const USER = '11111111-1111-1111-1111-111111111111';
const OTHER = '22222222-2222-2222-2222-222222222222';
const PASSWORD = 'lange Sync-Passphrase 42';

test('a key goes in and comes out again; the ciphertext does not contain it', async () => {
    const { key, vault: v } = await vault.createVault(PASSWORD, USER);
    assert.equal(v.kdf_iterations, 600000);
    assert.equal(vault.fromBase64(v.kdf_salt).length, 16);
    const box = await vault.encryptKey(key, USER, 'gladia', 'sk-geheim-123');
    assert.equal(vault.fromBase64(box.iv).length, 12);
    assert.equal(JSON.stringify(box).includes('geheim'), false);
    assert.equal(await vault.decryptKey(key, USER, 'gladia', box), 'sk-geheim-123');
});

test('every encryption uses a fresh IV', async () => {
    const { key } = await vault.createVault(PASSWORD, USER);
    const a = await vault.encryptKey(key, USER, 'gladia', 'x');
    const b = await vault.encryptKey(key, USER, 'gladia', 'x');
    assert.notEqual(a.iv, b.iv);
    assert.notEqual(a.ct, b.ct);
});

test('the right sync password unlocks on another device, a wrong one does not', async () => {
    const { key, vault: v } = await vault.createVault(PASSWORD, USER);
    const box = await vault.encryptKey(key, USER, 'mistral', 'm-key');
    const other = await vault.unlock(PASSWORD, v, USER);
    assert.ok(other);
    assert.equal(await vault.decryptKey(other, USER, 'mistral', box), 'm-key');
    assert.equal(await vault.unlock('falsches Passwort!!', v, USER), null);
});

test('the derived key cannot be exported', async () => {
    const { key } = await vault.createVault(PASSWORD, USER);
    assert.equal(key.extractable, false);
    await assert.rejects(() => globalThis.crypto.subtle.exportKey('raw', key));
});

test('an encrypted key cannot be moved to another provider or account', async () => {
    const { key } = await vault.createVault(PASSWORD, USER);
    const box = await vault.encryptKey(key, USER, 'gladia', 'g-key');
    await assert.rejects(() => vault.decryptKey(key, USER, 'elevenlabs', box));
    await assert.rejects(() => vault.decryptKey(key, OTHER, 'gladia', box));
});

test('a changed ciphertext is noticed', async () => {
    const { key } = await vault.createVault(PASSWORD, USER);
    const box = await vault.encryptKey(key, USER, 'gladia', 'g-key');
    const bytes = vault.fromBase64(box.ct);
    bytes[0] ^= 1;
    await assert.rejects(() => vault.decryptKey(key, USER, 'gladia', { iv: box.iv, ct: vault.toBase64(bytes) }));
});

test('the verifier belongs to its account', async () => {
    const { key, vault: v } = await vault.createVault(PASSWORD, USER);
    assert.equal(await vault.verify(key, v, USER), true);
    assert.equal(await vault.verify(key, v, OTHER), false);
});

test('new sync passwords: long enough and typed twice the same', async () => {
    assert.match(vault.passwordProblem('kurz'), /mindestens 10/);
    assert.match(vault.passwordProblem('lang genug 123', 'anders 12345'), /stimmen nicht/);
    assert.equal(vault.passwordProblem('lang genug 123', 'lang genug 123'), '');
});

(async () => {
    for (const [name, fn] of tests) {
        try { await fn(); console.log('ok   ' + name); } catch (err) { failed += 1; console.log('FAIL ' + name + '\n     ' + err.message); }
    }
    if (failed) { console.log(`\n${failed} test(s) failed`); process.exit(1); }
    console.log('\nall tests passed');
})();
