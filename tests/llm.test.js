/* Tests for js/apis/llm.js with a fake network. Run with:  node tests/llm.test.js */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

let content;
const S = { http: { fetchJson: async () => ({ choices: [{ message: { content } }] }) }, apis: {} };
const win = { Unisono: S };
const ctx = vm.createContext({ window: win, Unisono: S, localStorage: { getItem: () => null, setItem() {} } });
vm.runInContext(fs.readFileSync(path.join(__dirname, '../js/apis/llm.js'), 'utf8'), ctx);

let failed = 0;
async function test(name, answer, expected) {
    content = answer;
    try {
        assert.equal(await S.llms.mistral.chat({ key: 'k', model: 'mistral-5-nano', system: 's', user: 'u' }), expected);
        console.log('ok   ' + name);
    } catch (err) { failed += 1; console.log('FAIL ' + name + '\n     ' + err.message); }
}

(async () => {
    const thinking = { type: 'thinking', thinking: [{ type: 'text', text: 'Hmm.' }] };
    await test('a list of chunks gives the text without the thinking', [thinking, { type: 'text', text: 'Ein ' }, { type: 'text', text: 'Test.' }], 'Ein Test.');
    await test('a plain string stays as it is', 'Ein Test.', 'Ein Test.');
    await test('no answer is empty', null, '');
    process.exit(failed ? 1 : 0);
})();
