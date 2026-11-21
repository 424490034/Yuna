'use strict';

// 测试用协议 worker：真实子进程、真实 TCP/NDJSON，仅模拟后端分析结果。
const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');

const args = process.argv.slice(2);
const portFileIndex = args.indexOf('--port-file');
if (portFileIndex < 0 || !args[portFileIndex + 1]) {
  process.exit(2);
}
const portFile = args[portFileIndex + 1];
const token = process.env.YUNA_DISASM_WORKER_TOKEN || '';
let dbPath = '';
let dirty = false;

const server = net.createServer((socket) => {
  let buffered = '';
  let authenticated = false;
  const write = (frame) => {
    if (!socket.destroyed) {
      socket.write(`${JSON.stringify(frame)}\n`);
    }
  };
  socket.on('data', (chunk) => {
    buffered += chunk.toString('utf8');
    let newline = buffered.indexOf('\n');
    while (newline !== -1) {
      const line = buffered.slice(0, newline).trim();
      buffered = buffered.slice(newline + 1);
      newline = buffered.indexOf('\n');
      if (!line) {
        continue;
      }
      let frame;
      try {
        frame = JSON.parse(line);
      } catch {
        continue;
      }
      if (!authenticated) {
        if (frame.token !== token) {
          socket.destroy();
          process.exit(3);
          return;
        }
        authenticated = true;
        continue;
      }
      if (typeof frame.interrupt === 'number') {
        write({ id: frame.interrupt, ok: false, error: { type: 'Interrupt', message: 'interrupted' } });
        continue;
      }
      handle(frame, write);
    }
  });
});

function handle(request, write) {
  const { id, method, params } = request;
  const result = (value, isDirty) => {
    if (typeof isDirty === 'boolean') {
      dirty = isDirty;
      write({ id, ok: true, result: value, dirty: isDirty });
      return;
    }
    write({ id, ok: true, result: value, dirty });
  };
  switch (method) {
    case 'open':
      dbPath = params.path;
      if (params.new) {
        fs.mkdirSync(path.dirname(dbPath), { recursive: true });
        fs.writeFileSync(dbPath, 'test-db');
      }
      write({
        id,
        ok: true,
        dirty: false,
        result: { idb: dbPath, module: path.basename(dbPath), format: 'TEST', arch: 'x86_64', bitness: 64 },
      });
      return;
    case 'status':
      write({
        id,
        ok: true,
        dirty,
        result: { open: true, idb: dbPath, module: path.basename(dbPath), format: 'TEST', arch: 'x86_64', bitness: 64 },
      });
      return;
    case 'view':
      result(`view:${params && params.kind ? params.kind : 'overview'}`);
      return;
    case 'exec':
      result({ output: String(params.code), value: null, error: null }, true);
      return;
    case 'rename':
    case 'comment':
    case 'set_type':
    case 'make_function':
      result({ method, params }, true);
      return;
    case 'save':
      if (dbPath) {
        fs.writeFileSync(dbPath, 'saved');
      }
      result({ idb: dbPath }, false);
      return;
    case 'close':
      result({ closed: true }, false);
      setTimeout(() => process.exit(0), 10);
      return;
    default:
      write({ id, ok: false, error: { type: 'UnknownMethod', message: `unknown method ${method}` } });
  }
}

server.listen(0, '127.0.0.1', () => {
  const { port } = server.address();
  const tmp = `${portFile}.tmp`;
  fs.writeFileSync(tmp, String(port));
  fs.renameSync(tmp, portFile);
});
