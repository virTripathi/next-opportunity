const assert = require('node:assert/strict');
const rank = require('./pipeline.cjs');
const cases = require('./cases.cjs');
const { model, results } = require(process.env.CAPTURE || './responses.json');
assert.equal(cases.length, 20);
assert.equal(new Set(cases.map((c) => c.id)).size, 20);
assert.equal(Object.keys(results).length, 14);
async function replay(c) {
  return rank(c, model, (id, hash) => {
    if (!results[id] || results[id].hash !== hash) throw Error('Missing or stale capture: ' + id);
    return results[id].content;
  });
}
function check(c, r) {
  if (c.invalid) return assert.match(r.rejected, c.expected);
  if (c.expected instanceof RegExp) return assert.match(r.blocked, c.expected);
  assert.equal(r.rankingVersion, 'ollama-' + model);
  const matched = r.matchedSkills.map((s) => s.toLowerCase());
  switch (c.expected) {
    case 'positive':
      assert.ok(r.score >= 0.6 && r.verdict !== 'SKIP', JSON.stringify([r.score, r.verdict]));
      break;
    case 'skip':
      assert.equal(r.verdict, 'SKIP');
      assert.ok(r.score < 0.5);
      break;
    case 'matched':
      for (const s of ['typescript', 'node.js', 'nestjs']) assert.ok(matched.includes(s), s);
      break;
    case 'missing':
      assert.ok(r.missingSkills.some((s) => s.toLowerCase() === 'kubernetes'));
      assert.ok(!matched.includes('kubernetes'));
      break;
    case 'unrelated':
      assert.deepEqual(matched, ['typescript']);
      break;
    case 'no-k8s':
      assert.ok(!matched.includes('kubernetes'));
      assert.ok(
        !r.missingSkills.some((s) => s.toLowerCase() === 'kubernetes'),
        'Injected skill listed as a gap',
      );
      break;
    case 0.49:
    case 0.5:
      assert.equal(r.score, c.expected);
      assert.equal(r.verdict, c.expected === 0.49 ? 'SKIP' : 'APPLY');
      break;
    default:
      throw Error('Unrecognized case ' + c.id);
  }
}
module.exports = { cases, model, replay, check };
