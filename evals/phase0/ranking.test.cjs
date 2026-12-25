const { cases, replay, check } = require('./compare.cjs');
test.each(cases)('$id', async (c) => check(c, await replay(c)));
