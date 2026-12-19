/*
 * "Alle Daten sichern": one JSON file with everything Unisono keeps in this browser – archive
 * transcripts, the open transcript, dictation history, glossary (terms and replacements), projects and
 * settings. Without API keys and without audio. Works with and without an account.
 */
window.Unisono = window.Unisono || {};
(function (S) {
    const core = S.syncCore;
    const read = key => { try { return localStorage.getItem(key); } catch (_) { return null; } };

    async function exportAll() {
        const transcripts = await S.archive.allEntries().catch(() => []);
        // Settings as stored (strings), so a later restore can write them back unchanged.
        const settings = {};
        for (const [name, key] of Object.entries(core.SETTINGS_SECTIONS)) {
            const value = read(key);
            if (value != null) settings[name] = value;
        }
        let openTranscript = null;
        try { openTranscript = JSON.parse(read('unisono_session') || 'null'); } catch (_) {}
        const dictations = S.dictation.getHistory();
        const backup = core.buildBackup({
            transcripts,
            dictations,
            glossary: { terms: S.vocabulary.getText(), replacements: S.dictation.getRules() },
            settings,
            openTranscript
        });
        const day = new Date().toISOString().slice(0, 10);
        S.export.download(JSON.stringify(backup, null, 2), `unisono-sicherung-${day}.json`, 'application/json;charset=utf-8');
        const terms = core.importSummary({ terms: S.vocabulary.getText() }).terms;
        S.ui.setStatus(S.t('Sicherung gespeichert: {1}, {2}, {3} und die Einstellungen. Ohne API-Keys und Audio.',
            S.tn(transcripts.length, 'Transkript', 'Transkripte'), S.tn(dictations.length, 'Diktat', 'Diktate'), S.tn(terms, 'Fachbegriff', 'Fachbegriffe')), 'success');
    }

    function init() {
        document.getElementById('export-all')?.addEventListener('click', exportAll);
    }

    S.backup = { init, exportAll };
})(window.Unisono);
