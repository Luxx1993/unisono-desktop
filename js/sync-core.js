/*
 * Account sync without any DOM or network: which entries go up, which come down, who wins a conflict,
 * how the glossary is merged, and what a backup file contains.
 *
 * Model: Unisono stays local-first. The browser keeps every entry in its own storage as before; the
 * account holds a copy. For each account the browser remembers what was in sync after the last run
 * ("known": entry id → version, document → hash). A run compares three things per entry: the local
 * entry, the known state and what the account changed since the last run. From that follows whether
 * the entry was changed here (upload), there (take over), on both sides (the newer one wins) or deleted
 * on one side (the deletion is passed on, unless the other side changed the entry since).
 *
 * Records (transcripts, dictations) carry a version: the time of their last edit (ISO string).
 * Documents (glossary, each settings section) are compared by content hash.
 *
 * Kept free of the page so it can be tested with plain Node (tests/sync-core.test.js).
 * In the browser it is available as Unisono.syncCore.
 */
(function (root) {
    // Settings that follow the account: section name → localStorage key. Values are synced as the
    // stored strings, so every module keeps reading its own key as before. API keys are not here and
    // never leave the browser; neither do device-only things (open transcript, selected project).
    const SETTINGS_SECTIONS = {
        appearance: 'unisono_appearance',
        transcription: 'unisono_config',
        providers: 'unisono_provider_settings',
        dictation: 'unisono_dictation',
        styles: 'unisono_dictation_styles',
        stats: 'unisono_dictation_stats',
        projects: 'unisono_projects',
        vocabularyEnabled: 'unisono_vocabulary_enabled',
        meetingModule: 'unisono_module_meeting',
        summaryMode: 'unisono_summary_mode'
    };

    // Above this size a transcript goes up without the provider's raw answer (kept locally).
    const MAX_TRANSCRIPT_CHARS = 3500000;

    // FNV-1a, 32 bit: enough to notice that a document changed.
    function hash(value) {
        const str = value == null ? '\u0000null' : String(value);
        let h = 0x811c9dc5;
        for (let i = 0; i < str.length; i++) {
            h ^= str.charCodeAt(i);
            h = Math.imul(h, 0x01000193) >>> 0;
        }
        return h.toString(16).padStart(8, '0') + ':' + str.length;
    }

    const time = v => { const t = Date.parse(v); return Number.isFinite(t) ? t : 0; };

    /*
     * Plans one run for a kind of record.
     *   local:  Map id → { version, entry }   everything stored in this browser
     *   known:  { id: version }                in sync after the last run (both sides had this version)
     *   remote: Map id → { version, entry, deleted }   what the account changed since the last run
     *           (on the first run: everything the account has)
     * Returns what to do and the known state after the run, if every upload succeeds.
     */
    function planRecords({ local, known = {}, remote }) {
        const upload = [];          // { id, version, entry }
        const uploadDeletes = [];   // id
        const applyLocal = [];      // { id, version, entry }
        const removeLocal = [];     // id
        const nextKnown = { ...known };
        const ids = new Set([...local.keys(), ...Object.keys(known), ...remote.keys()]);

        for (const id of ids) {
            const L = local.get(id);
            const K = known[id];
            const R = remote.get(id);
            const localChanged = L ? L.version !== K : K !== undefined;
            // An echo of our own upload is no change on the other side.
            const remoteChanged = !!R && (R.deleted ? K !== undefined || !!L : R.version !== K);

            if (!remoteChanged) {
                if (!localChanged) continue;
                if (L) { upload.push({ id, version: L.version, entry: L.entry }); nextKnown[id] = L.version; }
                else { uploadDeletes.push(id); delete nextKnown[id]; }
                continue;
            }

            if (R.deleted) {
                if (L && localChanged && K !== undefined) {
                    // Edited here after it was deleted there: keep the edit.
                    upload.push({ id, version: L.version, entry: L.entry });
                    nextKnown[id] = L.version;
                } else if (L && K === undefined) {
                    // Never in sync (e.g. first run) and deleted there: this browser's copy stays and goes up.
                    upload.push({ id, version: L.version, entry: L.entry });
                    nextKnown[id] = L.version;
                } else {
                    if (L) removeLocal.push(id);
                    delete nextKnown[id];
                }
                continue;
            }

            // Changed there.
            if (!localChanged) {
                applyLocal.push({ id, version: R.version, entry: R.entry });
                nextKnown[id] = R.version;
            } else if (!L) {
                // Deleted here, edited there: the edit wins, the entry comes back.
                applyLocal.push({ id, version: R.version, entry: R.entry });
                nextKnown[id] = R.version;
            } else if (L.version === R.version) {
                nextKnown[id] = L.version;
            } else if (time(R.version) > time(L.version)) {
                applyLocal.push({ id, version: R.version, entry: R.entry });
                nextKnown[id] = R.version;
            } else {
                upload.push({ id, version: L.version, entry: L.entry });
                nextKnown[id] = L.version;
            }
        }
        return { upload, uploadDeletes, applyLocal, removeLocal, known: nextKnown };
    }

    /*
     * Plans one run for a document (a string, or null when absent).
     *   local:  current value here       known: hash after the last run (undefined: never synced)
     *   remote: current value there      merge(local, remote): value when both changed
     */
    function planDoc({ local, known, remote, merge }) {
        const lh = hash(local);
        const rh = hash(remote);
        const localChanged = lh !== known;
        const remoteChanged = rh !== known;
        if (!localChanged && !remoteChanged) return { known };
        if (lh === rh) return { known: lh };
        if (localChanged && !remoteChanged) return { upload: local, known: lh };
        if (!localChanged && remoteChanged) return { applyLocal: remote, known: rh };
        const merged = merge ? merge(local, remote) : local;
        const mh = hash(merged);
        const out = { known: mh };
        if (mh !== rh) out.upload = merged;
        if (mh !== lh) out.applyLocal = merged;
        return out;
    }

    /*
     * Deletions found by planRecords, screened before they reach the account and every other device:
     *   - evicted: dictations that only dropped off the end of a full history (it keeps the newest
     *     historyMax entries). Not deleted anywhere, just no longer tracked here.
     *   - suspicious: many entries gone at once (at least MASS_DELETE_MIN and more than half of what was in
     *     sync). That is what a browser looks like after it evicted its storage or a database was lost,
     *     so the user is asked before the account follows.
     *   - deletes: the rest, passed on as usual.
     */
    const MASS_DELETE_MIN = 3;

    function screenDeletes({ deletes, known, local, historyMax = 0 }) {
        let rest = [...deletes];
        const evicted = [];
        if (historyMax && local.size >= historyMax) {
            const oldest = Math.min(...[...local.values()].map(l => time(l.version)));
            rest = rest.filter(id => {
                if (time(known[id]) <= oldest) { evicted.push(id); return false; }
                return true;
            });
        }
        const knownCount = Object.keys(known).length;
        if (rest.length >= MASS_DELETE_MIN && rest.length > knownCount / 2) {
            return { deletes: [], evicted, suspicious: rest };
        }
        return { deletes: rest, evicted, suspicious: [] };
    }

    // --- Glossary --------------------------------------------------------------------------------
    // The terms text as typed (comments and order stay). Both sides changed: this browser's text stays
    // as it is, terms only the other side has are added at the end.
    const termKey = line => line.trim().replace(/\s+/g, ' ').toLocaleLowerCase('de');
    const isTerm = line => !!line.trim() && !line.trim().startsWith('#');

    function mergeTerms(local, remote) {
        if (local == null) return remote;
        if (remote == null) return local;
        const have = new Set(local.split(/\r?\n/).filter(isTerm).map(termKey));
        const added = [];
        for (const line of remote.split(/\r?\n/)) {
            if (!isTerm(line) || have.has(termKey(line))) continue;
            have.add(termKey(line));
            added.push(line.trim().replace(/\s+/g, ' '));
        }
        if (!added.length) return local;
        const head = local.replace(/\s+$/, '');
        return (head ? head + '\n' : '') + added.join('\n');
    }

    // Replacement rules (JSON array of { from, to, wholeWord, matchCase }): union, this browser's order first.
    function mergeReplacements(local, remote) {
        if (local == null) return remote;
        if (remote == null) return local;
        let a, b;
        try { a = JSON.parse(local); b = JSON.parse(remote); } catch (_) { return local; }
        if (!Array.isArray(a) || !Array.isArray(b)) return local;
        const key = r => `${r?.from ?? ''}\u0000${r?.to ?? ''}`;
        const have = new Set(a.map(key));
        const extra = b.filter(r => !have.has(key(r)));
        return extra.length ? JSON.stringify([...a, ...extra]) : local;
    }

    // --- Transcripts -----------------------------------------------------------------------------
    // What goes up: the archive entry without what only exists in this browser (the audio flag), and
    // without the provider's raw answer when the entry would get too large.
    function transcriptForUpload(entry) {
        const { hasAudio, ...rest } = entry || {};
        let out = rest;
        if (JSON.stringify(out).length > MAX_TRANSCRIPT_CHARS && out.data && out.data.raw != null) {
            out = { ...out, data: { ...out.data, raw: null }, rawOmitted: true };
        }
        return out;
    }

    // An entry from the account, merged with this browser's copy: the audio flag stays local, and a
    // raw answer that was left out on the way up is kept from the local copy.
    function transcriptFromRemote(remote, localEntry) {
        const out = { ...remote, hasAudio: !!localEntry?.hasAudio };
        delete out.rawOmitted;
        if (remote?.rawOmitted && localEntry?.data?.raw != null && out.data) {
            out.data = { ...out.data, raw: localEntry.data.raw };
        }
        return out;
    }

    const transcriptVersion = entry => entry?.updatedAt || entry?.createdAt || new Date(0).toISOString();
    // The time of the last change: an edit (editedAt, set by diktat on Android), else the dictation itself.
    const dictationVersion = entry => new Date(Number(entry?.editedAt) || Number(entry?.at) || 0).toISOString();

    // --- Backup ----------------------------------------------------------------------------------
    // One JSON file with everything Unisono keeps, except API keys and audio.
    function buildBackup({ transcripts = [], dictations = [], glossary = {}, settings = {}, openTranscript = null, exportedAt = new Date().toISOString() }) {
        return {
            format: 'unisono-backup',
            version: 1,
            exportedAt,
            note: 'Ohne API-Keys und ohne Audio.',
            transcripts: transcripts.map(e => { const { hasAudio, ...rest } = e || {}; return rest; }),
            dictations,
            glossary: {
                terms: glossary.terms ?? '',
                replacements: glossary.replacements ?? []
            },
            settings,
            openTranscript
        };
    }

    // Counts for the import question after the first sign-in.
    function importSummary({ transcripts = 0, dictations = 0, terms = '', replacements = [], settings = 0 }) {
        const termCount = String(terms || '').split(/\r?\n/).filter(isTerm).length;
        return { transcripts, dictations, terms: termCount, replacements: replacements.length, settings };
    }

    const api = {
        SETTINGS_SECTIONS, MAX_TRANSCRIPT_CHARS,
        hash, planRecords, planDoc, screenDeletes, mergeTerms, mergeReplacements,
        transcriptForUpload, transcriptFromRemote, transcriptVersion, dictationVersion,
        buildBackup, importSummary
    };

    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (root) {
        root.Unisono = root.Unisono || {};
        root.Unisono.syncCore = api;
    }
})(typeof window !== 'undefined' ? window : null);
