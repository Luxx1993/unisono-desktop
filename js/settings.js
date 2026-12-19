/*
 * Settings pages: "Einstellungen" (appearance, data & privacy) and the jump targets of
 * open(tab) for the API keys and vocabulary pages.
 *
 * The key list and the vocabulary editor are filled by app.js and vocabulary.js (they only
 * look up their element IDs); this module owns the appearance switch and the data panel.
 */
window.Unisono = window.Unisono || {};

(function (S) {
    const $ = id => document.getElementById(id);
    // Former dialog tabs → pages
    const PAGES = { keys: 'keys', vocab: 'vocab', appearance: 'settings', data: 'settings', settings: 'settings' };
    const MODE_LABELS = { light: 'Hell', dark: 'Dunkel', system: 'Wie System' };

    let options = {};

    function open(tab = 'keys') {
        S.app.switchView(PAGES[tab] || 'keys');
    }

    function isShown() {
        return !$('view-settings').classList.contains('hidden');
    }

    // --- Appearance ---
    function renderAppearance() {
        const { mode } = S.appearance.get();
        $('mode-options').replaceChildren(...S.appearance.MODES.map(id => {
            const button = document.createElement('button');
            button.type = 'button';
            button.setAttribute('role', 'radio');
            button.setAttribute('aria-checked', String(id === mode));
            button.textContent = MODE_LABELS[id];
            button.addEventListener('click', () => S.appearance.setMode(id));
            return button;
        }));
    }

    // --- Interface language: names in their own language, so nobody is stuck in one they cannot read ---
    function renderLanguage() {
        const select = $('ui-language');
        select.setAttribute('data-i18n-skip', '');
        select.replaceChildren(...Object.entries(S.i18n.LANGUAGES).map(([id, name]) => new Option(name, id, false, id === S.i18n.lang)));
        select.addEventListener('change', () => S.i18n.setLang(select.value));
    }

    // --- Data & privacy ---
    async function refreshData() {
        const { saved, total } = options.keyCount();
        $('data-keys-info').textContent = saved
            ? `${saved} von ${total} Keys in diesem Browser gespeichert.`
            : 'Keine Keys gespeichert.';
        $('clear-keys').disabled = !saved;

        const { segments, fileName } = S.state.get();
        $('data-session-info').textContent = segments.length
            ? `${fileName || S.t('Ohne Namen')} · ${S.tn(segments.length, 'Abschnitt', 'Abschnitte')}. ${S.t('Wird beim nächsten Öffnen wiederhergestellt.')}`
            : 'Kein Transkript gespeichert.';
        $('clear-session').disabled = !segments.length;

        const archived = S.archive?.count() || 0;
        const queued = S.archive?.pendingCount() || 0;
        $('data-archive-info').textContent = S.archive && !S.archive.isAvailable()
            ? 'Der Browser erlaubt hier keinen Speicher (z. B. privates Fenster). Das Archiv ist aus.'
            : (archived ? S.t('Im Archiv: {1}.', S.tn(archived, 'Transkript', 'Transkripte')) : S.t('Das Archiv ist leer.'))
              + (queued ? ' ' + S.t('Warten auf die Transkription: {1}.', S.tn(queued, 'Aufnahme', 'Aufnahmen')) : '');
        $('clear-archive').disabled = !archived;

        const dictations = S.dictation.historyCount();
        $('data-dictation-info').textContent = dictations
            ? S.t('In diesem Browser gespeichert: {1}.', S.tn(dictations, 'Diktat', 'Diktate'))
            : 'Kein Verlauf gespeichert.';
        $('clear-dictation').disabled = !dictations;

        const { projects, people } = S.people.count();
        $('data-projects-info').textContent = projects
            ? S.t('{1} mit {2}.', S.tn(projects, 'Projekt', 'Projekte'), S.tn(people, 'Person', 'Personen'))
            : 'Keine Projekte angelegt.';
        $('clear-projects').disabled = !projects;

        const counted = S.dictation.statsCount();
        $('data-stats-info').textContent = counted
            ? S.t('In der Statistik: {1}.', S.tn(counted, 'Eintrag', 'Einträge'))
            : 'Keine Statistik gespeichert.';
        $('clear-stats').disabled = !counted;

        if (S.recorder.isActive()) {
            $('data-recording-info').textContent = 'Gerade läuft eine Aufnahme – die Sicherung wird gebraucht.';
            $('clear-recordings').disabled = true;
            return;
        }
        const backup = await S.recordingBackup.find();
        $('data-recording-info').textContent = backup
            ? `Eine unterbrochene Aufnahme (${sizeLabel(backup.blob.size)}) ist gesichert.`
            : 'Keine Sicherung vorhanden. Während einer Aufnahme wird sie laufend angelegt und nach dem Stoppen gelöscht.';
        $('clear-recordings').disabled = !backup;
    }

    function sizeLabel(bytes) {
        const kb = bytes / 1024;
        return kb < 1024 ? `${Math.max(1, Math.round(kb))} KB` : `${(kb / 1024).toFixed(1).replace('.', ',')} MB`;
    }

    function clearSession() {
        if (!confirm('Das gespeicherte Transkript mit allen Änderungen löschen? Exportierte Dateien bleiben erhalten.')) return;
        S.state.clear();
        S.ui.setStatus('Gespeichertes Transkript gelöscht.', 'success');
        refreshData();
    }

    function clearDictation() {
        if (!confirm('Den Verlauf der Diktate in diesem Browser löschen?')) return;
        S.dictation.clearHistory();
        S.ui.setStatus('Diktat-Verlauf gelöscht.', 'success');
        refreshData();
    }

    function clearStats() {
        if (!confirm('Die Statistik der Diktate zurücksetzen?')) return;
        S.dictation.clearStats();
        S.ui.setStatus('Diktat-Statistik gelöscht.', 'success');
        refreshData();
    }

    async function clearRecordings() {
        if (!confirm('Die Sicherung der unterbrochenen Aufnahme endgültig löschen?')) return;
        await S.recorder.discardBackup();
        S.ui.setStatus('Aufnahme-Sicherung gelöscht.', 'success');
        refreshData();
    }

    async function resetAll() {
        if (S.recorder.isActive() || S.dictation.isActive()) return S.ui.setStatus('Bitte zuerst die laufende Aufnahme beenden.', 'error');
        if (!confirm('Wirklich alles in diesem Browser löschen – Keys, Transkript, Archiv mit Warteschlange, Projekte, Aufnahme-Sicherung, Fachbegriffe, Ersetzungen, Diktat-Verlauf, Diktat-Statistik und Einstellungen? Ein angemeldetes Konto wird abgemeldet, seine Daten bleiben im Konto.')) return;
        await S.cloud?.signOutLocal?.();
        S.state.clear();
        $('vocab-text').value = '';
        await S.recorder.discardBackup();
        // The archive with its queue, as the question says. (This line used to sit in clearRecordings,
        // where it threw the whole archive away when only the recording backup was meant.)
        await new Promise(resolve => { try { const r = indexedDB.deleteDatabase('unisono-archive'); r.onsuccess = r.onerror = r.onblocked = resolve; } catch (_) { resolve(); } });
        // The device keys of the encrypted key sync.
        await new Promise(resolve => { try { const r = indexedDB.deleteDatabase('unisono-vault'); r.onsuccess = r.onerror = r.onblocked = resolve; } catch (_) { resolve(); } });
        try {
            Object.keys(localStorage).filter(k => k.startsWith('unisono_')).forEach(k => localStorage.removeItem(k));
        } catch (_) {}
        location.reload();
    }

    function init(opts) {
        options = opts;
        $('clear-session').addEventListener('click', clearSession);
        $('clear-dictation').addEventListener('click', clearDictation);
        $('clear-stats').addEventListener('click', clearStats);
        $('clear-recordings').addEventListener('click', clearRecordings);
        $('clear-archive').addEventListener('click', () => S.archive.clearAll());
        $('clear-projects').addEventListener('click', () => {
            if (!confirm('Alle Projekte und Personen aus diesem Browser löschen? Transkripte bleiben erhalten.')) return;
            S.people.clearAll();
            refreshData();
            S.ui.setStatus('Projekte und Personen gelöscht.', 'success');
        });
        $('reset-all').addEventListener('click', resetAll);

        renderAppearance();
        S.appearance.onChange(renderAppearance);
        renderLanguage();
    }

    S.settings = { init, open, refresh: () => isShown() && refreshData(), refreshData };
})(window.Unisono);
