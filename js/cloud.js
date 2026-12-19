/*
 * "Konto und Sync": an optional account (Supabase Auth) and the sync of transcripts, dictations, the
 * glossary and settings between the user's browsers.
 *
 * Without an account nothing changes: every module keeps its data in this browser as before. With an
 * account the browser stays the working copy; this module compares it with the account from time to time
 * (after changes, every two minutes while the page is visible, when the tab comes back) and passes changes
 * both ways. The rules for what wins are in sync-core.js.
 *
 * Never synced: audio (archive audio, queue, interrupted recordings) and API keys. The browser only knows
 * the publishable key (cloud-config.js); Row Level Security in the database limits every request to the
 * signed-in user's own rows.
 *
 * Sign-in: Google, e-mail with password (with "forgot password"), or a sign-in link by e-mail. After the
 * first sign-in in a browser the user is asked once to take the data of this browser into the account.
 */
window.Unisono = window.Unisono || {};
(function (S) {
    const core = S.syncCore;
    const $ = id => document.getElementById(id);

    const SYNC_INTERVAL_MS = 2 * 60 * 1000;
    const CHANGE_DELAY_MS = 4000;
    const PULL_OVERLAP_MS = 10000;      // rows committed slightly out of order are still picked up
    const PAGE_SIZE = 50;
    const UPLOAD_BATCH_CHARS = 2000000;
    const TABLES = ['transcripts', 'dictations', 'glossary', 'settings'];

    let client = null;
    let user = null;
    let state = null;           // sync state of the signed-in account in this browser (see loadState)
    let running = null;
    let rerun = false;
    let changeTimer = null;
    let intervalTimer = null;
    let lastError = '';
    let recovering = false;
    let busyAction = '';

    const iso = () => new Date().toISOString();
    const normIso = v => { const t = Date.parse(v); return Number.isFinite(t) ? new Date(t).toISOString() : String(v || ''); };
    const isSyncing = () => !!user && !!state?.imported;

    // Same value, same text: jsonb returns object keys in its own order.
    function canon(value) {
        if (Array.isArray(value)) return '[' + value.map(canon).join(',') + ']';
        if (value && typeof value === 'object') {
            return '{' + Object.keys(value).sort().map(k => JSON.stringify(k) + ':' + canon(value[k])).join(',') + '}';
        }
        return JSON.stringify(value ?? null);
    }

    function readKey(key) { try { return localStorage.getItem(key); } catch (_) { return null; } }
    function writeKey(key, value) {
        try { if (value == null) localStorage.removeItem(key); else localStorage.setItem(key, value); } catch (_) {}
    }

    // --- Where it works ------------------------------------------------------------------------------
    function unavailableReason() {
        if (location.protocol === 'file:') {
            return 'Das Konto gibt es nur in der Web-Version (unisono-app-seven.vercel.app). Als Datei geöffnet kann sich der Browser nicht anmelden.';
        }
        if (!window.supabase?.createClient || !S.cloudConfig?.url || !S.cloudConfig?.publishableKey) {
            return 'Die Konto-Funktion konnte nicht geladen werden.';
        }
        return '';
    }

    // Where sign-in links and Google send the browser back to: this page, without query or hash.
    const appUrl = () => location.origin + location.pathname;

    // --- Sync state per account ----------------------------------------------------------------------
    const stateKey = id => 'unisono_sync_' + id;
    const freshState = () => ({
        imported: false,
        cursor: {},
        known: { transcripts: {}, dictations: {} },
        deferred: { transcripts: [], dictations: [] },
        docs: { settings: {} },
        lastRun: null
    });

    function loadState(id) {
        let saved = null;
        try { saved = JSON.parse(readKey(stateKey(id)) || 'null'); } catch (_) {}
        const s = freshState();
        if (saved && typeof saved === 'object') {
            Object.assign(s, saved);
            s.known = { transcripts: {}, dictations: {}, ...saved.known };
            s.deferred = { transcripts: [], dictations: [], ...saved.deferred };
            s.docs = { settings: {}, ...saved.docs };
            s.cursor = { ...saved.cursor };
        }
        return s;
    }

    function saveState() {
        if (user && state) writeKey(stateKey(user.id), JSON.stringify(state));
    }

    // --- Local data -----------------------------------------------------------------------------------
    async function localTranscripts() {
        const list = await S.archive.allEntries().catch(() => null);
        if (!list) throw new Error('Das Archiv in diesem Browser ist nicht verfügbar (privates Fenster?).');
        return new Map(list.map(e => [e.id, { version: core.transcriptVersion(e), entry: e }]));
    }

    function localDictations() {
        return new Map(S.dictation.getHistory().map(e => [e.id, { version: core.dictationVersion(e), entry: e }]));
    }

    async function localSummary() {
        const transcripts = (await S.archive.allEntries().catch(() => [])).length;
        const settings = Object.values(core.SETTINGS_SECTIONS).filter(k => readKey(k) != null).length;
        return core.importSummary({
            transcripts,
            dictations: S.dictation.getHistory().length,
            terms: S.vocabulary.getText(),
            replacements: S.dictation.getRules().filter(r => r.from.trim()),
            settings
        });
    }

    // --- Talking to the account ------------------------------------------------------------------------
    async function pull(table, since, extraIds = []) {
        const rows = [];
        for (let from = 0; ; from += PAGE_SIZE) {
            let q = client.from(table).select('id,version,entry,deleted_at,updated_at')
                .eq('user_id', user.id).order('updated_at', { ascending: true }).range(from, from + PAGE_SIZE - 1);
            if (since) q = q.gt('updated_at', since);
            const { data, error } = await q;
            if (error) throw error;
            rows.push(...data);
            if (data.length < PAGE_SIZE) break;
        }
        rows.push(...await fetchIds(table, extraIds));
        return rows;
    }

    // Particular entries, in small groups (the ids go into the URL).
    async function fetchIds(table, ids) {
        const rows = [];
        for (let i = 0; i < ids.length; i += 100) {
            const { data, error } = await client.from(table).select('id,version,entry,deleted_at,updated_at')
                .eq('user_id', user.id).in('id', ids.slice(i, i + 100));
            if (error) throw error;
            rows.push(...data);
        }
        return rows;
    }

    // Upserts in batches of moderate size: a long meeting transcript alone can be a few MB.
    async function upsertRows(table, rows, onConflict) {
        let batch = [];
        let size = 0;
        const send = async () => {
            if (!batch.length) return;
            const { error } = await client.from(table).upsert(batch, { onConflict });
            if (error) throw error;
            batch = [];
            size = 0;
        };
        for (const row of rows) {
            const n = JSON.stringify(row).length;
            if (batch.length && size + n > UPLOAD_BATCH_CHARS) await send();
            batch.push(row);
            size += n;
        }
        await send();
    }

    // One kind of record (transcripts or dictations): pull what changed there, plan, upload, apply.
    async function syncRecords(kind, { local, forUpload, applyAll, initial, historyMax = 0 }) {
        const cursor = initial ? null : state.cursor[kind] || null;
        const since = cursor ? new Date(Date.parse(cursor) - PULL_OVERLAP_MS).toISOString() : null;
        const rows = await pull(kind, since, initial ? [] : state.deferred[kind] || []);
        const remote = new Map();
        let nextCursor = cursor;
        for (const r of rows) {
            remote.set(r.id, { version: normIso(r.version), entry: r.entry, deleted: !!r.deleted_at });
            if (!nextCursor || Date.parse(r.updated_at) > Date.parse(nextCursor)) nextCursor = r.updated_at;
        }
        const known = initial ? {} : state.known[kind] || {};
        const plan = core.planRecords({ local, known, remote });

        // Deletions are screened first: a lost browser database must not empty the account.
        const screened = core.screenDeletes({ deletes: plan.uploadDeletes, known, local, historyMax });
        for (const id of screened.evicted) delete plan.known[id];
        if (screened.suspicious.length) {
            const n = screened.suspicious.length;
            const label = kind === 'transcripts' ? S.tn(n, 'Transkript', 'Transkripte') : S.tn(n, 'Diktat', 'Diktate');
            const passOn = confirm(S.t('In diesem Browser fehlen plötzlich {1}, die in deinem Konto liegen.', label) + ' '
                + S.t('Das passiert, wenn der Browser seinen Speicher geräumt hat.') + '\n\n'
                + S.t('OK: die {1} auch im Konto und auf deinen anderen Geräten löschen.', label) + '\n'
                + S.t('Abbrechen: sie aus dem Konto in diesen Browser zurückholen.'));
            if (passOn) {
                screened.deletes.push(...screened.suspicious);
            } else {
                for (const r of await fetchIds(kind, screened.suspicious)) {
                    if (r.deleted_at || !r.entry) continue;
                    plan.applyLocal.push({ id: r.id, version: normIso(r.version), entry: r.entry });
                    plan.known[r.id] = normIso(r.version);
                }
            }
        }

        const now = iso();
        await upsertRows(kind, [
            ...plan.upload.map(u => ({ user_id: user.id, id: u.id, version: u.version, entry: forUpload(u.entry), deleted_at: null })),
            ...screened.deletes.map(id => ({ user_id: user.id, id, version: now, entry: null, deleted_at: now }))
        ], 'user_id,id');

        // Taking over changes from the account; what cannot be taken over right now (the open transcript
        // with unsaved typing) is fetched again next time.
        const failed = await applyAll(plan.applyLocal, plan.removeLocal, local);
        const nextKnown = plan.known;
        for (const id of failed) {
            if (known[id] === undefined) delete nextKnown[id]; else nextKnown[id] = known[id];
        }
        state.known[kind] = nextKnown;
        state.cursor[kind] = nextCursor;
        state.deferred[kind] = [...failed];
        saveState();
        return { up: plan.upload.length + screened.deletes.length, down: plan.applyLocal.length - failed.size + plan.removeLocal.length };
    }

    async function applyTranscripts(applyList, removeList, local) {
        const failed = new Set();
        for (const a of applyList) {
            const ok = await S.archive.applyRemote(core.transcriptFromRemote(a.entry, local.get(a.id)?.entry)).catch(() => false);
            if (!ok) failed.add(a.id);
        }
        for (const id of removeList) {
            const ok = await S.archive.removeRemote(id).catch(() => false);
            if (!ok) failed.add(id);
        }
        return failed;
    }

    async function applyDictations(applyList, removeList) {
        if (!applyList.length && !removeList.length) return new Set();
        const byId = new Map(S.dictation.getHistory().map(e => [e.id, e]));
        for (const id of removeList) byId.delete(id);
        for (const a of applyList) if (a.entry) byId.set(a.id, a.entry);
        S.dictation.setHistory([...byId.values()]);
        return new Set();
    }

    async function syncGlossary() {
        const { data, error } = await client.from('glossary').select('kind,content').eq('user_id', user.id);
        if (error) throw error;
        const remote = Object.fromEntries((data || []).map(r => [r.kind, r.content]));
        const terms = core.planDoc({
            local: S.vocabulary.getText(),
            known: state.docs.terms,
            remote: 'terms' in remote ? String(remote.terms ?? '') : null,
            merge: core.mergeTerms
        });
        const replacements = core.planDoc({
            local: canon(S.dictation.getRules()),
            known: state.docs.replacements,
            remote: 'replacements' in remote ? canon(remote.replacements ?? []) : null,
            merge: core.mergeReplacements
        });
        const now = iso();
        const up = [];
        if ('upload' in terms) up.push({ user_id: user.id, kind: 'terms', content: terms.upload ?? '', version: now });
        if ('upload' in replacements) up.push({ user_id: user.id, kind: 'replacements', content: JSON.parse(replacements.upload ?? '[]'), version: now });
        if (up.length) await upsertRows('glossary', up, 'user_id,kind');
        if ('applyLocal' in terms) S.vocabulary.setText(terms.applyLocal ?? '');
        if ('applyLocal' in replacements) S.dictation.setRules(JSON.parse(replacements.applyLocal ?? '[]'));
        state.docs.terms = terms.known;
        state.docs.replacements = replacements.known;
        saveState();
        return up.length + ('applyLocal' in terms) + ('applyLocal' in replacements);
    }

    // Settings: each section separately. On the first run the account's values win (a second browser
    // takes over the settings it already has elsewhere); afterwards a change made here wins.
    async function syncSettings(initial) {
        const { data, error } = await client.from('settings').select('sections').eq('user_id', user.id).maybeSingle();
        if (error) throw error;
        const remoteSections = data?.sections && typeof data.sections === 'object' ? data.sections : {};
        const next = { ...remoteSections };
        const merge = initial ? ((l, r) => r ?? l) : (l => l);
        const now = iso();
        let upload = false;
        let applied = 0;
        const known = {};
        for (const [name, key] of Object.entries(core.SETTINGS_SECTIONS)) {
            const remoteValue = remoteSections[name] ? remoteSections[name].value ?? null : null;
            const p = core.planDoc({ local: readKey(key), known: initial ? undefined : state.docs.settings[name], remote: remoteValue, merge });
            if ('upload' in p) { next[name] = { value: p.upload, at: now }; upload = true; }
            if ('applyLocal' in p) {
                writeKey(key, p.applyLocal);
                // The terms page writes its switch back when the page is left: set the checkbox too.
                if (key === core.SETTINGS_SECTIONS.vocabularyEnabled) S.vocabulary.setEnabled(p.applyLocal !== '0');
                applied += 1;
            }
            known[name] = p.known;
        }
        if (upload) await upsertRows('settings', [{ user_id: user.id, sections: next }], 'user_id');
        state.docs.settings = known;
        saveState();
        return applied;
    }

    function describeError(err) {
        const msg = String(err?.message || err || '');
        if (err?.code === 'PGRST205' || err?.code === '42P01' || /could not find the table|relation .* does not exist/i.test(msg)) {
            return 'Die Tabellen fehlen im Supabase-Projekt. Bitte die Migration aus supabase/migrations einmal ausführen.';
        }
        if (/Failed to fetch|NetworkError|Load failed/i.test(msg)) return 'Keine Verbindung zum Konto.';
        return msg || 'Unbekannter Fehler.';
    }

    // One run. initial: the import after the first sign-in in this browser (everything both ways).
    function runSync({ initial = false } = {}) {
        if (!client || !user || (!initial && !state?.imported)) return Promise.resolve(null);
        if (running) { rerun = true; return running; }
        if (navigator.onLine === false) { lastError = 'Offline. Der Abgleich läuft, sobald wieder eine Verbindung besteht.'; render(); return Promise.resolve(null); }
        // A recording or dictation in progress is not disturbed; the next run catches up.
        if (S.recorder?.isActive?.() || S.dictation?.isActive?.()) { scheduleSync(); return Promise.resolve(null); }
        running = (async () => {
            render();
            try {
                const t = await syncRecords('transcripts', { local: await localTranscripts(), forUpload: core.transcriptForUpload, applyAll: applyTranscripts, initial });
                const d = await syncRecords('dictations', {
                    local: localDictations(), forUpload: e => e, applyAll: applyDictations, initial,
                    historyMax: S.dictationCore?.HISTORY_MAX || 50
                });
                const g = await syncGlossary();
                const settingsApplied = await syncSettings(initial);
                // Encrypted API keys, if set up and unlocked on this device. A problem there (e.g. its
                // table is missing) is shown in its own line and does not fail the rest of the sync.
                try { await S.keySync?.sync(); } catch (err) { S.keySync?.fail(err); }
                state.lastRun = iso();
                saveState();
                lastError = '';
                if (settingsApplied && !initial) {
                    S.ui.setStatus('Einstellungen von einem anderen Gerät übernommen. Lade die Seite neu, damit alle wirken.', 'info');
                }
                return { ok: true, transcripts: t, dictations: d, glossary: g, settingsApplied };
            } catch (err) {
                lastError = describeError(err);
                return { ok: false, error: lastError };
            } finally {
                running = null;
                render();
                if (rerun) { rerun = false; setTimeout(() => runSync(), 500); }
            }
        })();
        return running;
    }

    function scheduleSync() {
        if (!isSyncing()) return;
        clearTimeout(changeTimer);
        changeTimer = setTimeout(() => runSync(), CHANGE_DELAY_MS);
    }

    function startSync() {
        stopSync();
        S.keySync?.attach({ client, user });
        intervalTimer = setInterval(() => { if (document.visibilityState === 'visible') runSync(); }, SYNC_INTERVAL_MS);
        runSync();
    }

    function stopSync() {
        clearInterval(intervalTimer);
        clearTimeout(changeTimer);
        intervalTimer = null;
        changeTimer = null;
    }

    // --- First sign-in in this browser: take the local data along, once ------------------------------
    async function afterSignIn() {
        state = loadState(user.id);
        lastError = '';
        render();
        if (state.imported) return startSync();
        const summary = await localSummary();
        const nothingLocal = !summary.transcripts && !summary.dictations && !summary.terms && !summary.replacements;
        if (nothingLocal) return importLocalData();
        renderImport(summary);
        S.app.switchView('settings');
        S.ui.setStatus('Angemeldet. Übernimm jetzt einmalig die Daten aus diesem Browser in dein Konto.', 'info');
    }

    async function importLocalData() {
        if (!user) return;
        busyAction = 'import';
        render();
        state = freshState();
        const result = await runSync({ initial: true });
        busyAction = '';
        if (!result?.ok) {
            S.ui.setStatus(`Übernehmen hat nicht geklappt: ${result?.error || lastError}`, 'error');
            render();
            return;
        }
        state.imported = true;
        saveState();
        $('account-import').classList.add('hidden');
        if (result.settingsApplied) {
            S.ui.setStatus('Daten abgeglichen. Einstellungen aus deinem Konto übernommen, die Seite lädt neu.', 'success');
            setTimeout(() => location.reload(), 1500);
            return;
        }
        S.ui.setStatus('Daten aus diesem Browser und deinem Konto sind jetzt abgeglichen.', 'success');
        startSync();
    }

    function renderImport(summary) {
        const parts = [
            summary.transcripts && S.tn(summary.transcripts, 'Transkript', 'Transkripte'),
            summary.dictations && S.tn(summary.dictations, 'Diktat', 'Diktate'),
            summary.terms && S.tn(summary.terms, 'Fachbegriff', 'Fachbegriffe'),
            summary.replacements && S.tn(summary.replacements, 'Ersetzung', 'Ersetzungen'),
            summary.settings && S.t('Einstellungen')
        ].filter(Boolean);
        $('account-import-text').textContent = S.t('In diesem Browser liegen {1}. Einmalig in dein Konto übernehmen?', parts.join(', ')) + ' '
            + S.t('Was schon im Konto ist, bleibt erhalten und kommt hierher. Audio und API-Keys bleiben in diesem Browser.');
        $('account-import').classList.remove('hidden');
    }

    // --- Sign-in ---------------------------------------------------------------------------------------
    const AUTH_ERRORS = [
        [/invalid login credentials/i, 'E-Mail oder Passwort stimmt nicht.'],
        [/email not confirmed/i, 'Bitte zuerst den Bestätigungslink in deiner E-Mail öffnen.'],
        [/already registered|already been registered/i, 'Für diese E-Mail gibt es schon ein Konto. Melde dich an oder setze das Passwort zurück.'],
        [/rate limit|too many/i, 'Zu viele E-Mails in kurzer Zeit. Bitte später noch einmal versuchen.'],
        [/at least \d+ characters|password should be/i, 'Das Passwort ist zu kurz (mindestens 6 Zeichen).'],
        [/unable to validate email|invalid email|email address .* is invalid/i, 'Diese E-Mail-Adresse ist ungültig.'],
        [/not authorized/i, 'An diese Adresse darf das Projekt noch keine E-Mails schicken (ohne eigenen Mailserver nur an Team-Mitglieder).'],
        [/same password|different from the old/i, 'Das neue Passwort muss sich vom alten unterscheiden.'],
        [/signups not allowed|signup is disabled/i, 'Neue Konten sind im Moment nicht erlaubt.']
    ];
    const authMessage = err => AUTH_ERRORS.find(([re]) => re.test(err?.message || ''))?.[1] || err?.message || 'Unbekannter Fehler.';

    const email = () => $('account-email').value.trim();
    const password = () => $('account-password').value;

    async function withBusy(action, fn) {
        if (busyAction) return;
        busyAction = action;
        render();
        try { await fn(); } catch (err) { S.ui.setStatus(authMessage(err), 'error'); } finally { busyAction = ''; render(); }
    }

    function needEmail() {
        if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email())) return true;
        S.ui.setStatus('Bitte zuerst deine E-Mail-Adresse eintragen.', 'error');
        $('account-email').focus();
        return false;
    }

    const signInGoogle = () => withBusy('google', async () => {
        const { error } = await client.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: appUrl() } });
        if (error) throw error;
    });

    const signInPassword = () => withBusy('signin', async () => {
        if (!needEmail()) return;
        if (!password()) { S.ui.setStatus('Bitte das Passwort eintragen.', 'error'); return; }
        const { error } = await client.auth.signInWithPassword({ email: email(), password: password() });
        if (error) throw error;
        $('account-password').value = '';
    });

    const signUp = () => withBusy('signup', async () => {
        if (!needEmail()) return;
        if (password().length < 6) { S.ui.setStatus('Bitte ein Passwort mit mindestens 6 Zeichen wählen.', 'error'); return; }
        const { data, error } = await client.auth.signUp({ email: email(), password: password(), options: { emailRedirectTo: appUrl() } });
        if (error) throw error;
        $('account-password').value = '';
        if (!data.session) S.ui.setStatus(`Fast fertig: Wir haben einen Bestätigungslink an ${email()} geschickt. Öffne ihn in diesem Browser.`, 'success');
    });

    const sendMagicLink = () => withBusy('magic', async () => {
        if (!needEmail()) return;
        const { error } = await client.auth.signInWithOtp({ email: email(), options: { emailRedirectTo: appUrl() } });
        if (error) throw error;
        S.ui.setStatus(`Anmeldelink an ${email()} geschickt. Öffne ihn in diesem Browser (gilt eine Stunde).`, 'success');
    });

    const sendReset = () => withBusy('reset', async () => {
        if (!needEmail()) return;
        const { error } = await client.auth.resetPasswordForEmail(email(), { redirectTo: appUrl() });
        if (error) throw error;
        S.ui.setStatus(`Falls es ein Konto für ${email()} gibt, ist ein Link zum Zurücksetzen unterwegs. Öffne ihn in diesem Browser.`, 'success');
    });

    const saveNewPassword = () => withBusy('password', async () => {
        const value = $('account-new-password').value;
        if (value.length < 6) { S.ui.setStatus('Bitte ein Passwort mit mindestens 6 Zeichen wählen.', 'error'); return; }
        const { error } = await client.auth.updateUser({ password: value });
        if (error) throw error;
        $('account-new-password').value = '';
        recovering = false;
        S.ui.setStatus('Neues Passwort gespeichert.', 'success');
    });

    async function signOut() {
        stopSync();
        try { await runSync(); } catch (_) {}      // last changes up, if possible
        await client.auth.signOut({ scope: 'local' }).catch(() => {});
        S.ui.setStatus('Abgemeldet. Deine Daten bleiben in diesem Browser.', 'success');
    }

    // For "Alles zurücksetzen": forget the session in this browser, nothing else.
    async function signOutLocal() {
        stopSync();
        if (client) await client.auth.signOut({ scope: 'local' }).catch(() => {});
    }

    async function deleteCloudData() {
        if (!user) return;
        if (!confirm(S.t('Alle Daten in deinem Konto löschen (Transkripte, Diktate, Glossar, Einstellungen und verschlüsselte API-Keys)?') + ' '
            + S.t('Die Daten in diesem Browser und auf anderen Geräten bleiben dort erhalten. Das Konto selbst bleibt bestehen.'))) return;
        await withBusy('delete', async () => {
            stopSync();
            if (running) await running.catch(() => {});
            for (const table of TABLES) {
                const { error } = await client.from(table).delete().eq('user_id', user.id);
                if (error) throw new Error(describeError(error));
            }
            // The key vault comes with its own migration; a project without it has nothing to delete there.
            const vault = await client.from('key_vault').delete().eq('user_id', user.id);
            if (vault.error && vault.error.code !== 'PGRST205' && vault.error.code !== '42P01') throw new Error(describeError(vault.error));
            state = freshState();
            saveState();
            S.keySync?.attach(null);
            S.ui.setStatus('Daten im Konto gelöscht. Der Abgleich ist pausiert, bis du die Daten dieses Browsers wieder übernimmst.', 'success');
            renderImport(await localSummary());
        });
    }

    // --- Links that come back from Supabase (sign-in link, confirmation, password reset, Google) ------
    function readUrlError() {
        const params = new URLSearchParams(location.search);
        const hash = new URLSearchParams(location.hash.replace(/^#/, ''));
        const code = params.get('error_code') || hash.get('error_code');
        const desc = params.get('error_description') || hash.get('error_description');
        if (!code && !desc) return '';
        if (/otp_expired|expired/i.test(`${code} ${desc}`)) return 'Der Link ist abgelaufen oder wurde schon benutzt. Bitte einen neuen anfordern.';
        return `Anmeldung nicht möglich: ${desc || code}`;
    }

    function cleanUrl() {
        const url = new URL(location.href);
        let changed = false;
        for (const p of ['code', 'error', 'error_code', 'error_description', 'type']) {
            if (url.searchParams.has(p)) { url.searchParams.delete(p); changed = true; }
        }
        if (/access_token|error_description|error_code/.test(url.hash)) { url.hash = ''; changed = true; }
        if (changed) history.replaceState(null, '', url.pathname + url.search + url.hash);
    }

    // --- Page ------------------------------------------------------------------------------------------
    function render() {
        const reason = unavailableReason();
        $('account-unavailable').classList.toggle('hidden', !reason);
        $('account-unavailable').textContent = reason;
        const showRecovery = !reason && !!user && recovering;
        $('account-signed-out').classList.toggle('hidden', !!reason || !!user);
        $('account-recovery').classList.toggle('hidden', !showRecovery);
        $('account-signed-in').classList.toggle('hidden', !!reason || !user || showRecovery);

        const busy = !!busyAction;
        for (const id of ['account-google', 'account-signin', 'account-signup', 'account-magic', 'account-forgot',
            'account-save-password', 'account-sync-now', 'account-signout', 'account-delete-cloud', 'account-import-ok']) {
            const node = $(id);
            if (node) node.disabled = busy || (id === 'account-sync-now' && (!!running || !isSyncing()));
        }
        if (!user) return;
        $('account-user').textContent = user.email || 'Google-Konto';
        let status;
        if (!state?.imported) status = busyAction === 'import' ? 'Übernehme die Daten …' : 'Der Abgleich startet, sobald du die Daten dieses Browsers übernimmst.';
        else if (running) status = 'Gleiche ab …';
        else if (lastError) status = `Letzter Abgleich fehlgeschlagen: ${lastError}`;
        else if (state.lastRun) status = `Zuletzt abgeglichen: ${new Date(state.lastRun).toLocaleString(S.i18n.locale, { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}`;
        else status = 'Noch nicht abgeglichen.';
        $('account-sync-status').textContent = status;
        $('account-import').classList.toggle('hidden', !!state?.imported || $('account-import-text').textContent === '');
        S.keySync?.render();
    }

    function init() {
        const reason = unavailableReason();
        render();
        if (reason) return;

        const urlError = readUrlError();
        client = window.supabase.createClient(S.cloudConfig.url, S.cloudConfig.publishableKey, {
            auth: { flowType: 'pkce', detectSessionInUrl: true, persistSession: true, autoRefreshToken: true, storageKey: 'unisono-auth' }
        });
        client.auth.onAuthStateChange((event, session) => {
            // Supabase asks not to call it again from inside this callback: continue afterwards.
            setTimeout(() => {
                const previous = user?.id || null;
                user = session?.user || null;
                if (event === 'PASSWORD_RECOVERY') {
                    recovering = true;
                    S.app.switchView('settings');
                    S.ui.setStatus('Lege jetzt ein neues Passwort fest.', 'info');
                }
                if (event === 'SIGNED_IN' || event === 'INITIAL_SESSION' || event === 'PASSWORD_RECOVERY') cleanUrl();
                if (user && user.id !== previous) afterSignIn();
                if (!user && previous) { stopSync(); state = null; recovering = false; S.keySync?.attach(null); }
                render();
            }, 0);
        });
        if (urlError) { S.ui.setStatus(urlError, 'error'); cleanUrl(); }

        $('account-google').addEventListener('click', signInGoogle);
        $('account-signin').addEventListener('click', signInPassword);
        $('account-signup').addEventListener('click', signUp);
        $('account-magic').addEventListener('click', sendMagicLink);
        $('account-forgot').addEventListener('click', sendReset);
        $('account-password').addEventListener('keydown', e => { if (e.key === 'Enter') signInPassword(); });
        $('account-save-password').addEventListener('click', saveNewPassword);
        $('account-sync-now').addEventListener('click', async () => {
            const result = await runSync();
            if (result?.ok) S.ui.setStatus('Abgeglichen.', 'success');
            else if (result) S.ui.setStatus(`Abgleich fehlgeschlagen: ${result.error}`, 'error');
        });
        $('account-signout').addEventListener('click', signOut);
        $('account-delete-cloud').addEventListener('click', deleteCloudData);
        $('account-import-ok').addEventListener('click', importLocalData);
        $('account-import-later').addEventListener('click', () => {
            $('account-import').classList.add('hidden');
            S.ui.setStatus('Der Abgleich bleibt aus, bis du die Daten übernimmst (Einstellungen › Konto und Sync).', 'info');
        });

        // Changes here go up a few seconds later; coming back to the tab fetches what changed elsewhere.
        S.archive.onChange(scheduleSync);
        S.vocabulary.onChange(scheduleSync);
        S.keys?.onChange(scheduleSync);
        document.addEventListener('visibilitychange', () => { if (isSyncing()) runSync(); });
        window.addEventListener('online', () => { if (isSyncing()) runSync(); });
    }

    S.cloud = { init, isSignedIn: () => !!user, isSyncing, runSync, signOutLocal };
})(window.Unisono);
