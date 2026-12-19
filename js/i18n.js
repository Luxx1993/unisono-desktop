/*
 * Interface language: Deutsch (the source), English, Français, Español, Italiano.
 *
 * The German texts stay in the code and are the keys. The rows in js/i18n/*.js give each one in the
 * four other languages. Loaded without `defer` in <head>; for another language it writes the row files
 * right after itself, so they are there before the page is parsed.
 *
 * Two ways in:
 *   - The page: after DOMContentLoaded every text node and the attributes in ATTRS are translated,
 *     and a MutationObserver does the same for everything the modules add or change later. A key may
 *     hold placeholders {1}, {2} … (from a template literal's ${…}); a placeholder's own text is
 *     looked up again, so "Umformuliert · 12 Wörter" finds "Umformuliert" too.
 *   - The code: S.i18n.t('Text mit {1}', value) for texts that never reach the page as they are
 *     (alert, confirm, export files, joined sentences), S.i18n.n(3, 'Transkript', 'Transkripte')
 *     for a count with its word.
 * Elements with data-i18n-skip (transcripts, dictated text, names) are left alone.
 */
window.Unisono = window.Unisono || {};

(function (S) {
    const LANGUAGES = { de: 'Deutsch', en: 'English', fr: 'Français', es: 'Español', it: 'Italiano' };
    const LOCALES = { de: 'de-DE', en: 'en-GB', fr: 'fr-FR', es: 'es-ES', it: 'it-IT' };
    const COLUMN = { en: 0, fr: 1, es: 2, it: 3 };
    // Row files in js/i18n/, by area. Each calls Unisono.i18n.rows([[de, en, fr, es, it], …]).
    const FILES = ['page', 'app', 'engines', 'dictation', 'archive', 'account', 'tools'];
    const STORAGE_KEY = 'unisono_lang';
    const ATTRS = ['title', 'placeholder', 'aria-label', 'alt', 'label', 'data-tip', 'content'];

    function chosen() {
        let saved = null;
        try { saved = localStorage.getItem(STORAGE_KEY); } catch (_) {}
        if (saved && LANGUAGES[saved]) return saved;
        for (const tag of navigator.languages || [navigator.language || 'de']) {
            const base = String(tag).slice(0, 2).toLowerCase();
            if (LANGUAGES[base]) return base;
        }
        return 'en';
    }

    const lang = chosen();
    const exact = new Map();     // squeezed German text → translation
    const patterns = [];         // { re, anchor, out } for keys with {1}, {2} …
    let observer = null;
    const written = new WeakMap();   // node → the text we put there, so our own change is not translated again

    const squeeze = s => s.replace(/\s+/g, ' ').trim();
    const escapeRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

    function addRow(de, out) {
        const key = squeeze(de);
        if (!key || out == null || out === '') return;
        exact.set(key, out);
        if (!/\{\d+\}/.test(key)) return;
        const parts = key.split(/(\{\d+\})/);
        const order = [];
        const source = parts.map(p => {
            const m = p.match(/^\{(\d+)\}$/);
            if (!m) return escapeRe(p);
            order.push(m[1]);
            return '([\\s\\S]+?)';
        }).join('');
        const anchor = parts.filter(p => !/^\{\d+\}$/.test(p)).sort((a, b) => b.length - a.length)[0] || '';
        patterns.push({ re: new RegExp('^' + source + '$'), anchor, order, out, literal: anchor.length });
    }

    function fill(text, values) {
        return text.replace(/\{(\d+)\}/g, (m, i) => (values[i] !== undefined ? values[i] : m));
    }

    // The translation of one squeezed text, or null.
    function lookup(key, depth = 0) {
        if (exact.has(key)) return exact.get(key);
        if (depth > 2 || key.length > 2000) return null;
        for (const p of patterns) {
            if (p.anchor && !key.includes(p.anchor)) continue;
            const m = key.match(p.re);
            if (!m) continue;
            const values = {};
            p.order.forEach((name, idx) => {
                const v = m[idx + 1];
                values[name] = lookup(v.trim(), depth + 1) ?? v;
            });
            return fill(p.out, values);
        }
        return null;
    }

    // Translate a text with its outer whitespace kept; null if there is nothing to do.
    function translateText(text) {
        if (lang === 'de' || !text || !/[A-Za-zÄÖÜäöüß]/.test(text)) return null;
        const m = text.match(/^(\s*)([\s\S]*?)(\s*)$/);
        const out = lookup(squeeze(m[2]));
        return out == null ? null : m[1] + out + m[3];
    }

    // For the code: the translation of `key`, with {1}, {2} … filled from the arguments.
    function t(key, ...args) {
        const values = {};
        args.forEach((v, i) => { values[i + 1] = v; });
        if (lang !== 'de') {
            const m = String(key).match(/^(\s*)([\s\S]*?)(\s*)$/);
            const k = squeeze(m[2]);
            const out = args.length ? (exact.get(k) ?? null) : lookup(k);
            if (out != null) return m[1] + fill(out, values) + m[3];
        }
        return fill(String(key), values);
    }

    // "3 Transkripte" in the interface language (French counts 0 and 1 as one).
    function n(count, one, many) {
        const single = lang === 'fr' ? Math.abs(count) < 2 : count === 1;
        let word = t(single ? one : many);
        // German nouns are capitalised; after a number the other languages write them small ("3 transcripts").
        if (lang !== 'de') word = word.charAt(0).toLowerCase() + word.slice(1);
        return `${Number(count).toLocaleString(LOCALES[lang])} ${word}`;
    }

    // --- The page ---
    const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'TEXTAREA', 'CODE', 'PRE', 'svg', 'SVG']);
    const skipped = el => !!el && (SKIP_TAGS.has(el.tagName) || el.isContentEditable || !!el.closest?.('[data-i18n-skip]'));

    // A short label where room is tight (data-i18n-short, e.g. the tab bar): the row "Kurz: <text>" wins.
    function textOf(node) {
        if (node.parentElement?.hasAttribute('data-i18n-short')) {
            const short = exact.get('Kurz: ' + squeeze(node.data));
            if (short != null) return short;
        }
        return translateText(node.data);
    }

    function translateNode(node) {
        if (node.nodeType === 3) {
            if (written.get(node) === node.data || skipped(node.parentElement)) return;
            const out = textOf(node);
            if (out != null && out !== node.data) { written.set(node, out); node.data = out; }
            return;
        }
        if (node.nodeType !== 1 || skipped(node)) return;
        translateAttrs(node);
        const walker = document.createTreeWalker(node, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
            acceptNode: n => (n.nodeType === 1 && (SKIP_TAGS.has(n.tagName) || n.hasAttribute('data-i18n-skip') || n.isContentEditable)
                ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT)
        });
        let cur;
        while ((cur = walker.nextNode())) {
            if (cur.nodeType === 1) { translateAttrs(cur); continue; }
            if (written.get(cur) === cur.data) continue;
            const out = textOf(cur);
            if (out != null && out !== cur.data) { written.set(cur, out); cur.data = out; }
        }
    }

    const attrMarks = new WeakMap();   // element → { attr: text we wrote }
    function translateAttrs(el) {
        for (const a of ATTRS) {
            const v = el.getAttribute(a);
            if (!v) continue;
            if (a === 'content' && el.getAttribute('name') !== 'description') continue;
            const marks = attrMarks.get(el);
            if (marks?.[a] === v) continue;
            const out = translateText(v);
            if (out != null && out !== v) {
                attrMarks.set(el, { ...(marks || {}), [a]: out });
                el.setAttribute(a, out);
            }
        }
    }

    function start() {
        document.documentElement.lang = lang;
        translateNode(document.head);
        translateNode(document.body);
        observer = new MutationObserver(records => {
            for (const r of records) {
                if (r.type === 'childList') r.addedNodes.forEach(translateNode);
                else if (r.type === 'characterData') translateNode(r.target);
                else if (r.type === 'attributes' && !skipped(r.target)) translateAttrs(r.target);
            }
        });
        observer.observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
        document.documentElement.classList.remove('i18n-wait');
    }

    function setLang(next) {
        if (!LANGUAGES[next] || next === lang) return;
        try { localStorage.setItem(STORAGE_KEY, next); } catch (_) {}
        location.reload();
    }

    S.i18n = {
        lang, LANGUAGES, locale: LOCALES[lang], t, n, setLang, translateText,
        rows(list) {
            if (lang === 'de') return;
            for (const row of list) addRow(row[0], row[1 + COLUMN[lang]]);
            patterns.sort((a, b) => b.literal - a.literal);
        },
        // Rows that are missing for a text on the page (for tests and the check in tests/i18n-page.js).
        // Another document of this page (the floating window): translate it and keep watching it.
        watch(doc) {
            if (lang === 'de' || !observer || !doc?.documentElement) return;
            doc.title = t(doc.title);
            translateNode(doc.body || doc.documentElement);
            observer.observe(doc.documentElement, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
        },
        missing() {
            const out = new Set();
            const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
            let cur;
            while ((cur = walker.nextNode())) {
                if (skipped(cur.parentElement) || cur.parentElement?.closest('.hidden')) continue;
                const k = squeeze(cur.data);
                if (k && /[A-Za-zÄÖÜäöüß]{2}/.test(k) && written.get(cur) !== cur.data && lookup(k) == null) out.add(k);
            }
            return [...out];
        }
    };
    S.t = t;
    S.tn = n;

    if (lang !== 'de') {
        // Dialogs get their texts from the code; translate them on the way out.
        for (const name of ['alert', 'confirm', 'prompt']) {
            const orig = window[name].bind(window);
            window[name] = (msg, ...rest) => orig(msg == null ? msg : t(String(msg)), ...rest);
        }
        document.documentElement.classList.add('i18n-wait');
        document.write('<style>html.i18n-wait body{visibility:hidden}</style>'
            + FILES.map(f => `<script src="js/i18n/${f}.js"><\/script>`).join(''));
        document.addEventListener('DOMContentLoaded', start);
        setTimeout(() => document.documentElement.classList.remove('i18n-wait'), 4000);
    }
})(window.Unisono);
