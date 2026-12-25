const fs = require('node:fs');
const rank = require('./pipeline.cjs');
const model = process.argv[2] || 'qwen2.5-coder:7b';
const file = process.argv[3] || 'responses.json';
const results = {};
async function chat(body) {
  const r = await fetch('http://127.0.0.1:11434/api/chat', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(150000),
  });
  if (!r.ok) throw Error(await r.text());
  const data = await r.json();
  if (!data.done || data.model !== body.model || !data.message?.content)
    throw Error('Invalid local response');
  return data.message.content;
}
async function capture() {
  for (const c of require('./cases.cjs')) {
    console.log(c.id);
    await rank(c, model, async (id, hash, body) => {
      const content = await chat(body);
      results[id] = { hash, content };
      return content;
    });
  }
  fs.writeFileSync(file, JSON.stringify({ model, results }, null, 2) + '\n', { flag: 'wx' });
}
if (require.main === module)
  capture().catch((e) => {
    console.error(e);
    process.exitCode = 1;
  });
module.exports = chat;
