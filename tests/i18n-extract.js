/*
 * Finds the German interface texts in index.html and js/ (without a parser, no dependencies).
 * Used by tests/i18n.test.js. Keys follow the runtime rules in js/i18n.js: whitespace squeezed,
 * a template's ${…} parts become {1}, {2}, … in order.
 */
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const SKIP_FILES = new Set(['js/i18n.js', 'js/cloud-config.js', 'js/brand-logos.js', 'js/icons.js']);

const norm = s => s.replace(/\s+/g, ' ').trim();
const GERMAN_WORDS = /\b(der|die|das|den|dem|des|und|oder|nicht|mit|für|ein|eine|einen|ist|sind|kein|keine|bitte|noch|wird|werden|auf|zu|im|in|von|vom|zum|zur|bei|nach|aus|als|wie|wenn|dann|nur|auch|hier|schon|jetzt|alle|beim|hat|kann|lässt|du|dein|deine|ich|es|sich|ohne|über|unter)\b/i;
// A capitalised word on its own or a short phrase: "Prüfen", "Neuer Stil", "Fehler".
const PHRASE = /^[A-ZÄÖÜ][A-Za-zäöüß]+(-[A-ZÄÖÜa-zäöüß]+)*[:,]?([ -][A-Za-zÄÖÜäöüß0-9.…/(),:-]+)*[.…:!?]?$/;

function looksGerman(s) {
    const t = s.replace(/\{\d+\}/g, ' ');
    if (!/[A-Za-zÄÖÜäöüß]{2}/.test(t)) return false;
    if (/^[a-z0-9_.:/#-]+$/.test(s)) return false;           // ids, classes, urls, keys
    if (/[<>{}=]|;\S/.test(t) && !/[„“]/.test(t)) return false; // markup or code ("; " is prose)
    return /[äöüÄÖÜß„“…]/.test(t) || GERMAN_WORDS.test(t) || PHRASE.test(t.trim());
}

// --- JavaScript: a small tokenizer for strings, templates, comments and regex literals ---
function jsStrings(src) {
    const out = [];
    let i = 0, line = 1, prev = '';   // prev: last significant token, for the regex-or-divide question
    const regexAllowed = () => prev === '' || /[(,=:[!&|?{};+\-*%<>~^]$/.test(prev) || /^(return|typeof|case|in|of|new|delete|void|throw|else|do)$/.test(prev);
    function readTemplate() {   // at the char after the opening backtick; returns {key, exprs}
        let key = '', n = 0;
        const startLine = line;
        while (i < src.length) {
            const c = src[i];
            if (c === '\\') { key += src[i + 1]; i += 2; continue; }
            if (c === '`') { i++; break; }
            if (c === '$' && src[i + 1] === '{') {
                i += 2; n += 1; key += `{${n}}`;
                scan(true);     // the expression, up to its closing brace
                continue;
            }
            if (c === '\n') line++;
            key += c; i++;
        }
        return { key, line: startLine };
    }
    function scan(untilBrace) {
        let depth = 0;
        while (i < src.length) {
            const c = src[i];
            if (c === '\n') { line++; i++; continue; }
            if (/\s/.test(c)) { i++; continue; }
            if (c === '/' && src[i + 1] === '/') { while (i < src.length && src[i] !== '\n') i++; continue; }
            if (c === '/' && src[i + 1] === '*') { const e = src.indexOf('*/', i + 2); line += (src.slice(i, e).match(/\n/g) || []).length; i = e + 2; continue; }
            if (c === "'" || c === '"') {
                let j = i + 1, s = '';
                while (j < src.length && src[j] !== c) { if (src[j] === '\\') { s += src[j + 1] === 'n' ? '\n' : src[j + 1]; j += 2; } else s += src[j++]; }
                const before = src.slice(Math.max(0, i - 40), i), after = src.slice(j + 1, j + 40);
                out.push({ key: s, line, concat: /\+\s*$/.test(before) || /^\s*\+/.test(after) });
                i = j + 1; prev = 'str'; continue;
            }
            if (c === '`') {
                i++;
                const t = readTemplate();
                const after = src.slice(i, i + 40);
                out.push({ key: t.key, line: t.line, template: true, concat: /^\s*\+/.test(after) });
                prev = 'str'; continue;
            }
            if (c === '/' && regexAllowed()) {
                let j = i + 1, cls = false;
                while (j < src.length) { const d = src[j]; if (d === '\\') { j += 2; continue; } if (d === '[') cls = true; else if (d === ']') cls = false; else if (d === '/' && !cls) break; else if (d === '\n') break; j++; }
                i = j + 1; while (/[a-z]/.test(src[i])) i++; prev = 'regex'; continue;
            }
            if (untilBrace) {
                if (c === '{') depth++;
                if (c === '}') { if (depth === 0) { i++; return; } depth--; }
            }
            const w = src.slice(i).match(/^[A-Za-z_$][\w$]*/);
            if (w) { prev = w[0]; i += w[0].length; continue; }
            prev = c; i++;
        }
    }
    scan(false);
    return out;
}

// --- index.html: text nodes and the attributes the runtime translates ---
const ATTRS = ['title', 'placeholder', 'aria-label', 'alt', 'label', 'data-tip', 'content'];
function htmlStrings(html) {
    const out = [];
    const lineAt = idx => html.slice(0, idx).split('\n').length;
    const body = html.replace(/<(script|style|svg)[\s\S]*?<\/\1>/g, m => m.replace(/[^\n]/g, ' ')).replace(/<!--[\s\S]*?-->/g, m => m.replace(/[^\n]/g, ' '));
    for (const m of body.matchAll(/>([^<>]+)</g)) out.push({ key: m[1].replace(/&nbsp;/g, '\u00a0').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"'), line: lineAt(m.index) });
    for (const m of body.matchAll(new RegExp(`\\s(${ATTRS.join('|')})="([^"]*)"`, 'g'))) {
        if (m[1] === 'content' && !/name="description"/.test(body.slice(m.index - 80, m.index))) continue;
        out.push({ key: m[2].replace(/&amp;/g, '&').replace(/&quot;/g, '"'), line: lineAt(m.index), attr: m[1] });
    }
    return out;
}

function files() {
    const list = ['index.html'];
    const walk = dir => {
        for (const f of fs.readdirSync(path.join(ROOT, dir))) {
            const rel = dir + '/' + f;
            if (f === 'vendor' || f === 'i18n') continue;
            if (fs.statSync(path.join(ROOT, rel)).isDirectory()) walk(rel);
            else if (f.endsWith('.js') && !SKIP_FILES.has(rel)) list.push(rel);
        }
    };
    walk('js');
    return list;
}

// All candidate keys: [{ key, file, line, template, concat }]
function extract() {
    const all = [];
    for (const f of files()) {
        const src = fs.readFileSync(path.join(ROOT, f), 'utf8');
        const found = f.endsWith('.html') ? htmlStrings(src) : jsStrings(src);
        for (const s of found) {
            const key = norm(s.key);
            if (key && looksGerman(key)) all.push({ ...s, key, file: f });
        }
    }
    return all;
}

module.exports = { extract, looksGerman, norm };
if (require.main === module) {
    const all = extract();
    const keys = new Map();
    for (const s of all) if (!keys.has(s.key)) keys.set(s.key, s);
    console.log(JSON.stringify([...keys.values()], null, 0).replace(/\},\{/g, '},\n{'));
}
