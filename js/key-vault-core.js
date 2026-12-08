/*
 * Encryption of API keys for the account (Web Crypto only, no library):
 *
 *   sync password ──PBKDF2 (SHA-256, 600 000 rounds, random 16-byte salt per account)──► AES-GCM key (256 bit)
 *
 * The derived key is created non-extractable: the browser can encrypt and decrypt with it, but nothing,
 * not even this app, can read it out again. It is kept per device in IndexedDB (key-sync.js), so the sync
 * password is asked for once per device.
 *
 * Every API key is encrypted on its own with a fresh random 12-byte IV and bound to its place as
 * additional data (account and provider), so an encrypted key cannot be moved to another provider or
 * account unnoticed. A known text, encrypted the same way ("verifier"), tells a wrong sync password from
 * a right one. The account only ever holds salt, round count, verifier and ciphertexts – never the sync
 * password, the derived key or a key in plain text.
 *
 * Kept free of the page so it can be tested with plain Node (tests/key-vault-core.test.js), which has the
 * same Web Crypto API. In the browser it is available as Unisono.keyVaultCore.
 */
(function (root) {
    const ITERATIONS = 600000;
    const MIN_PASSWORD_LENGTH = 10;
    const VERIFIER_TEXT = 'unisono-key-vault-v1';

    const cryptoApi = () => {
        const c = typeof globalThis !== 'undefined' ? globalThis.crypto : null;
        if (!c?.subtle) throw new Error('Dieser Browser kann nicht verschlüsseln (Web Crypto fehlt, oder die Seite läuft nicht über https).');
        return c;
    };
    const encoder = new TextEncoder();
    const decoder = new TextDecoder();

    function toBase64(bytes) {
        let s = '';
        for (const b of bytes) s += String.fromCharCode(b);
        return btoa(s);
    }

    function fromBase64(text) {
        const s = atob(String(text || ''));
        const out = new Uint8Array(s.length);
        for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
        return out;
    }

    function randomBytes(n) {
        const out = new Uint8Array(n);
        cryptoApi().getRandomValues(out);
        return out;
    }

    const keyContext = (userId, provider) => `unisono:api-key:${userId}:${provider}`;
    const verifierContext = userId => `unisono:verifier:${userId}`;

    // What is wrong with a new sync password, or '' when it is fine.
    function passwordProblem(password, repeat) {
        const pw = String(password || '');
        if (pw.length < MIN_PASSWORD_LENGTH) return `Das Sync-Passwort braucht mindestens ${MIN_PASSWORD_LENGTH} Zeichen.`;
        if (repeat !== undefined && pw !== repeat) return 'Die beiden Sync-Passwörter stimmen nicht überein.';
        return '';
    }

    async function deriveKey(password, saltBase64, iterations = ITERATIONS) {
        const subtle = cryptoApi().subtle;
        const material = await subtle.importKey('raw', encoder.encode(String(password).normalize('NFC')), 'PBKDF2', false, ['deriveKey']);
        return subtle.deriveKey(
            { name: 'PBKDF2', salt: fromBase64(saltBase64), iterations, hash: 'SHA-256' },
            material,
            { name: 'AES-GCM', length: 256 },
            false,                       // not extractable
            ['encrypt', 'decrypt']
        );
    }

    async function encrypt(key, text, context) {
        const iv = randomBytes(12);
        const ct = await cryptoApi().subtle.encrypt({ name: 'AES-GCM', iv, additionalData: encoder.encode(context) }, key, encoder.encode(text));
        return { iv: toBase64(iv), ct: toBase64(new Uint8Array(ct)) };
    }

    // Throws when the key is wrong or the box was changed or moved.
    async function decrypt(key, box, context) {
        const pt = await cryptoApi().subtle.decrypt({ name: 'AES-GCM', iv: fromBase64(box?.iv), additionalData: encoder.encode(context) }, key, fromBase64(box?.ct));
        return decoder.decode(pt);
    }

    // A new vault for an account: salt, rounds and verifier for the database, the key for this device.
    async function createVault(password, userId) {
        const salt = toBase64(randomBytes(16));
        const key = await deriveKey(password, salt, ITERATIONS);
        const verifier = await encrypt(key, VERIFIER_TEXT, verifierContext(userId));
        return { key, vault: { kdf_salt: salt, kdf_iterations: ITERATIONS, verifier } };
    }

    async function verify(key, vault, userId) {
        try { return (await decrypt(key, vault?.verifier, verifierContext(userId))) === VERIFIER_TEXT; } catch (_) { return false; }
    }

    // The device key for an existing vault, or null when the sync password is wrong.
    async function unlock(password, vault, userId) {
        const key = await deriveKey(password, vault.kdf_salt, vault.kdf_iterations);
        return (await verify(key, vault, userId)) ? key : null;
    }

    const encryptKey = (key, userId, provider, value) => encrypt(key, value, keyContext(userId, provider));
    const decryptKey = (key, userId, provider, box) => decrypt(key, box, keyContext(userId, provider));

    const api = {
        ITERATIONS, MIN_PASSWORD_LENGTH,
        passwordProblem, deriveKey, createVault, unlock, verify, encryptKey, decryptKey,
        toBase64, fromBase64
    };

    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (root) {
        root.Unisono = root.Unisono || {};
        root.Unisono.keyVaultCore = api;
    }
})(typeof window !== 'undefined' ? window : null);
