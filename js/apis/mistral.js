/*
 * Mistral Voxtral: one synchronous multipart request to /v1/audio/transcriptions.
 *
 * Voxtral 3 and 3.1 return speaker-labelled segments when asked for diarization and segment timestamps
 * (there are no word timestamps; asking for them is an error). Parameters as documented on
 * https://docs.mistral.ai/studio/audio/speech-to-text/transcribe-files (read on 2026-12-22).
 *
 * The region is chosen in the key row, EU unless the user picks Global. A model the EU endpoint does not
 * offer ends in a message; the request never moves to the global endpoint by itself.
 */
window.Unisono = window.Unisono || {};
(function (S) {
    const HOSTS = { eu: 'https://api.eu.mistral.ai', global: 'https://api.mistral.ai' };
    const region = () => S.providerSettings.get('mistral', 'region') === 'global' ? 'global' : 'eu';
    const base = () => HOSTS[region()] + '/v1';
    const bearer = key => ({ 'Authorization': 'Bearer ' + key });

    // Voxtral 3.1 (Dezember 2026, Public Preview): Small ist der Standard und am genauesten, Mini schneller.
    // Die API nimmt die 3er-Namen ohne „-0“. Ein gespeichertes, nicht mehr geführtes Modell landet beim ersten der Liste.
    const MODELS = [
        { id: 'voxtral-small-transcribe-3-1', name: 'Voxtral Small Transcribe 3.1 (Preview, genauestes Modell)' },
        { id: 'voxtral-mini-transcribe-3-1', name: 'Voxtral Mini Transcribe 3.1 (Preview, schneller)' },
        { id: 'voxtral-mini-transcribe-3', name: 'Voxtral Mini Transcribe 3' },
        { id: 'voxtral-small-transcribe-3', name: 'Voxtral Small Transcribe 3' }
    ];

    // Every id and alias in the answer of GET /v1/models; null when the answer is not a list.
    function offered(answer) {
        if (!Array.isArray(answer?.data)) return null;
        return new Set(answer.data.flatMap(m => [m.id, ...(m.aliases || [])]));
    }

    // Mistral's errors in words the user can act on. Anything else keeps the API's own message.
    function explain(err) {
        const type = String(err?.data?.type || err?.data?.error?.type || '');
        if (err?.status === 401 || err?.status === 403) return new Error('Mistral lehnt den API-Key ab: ungültig oder ohne Berechtigung. Bitte unter „API-Keys“ prüfen.');
        if (err?.status === 402 || err?.status === 429) return new Error('Das Limit bei Mistral ist erreicht (zu viele Anfragen oder Kontingent aufgebraucht). Bitte kurz warten oder den Plan in der Mistral-Konsole prüfen.');
        if (err?.status === 413) return new Error('Die Datei ist zu groß für Mistral (höchstens 2 GB). Bitte die Datei kürzen, teilen oder als MP3 speichern.');
        if (type === 'invalid_request_prompt_too_long') return new Error('Die Aufnahme ist zusammen mit den Fachbegriffen zu lang für Mistral. Bitte die Datei teilen oder die Fachbegriffsliste kürzen.');
        return err;
    }

    // The EU endpoint offers only some models. Asked once per key and page load, before any audio is sent.
    const euLists = new Map();
    async function checkEuModel(key, model, signal) {
        let models = euLists.get(key);
        if (!models) {
            models = offered(await S.http.fetchJson(HOSTS.eu + '/v1/models', { headers: bearer(key), signal }, 'Mistral'));
            if (models) euLists.set(key, models);
        }
        if (models && !models.has(model)) {
            throw new Error(`Das Modell „${model}“ gibt es am EU-Endpunkt von Mistral nicht. Es wurde nichts gesendet. Bitte ein anderes Modell wählen oder unter „API-Keys“ die Region auf „Global“ stellen.`);
        }
    }

    function buildForm(file, { model, language = 'de', diarize, vocabulary }) {
        const form = new FormData();
        form.append('model', model);
        form.append('file', file);
        if (language && language !== 'auto') form.append('language', language.split('-')[0]);
        form.append('timestamp_granularities', 'segment');   // needed for diarize; "word" is refused
        if (diarize) form.append('diarize', 'true');
        for (const term of vocabulary || []) form.append('context_bias', term);
        return form;
    }

    async function transcribe(file, options) {
        const { key, model, diarize, signal, onStage, onUpload } = options;
        // Read once: a change of the region while the check runs must not redirect this file.
        const target = region();
        const form = buildForm(file, options);
        let raw;
        try {
            if (target === 'eu') await checkEuModel(key, model, signal);
            onStage('upload', `Sende Audio an Mistral Voxtral (${model}) …`);
            // Synchronous: the answer arrives once Mistral has processed the whole file.
            raw = await S.http.send(HOSTS[target] + '/v1/audio/transcriptions', {
                headers: bearer(key),
                body: form,
                signal,
                onUpload,
                onUploaded: () => onStage('process', 'Mistral verarbeitet das Audio …')
            }, 'Mistral');
        } catch (err) {
            throw explain(err);
        }

        let segments = (raw.segments || []).map(s => {
            const idx = diarize && s.speaker_id != null ? parseInt(String(s.speaker_id).replace(/\D/g, ''), 10) : NaN;
            return {
                speaker: Number.isNaN(idx) ? null : S.speakerLetter(idx),
                start: s.start,
                end: s.end,
                text: (s.text || '').trim()
            };
        });
        if (!segments.length) segments = S.http.fallbackSegment(raw.text);
        return { raw, segments };
    }

    S.apis.mistral = {
        label: 'Mistral (Voxtral)',
        description: 'Europäischer Anbieter, schnell und günstig. Derselbe Key dient zum Aufräumen.',
        icon: 'graphic_eq',
        models: MODELS,
        keyUrl: 'https://console.mistral.ai/api-keys',
        keyGuide: {
            steps: [
                'Auf console.mistral.ai ein Konto anlegen.',
                'Einen Plan wählen: „Experiment“ ist kostenlos (Telefonnummer wird bestätigt), „Scale“ wird nach Verbrauch abgerechnet.',
                '„API Keys“ öffnen, „Create new key“ wählen und den Key sofort kopieren.',
                'Hier einfügen. Ein neuer Key ist manchmal erst nach wenigen Minuten aktiv.'
            ],
            note: 'Mistral sitzt in Frankreich (EU).'
        },
        settings: [{
            field: 'region', label: 'Region', options: [['', 'EU'], ['global', 'Global']],
            note: 'Gilt für Dateien und Diktate. EU kostet laut Mistral etwa 10 % mehr. „Live mitschreiben“ und das Aufräumen mit Mistral nutzen immer den globalen Endpunkt, für den Mistral keinen Verarbeitungsort zusagt.'
        }],
        usesEu: () => region() === 'eu',
        // Voxtral 3 takes phrases and has no fixed number of terms; they share the model's context with the audio.
        vocabularySupport: () => ({}),
        limits: () => ({ maxBytes: 2 * 1024 * 1024 * 1024 }),
        test: key => ({
            url: base() + '/models',
            headers: bearer(key),
            check: answer => {
                const models = offered(answer);
                const missing = models ? MODELS.filter(m => !models.has(m.id)).map(m => m.id) : [];
                if (!missing.length || region() !== 'eu') return null;
                return {
                    ok: missing.length < MODELS.length,
                    message: `Key gültig. Am EU-Endpunkt fehlen: ${missing.join(', ')}. Dafür die Region auf „Global“ stellen oder ein anderes Modell wählen.`
                };
            }
        }),
        transcribe
    };
    S.mistralCore = { buildForm, offered, explain };
})(window.Unisono);
