// Preload before Jest or ts-node. These commands only inspect local data.
const { Socket } = require('node:net');
const { syncBuiltinESMExports } = require('node:module');

const allowed = new Set(['PATH', 'HOME', 'TMPDIR', 'TEMP', 'TMP', 'SystemRoot', 'INIT_CWD']);
for (const key of Object.keys(process.env)) {
  if (!allowed.has(key)) delete process.env[key];
}
process.env.NODE_ENV = 'test';

function offline() {
  throw new Error('Offline evaluation forbids network access');
}

const judge =
  process.argv[1] === require('node:path').join(__dirname, 'judge-cli.ts') &&
  process.argv.includes('--local') &&
  !process.argv.includes('--replay');
const fetchLocal = globalThis.fetch;
const connect = Socket.prototype.connect;
globalThis.fetch = judge
  ? (url, options) => {
      if (!/^http:\/\/127\.0\.0\.1:11434\/api\/(tags|chat)$/.test(url)) offline();
      return fetchLocal(url, { ...options, redirect: 'error' });
    }
  : offline;
Socket.prototype.connect = judge
  ? function (...args) {
      const target = Array.isArray(args[0]) ? args[0][0] : args[0];
      if (target?.host !== '127.0.0.1' || Number(target.port) !== 11434) offline();
      return connect.apply(this, args);
    }
  : offline;
require('node:tls').connect = offline;
require('node:dgram').createSocket = offline;
syncBuiltinESMExports();
