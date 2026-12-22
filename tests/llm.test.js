/* Tests for js/apis/llm.js with a fake network. Run with:  node tests/llm.test.js */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

let content;
const sent = [];
const S = { mistralRegion: require('../js/apis/mistral-region.js'), http: { fetchJson: async (url, o) => (sent.push([url, JSON.parse(o.body).model]), { choices: [{ message: { content } }] }) }, apis: {} };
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
    sent.length = 0;
    for (const model of ['mistral-5-nano', 'mistral-5-nano@global']) await S.llms.mistral.chat({ key: 'k', model, system: 's', user: 'u' });
    await test('the region follows the model, the suffix is not sent', 'x', 'x');
    try {
        assert.deepEqual(sent.slice(0, 2), [['https://api.eu.mistral.ai/v1/chat/completions', 'mistral-5-nano'], ['https://api.mistral.ai/v1/chat/completions', 'mistral-5-nano']]);
        assert.equal(S.llms.mistral.defaultModel, 'mistral-small-2603');
        S.http.fetchJson = async () => { throw new Error('Mistral AI: HTTP 400 – Invalid model: mistral-5-nano'); };
        await assert.rejects(S.llms.mistral.chat({ key: 'k', model: 'mistral-5-nano', system: 's', user: 'u' }), /in der EU nicht/);
        await assert.rejects(S.llms.mistral.chat({ key: 'k', model: 'mistral-5-nano@global', system: 's', user: 'u' }), /Invalid model/);
    } catch (err) { failed += 1; console.log('FAIL region: ' + err.message); }
    process.exit(failed ? 1 : 0);
})();
