/*
 * API keys in the account, encrypted in the browser with a separate sync password (key-vault-core.js).
 *
 * Off until the user sets it up under "Konto und Sync". Then:
 *   - The account holds one vault row (table key_vault): PBKDF2 salt and rounds, a verifier and one
 *     ciphertext per provider. Nothing in it can be read without the sync password.
 *   - Each device asks for the sync password once, derives the AES key and keeps it, non-extractable, in
 *     IndexedDB ("unisono-vault"), per account. Later runs use it without asking.
 *   - Every sync run (cloud.js) compares the keys here with the ones in the vault, like the settings:
 *     a key changed on one side travels to the other; changed on both sides, this device wins; on the
 *     first run of a device the account wins (a new device takes over the keys it already has elsewhere).
 *   - When the sync password is changed elsewhere, the stored key no longer fits and this device asks again.
 *
 * Without the sync password the keys in the account are lost for good; the keys in each browser stay.
 */
window.Unisono = window.Unisono || {};
(function (S) {
    const vaultCore = S.keyVaultCore;
    const syncCore = S.syncCore;
    const $ = id => document.getElementById(id);
    const DB_NAME = 'unisono-vault';

    let ctx = null;            // { client, user } while signed in
    let vaultRow = undefined;  // undefined: not loaded yet; null: no vault in the account
    let deviceKey = null;      // the AES key on this device, once unlocked
    let deviceSalt = '';       // the vault salt it was derived with
    let form = '';             // '' | 'setup' | 'unlock' | 'change'
    let busy = false;
    let problem = '';          // last error, shown in the status line

    // --- Device key in IndexedDB --------------------------------------------------------------------
    let dbPromise = null;
    function db() {
        if (!dbPromise) {
            dbPromise = new Promise((resolve, reject) => {
                if (!window.indexedDB) return reject(new Error('IndexedDB nicht verfügbar'));
                const req = indexedDB.open(DB_NAME, 1);
                req.onupgradeneeded = () => req.result.createObjectStore('keys');
                req.onsuccess = () => resolve(req.result);
                req.onerror = () => reject(req.error);
            });
        }
        return dbPromise;
    }

    async function idb(mode, fn) {
        const d = await db();
        return new Promise((resolve, reject) => {
            const t = d.transaction('keys', mode);
            let result;
            const req = fn(t.objectStore('keys'));
            if (req) req.onsuccess = () => { result = req.result; };
            t.oncomplete = () => resolve(result);
            t.onerror = () => reject(t.error);
        });
    }

    // Stored per account, with the salt it was derived with: a vault re-keyed elsewhere does not match.
    const storeDeviceKey = (userId, key, salt) => idb('readwrite', s => s.put({ key, salt, savedAt: new Date().toISOString() }, userId));
    const loadDeviceKey = userId => idb('readonly', s => s.get(userId)).catch(() => null);
    const forgetDeviceKey = userId => idb('readwrite', s => s.delete(userId)).catch(() => {});

    // --- Sync state (which values were in sync last time) --------------------------------------------
    const stateKey = id => 'unisono_keysync_' + id;
    function loadState() {
        try { return JSON.parse(localStorage.getItem(stateKey(ctx.user.id)) || 'null') || { known: {}, initialized: false }; } catch (_) { return { known: {}, initialized: false }; }
    }
    function saveState(state) { try { localStorage.setItem(stateKey(ctx.user.id), JSON.stringify(state)); } catch (_) {} }
    function resetState() { try { localStorage.removeItem(stateKey(ctx.user.id)); } catch (_) {} }

    // --- Vault in the account ----------------------------------------------------------------------
    async function fetchVault() {
        const { data, error } = await ctx.client.from('key_vault').select('kdf_salt,kdf_iterations,verifier,keys').eq('user_id', ctx.user.id).maybeSingle();
        if (error) throw error;
        vaultRow = data || null;
        return vaultRow;
    }

    // Uses the key stored on this device when it still fits the vault; otherwise forgets it.
    async function restoreDeviceKey() {
        deviceKey = null;
        if (!vaultRow) return;
        const stored = await loadDeviceKey(ctx.user.id);
        if (!stored?.key) return;
        if (stored.salt === vaultRow.kdf_salt && await vaultCore.verify(stored.key, vaultRow, ctx.user.id)) {
            deviceKey = stored.key;
            deviceSalt = stored.salt;
        } else {
            await forgetDeviceKey(ctx.user.id);
            problem = 'Das Sync-Passwort wurde auf einem anderen Gerät geändert. Bitte hier neu eingeben.';
        }
    }

    const keyCount = () => Object.values(vaultRow?.keys || {}).filter(e => e && !e.deleted).length;

    // One comparison of keys here and in the vault (called from cloud.js during a sync run).
    async function sync() {
        if (!ctx) return 0;
        await fetchVault();
        if (!vaultRow) { if (deviceKey) { deviceKey = null; await forgetDeviceKey(ctx.user.id); } render(); return 0; }
        // Re-keyed on another device (new sync password): the key here no longer fits.
        if (deviceKey && vaultRow.kdf_salt !== deviceSalt) await restoreDeviceKey();
        if (!deviceKey) await restoreDeviceKey();
        if (!deviceKey) { render(); return 0; }

        const userId = ctx.user.id;
        const state = loadState();
        const initial = !state.initialized;
        const remoteKeys = vaultRow.keys || {};
        const ids = new Set([...S.keys.ids(), ...Object.keys(remoteKeys)]);
        const next = { ...remoteKeys };
        const known = { ...state.known };
        const now = new Date().toISOString();
        let upload = false;
        let changes = 0;
        for (const id of ids) {
            const entry = remoteKeys[id];
            let remote = null;
            if (entry && !entry.deleted) {
                try { remote = await vaultCore.decryptKey(deviceKey, userId, id, entry); }
                catch (_) { problem = `Der Key für ${id} im Konto lässt sich nicht entschlüsseln und bleibt unverändert.`; continue; }
            }
            const local = S.keys.ids().includes(id) ? (S.keys.get(id) || null) : remote;   // unknown here: keep the account's
            const p = syncCore.planDoc({
                local, known: initial ? undefined : known[id], remote,
                merge: initial ? ((l, r) => r ?? l) : (l => l)
            });
            if ('upload' in p) {
                next[id] = p.upload == null
                    ? { deleted: true, at: now }
                    : { ...await vaultCore.encryptKey(deviceKey, userId, id, p.upload), at: now };
                upload = true;
                changes += 1;
            }
            if ('applyLocal' in p && S.keys.ids().includes(id)) { S.keys.set(id, p.applyLocal ?? ''); changes += 1; }
            known[id] = p.known;
        }
        if (upload) {
            const { error } = await ctx.client.from('key_vault').update({ keys: next }).eq('user_id', userId);
            if (error) throw error;
            vaultRow = { ...vaultRow, keys: next };
        }
        saveState({ known, initialized: true });
        render();
        return changes;
    }

    function describe(err) {
        const msg = String(err?.message || err || '');
        if (err?.code === 'PGRST205' || err?.code === '42P01' || /could not find the table|does not exist/i.test(msg)) {
            return 'Für den Key-Sync fehlt die Tabelle key_vault: bitte die zweite Migration (…_unisono_key_vault.sql) einmal ausführen.';
        }
        return msg || 'Unbekannter Fehler.';
    }

    // A failed key comparison during a sync run: shown here, the rest of the sync is not affected.
    function fail(err) {
        problem = describe(err);
        render();
    }

    // --- Actions ------------------------------------------------------------------------------------
    async function withBusy(fn) {
        if (busy) return;
        busy = true;
        problem = '';
        render();
        try { await fn(); } catch (err) { problem = describe(err); S.ui.setStatus(problem, 'error'); } finally { busy = false; render(); }
    }

    const passwordValue = () => $('keysync-password').value;
    const repeatValue = () => $('keysync-repeat').value;
    const clearFields = () => { $('keysync-password').value = ''; $('keysync-repeat').value = ''; };

    const setup = () => withBusy(async () => {
        const issue = vaultCore.passwordProblem(passwordValue(), repeatValue());
        if (issue) { problem = issue; return; }
        if (await fetchVault()) { form = 'unlock'; problem = 'Im Konto gibt es schon verschlüsselte Keys. Bitte das Sync-Passwort dafür eingeben.'; return; }
        const { key, vault } = await vaultCore.createVault(passwordValue(), ctx.user.id);
        const { error } = await ctx.client.from('key_vault').insert({ user_id: ctx.user.id, ...vault, keys: {} });
        if (error) throw error;
        await storeDeviceKey(ctx.user.id, key, vault.kdf_salt);
        vaultRow = { ...vault, keys: {} };
        deviceKey = key;
        deviceSalt = vault.kdf_salt;
        resetState();
        clearFields();
        form = '';
        const n = await sync();
        S.ui.setStatus(S.t('Key-Sync eingerichtet. {1} verschlüsselt im Konto. Merk dir das Sync-Passwort gut: ohne es lassen sich die Keys im Konto nicht wiederherstellen.', S.tn(n, 'Key', 'Keys')), 'success');
    });

    const unlock = () => withBusy(async () => {
        if (!passwordValue()) { problem = 'Bitte das Sync-Passwort eingeben.'; return; }
        if (!await fetchVault()) { form = 'setup'; return; }
        const key = await vaultCore.unlock(passwordValue(), vaultRow, ctx.user.id);
        if (!key) { problem = 'Das Sync-Passwort stimmt nicht.'; return; }
        await storeDeviceKey(ctx.user.id, key, vaultRow.kdf_salt);
        deviceKey = key;
        deviceSalt = vaultRow.kdf_salt;
        resetState();      // first run on this device: the account's keys win
        clearFields();
        form = '';
        const n = await sync();
        S.ui.setStatus(n ? 'Entsperrt. Die Keys aus deinem Konto sind auf diesem Gerät. Das Sync-Passwort wird hier nicht mehr abgefragt.' : 'Entsperrt. Die Keys aus deinem Konto sind auf diesem Gerät (nichts Neues). Das Sync-Passwort wird hier nicht mehr abgefragt.', 'success');
    });

    const changePassword = () => withBusy(async () => {
        const issue = vaultCore.passwordProblem(passwordValue(), repeatValue());
        if (issue) { problem = issue; return; }
        await fetchVault();
        if (!vaultRow || !deviceKey) { form = ''; return; }
        const userId = ctx.user.id;
        const { key, vault } = await vaultCore.createVault(passwordValue(), userId);
        const keys = {};
        for (const [id, entry] of Object.entries(vaultRow.keys || {})) {
            if (!entry || entry.deleted) { keys[id] = entry; continue; }
            const value = await vaultCore.decryptKey(deviceKey, userId, id, entry);
            keys[id] = { ...await vaultCore.encryptKey(key, userId, id, value), at: entry.at };
        }
        const { error } = await ctx.client.from('key_vault').update({ ...vault, keys }).eq('user_id', userId);
        if (error) throw error;
        await storeDeviceKey(userId, key, vault.kdf_salt);
        vaultRow = { ...vault, keys };
        deviceKey = key;
        deviceSalt = vault.kdf_salt;
        clearFields();
        form = '';
        S.ui.setStatus('Sync-Passwort geändert. Andere Geräte fragen beim nächsten Abgleich nach dem neuen.', 'success');
    });

    async function forgetHere() {
        await forgetDeviceKey(ctx.user.id);
        deviceKey = null;
        resetState();
        form = '';
        render();
        S.ui.setStatus('Der Schlüssel ist auf diesem Gerät vergessen. Die Keys in diesem Browser und im Konto bleiben.', 'success');
    }

    const stopKeySync = () => withBusy(async () => {
        if (!confirm('Key-Sync beenden und die verschlüsselten Keys aus deinem Konto löschen? Die Keys in diesem und in deinen anderen Browsern bleiben dort erhalten.')) return;
        const { error } = await ctx.client.from('key_vault').delete().eq('user_id', ctx.user.id);
        if (error) throw error;
        await forgetDeviceKey(ctx.user.id);
        vaultRow = null;
        deviceKey = null;
        resetState();
        form = '';
        S.ui.setStatus('Key-Sync beendet. Im Konto liegen keine Keys mehr.', 'success');
    });

    // Forgotten sync password: the keys in the account cannot be recovered. Start over with a new one;
    // this browser's keys go up again.
    function startOver() {
        if (!confirm(S.t('Ohne das Sync-Passwort lassen sich die Keys im Konto nicht wiederherstellen. Neu beginnen?') + ' '
            + S.t('Die verschlüsselten Keys im Konto werden gelöscht, danach legst du ein neues Sync-Passwort fest und die Keys aus diesem Browser gehen wieder ins Konto.'))) return;
        withBusy(async () => {
            const { error } = await ctx.client.from('key_vault').delete().eq('user_id', ctx.user.id);
            if (error) throw error;
            vaultRow = null;
            resetState();
            form = 'setup';
        });
    }

    // --- Page -------------------------------------------------------------------------------------
    function render() {
        const block = $('keysync');
        if (!block) return;
        const show = !!ctx && S.cloud?.isSyncing();
        block.classList.toggle('hidden', !show);
        if (!show) return;

        let status;
        if (vaultRow === undefined) status = 'Wird geladen …';
        else if (!vaultRow) status = 'Nur in diesem Browser. Mit einem eigenen Sync-Passwort verschlüsselt kannst du sie im Konto ablegen; dort liegen sie dann nur verschlüsselt, auch Supabase kann sie nicht lesen.';
        else if (!deviceKey) status = 'Im Konto liegen verschlüsselte Keys. Gib einmal dein Sync-Passwort ein, um sie auf diesem Gerät zu nutzen.';
        else status = S.t('Verschlüsselt abgeglichen · {1} im Konto.', S.tn(keyCount(), 'Key', 'Keys'));
        $('keysync-status').textContent = problem ? `${status} ${problem}` : status;

        const mode = form || (vaultRow && !deviceKey ? 'unlock' : '');
        $('keysync-form').classList.toggle('hidden', !mode);
        $('keysync-repeat-field').classList.toggle('hidden', mode === 'unlock');
        $('keysync-password-label').textContent = mode === 'change' ? 'Neues Sync-Passwort' : 'Sync-Passwort';
        $('keysync-password').autocomplete = mode === 'unlock' ? 'current-password' : 'new-password';
        $('keysync-submit').textContent = mode === 'setup' ? 'Verschlüsseln und speichern' : mode === 'change' ? 'Ändern' : 'Entsperren';
        $('keysync-hint').textContent = mode === 'unlock'
            ? ''
            : `Nicht dein Login-Passwort: ein eigenes, mindestens ${vaultCore.MIN_PASSWORD_LENGTH} Zeichen, am besten ein Satz. Ohne es lassen sich die Keys im Konto nicht wiederherstellen.`;
        $('keysync-cancel').classList.toggle('hidden', mode === 'unlock');
        $('keysync-forgot').classList.toggle('hidden', mode !== 'unlock');

        $('keysync-setup').classList.toggle('hidden', !!mode || vaultRow !== null);
        $('keysync-change').classList.toggle('hidden', !!mode || !deviceKey);
        $('keysync-forget').classList.toggle('hidden', !!mode || !deviceKey);
        $('keysync-stop').classList.toggle('hidden', !!mode || !vaultRow);
        for (const id of ['keysync-submit', 'keysync-setup', 'keysync-change', 'keysync-forget', 'keysync-stop', 'keysync-forgot']) $(id).disabled = busy;
    }

    // From cloud.js: signed in and syncing (ctx), or signed out (null).
    async function attach(next) {
        ctx = next;
        vaultRow = undefined;
        deviceKey = null;
        form = '';
        problem = '';
        render();
        if (!ctx) return;
        try { await fetchVault(); await restoreDeviceKey(); } catch (err) { problem = describe(err); }
        render();
    }

    function init() {
        $('keysync-setup').addEventListener('click', () => { form = 'setup'; problem = ''; render(); $('keysync-password').focus(); });
        $('keysync-change').addEventListener('click', () => { form = 'change'; problem = ''; render(); $('keysync-password').focus(); });
        $('keysync-cancel').addEventListener('click', () => { form = ''; problem = ''; clearFields(); render(); });
        $('keysync-forget').addEventListener('click', forgetHere);
        $('keysync-stop').addEventListener('click', stopKeySync);
        $('keysync-forgot').addEventListener('click', startOver);
        const submit = () => { const mode = form || 'unlock'; (mode === 'setup' ? setup : mode === 'change' ? changePassword : unlock)(); };
        $('keysync-submit').addEventListener('click', submit);
        for (const id of ['keysync-password', 'keysync-repeat']) $(id).addEventListener('keydown', e => { if (e.key === 'Enter') submit(); });
        render();
    }

    S.keySync = { init, attach, sync, fail, render, isUnlocked: () => !!deviceKey };
})(window.Unisono);
