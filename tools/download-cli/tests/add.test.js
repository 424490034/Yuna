import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runAdd } from '../src/commands/add.js';

test('远程模式可提交 .torrent 文件', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-add-'));
  const torrentPath = path.join(dir, 'demo.torrent');
  fs.writeFileSync(torrentPath, 'demo');
  const calls = [];
  const output = [];
  const gids = await runAdd({
    mdxpClient: {
      call: async (method, params) => {
        calls.push({ method, params });
        return { gids: ['0123456789abcdef'] };
      },
    },
    options: { dir: '/downloads' },
    positionals: [torrentPath],
    write: (text) => output.push(text),
  });
  assert.deepEqual(gids, ['0123456789abcdef']);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].method, 'download/add');
  assert.equal(calls[0].params.kind, 'torrent');
  assert.equal(calls[0].params.torrent, Buffer.from('demo').toString('base64'));
  assert.equal(calls[0].params.saveDir, '/downloads');
  assert.match(output.join(''), /0123456789abcdef/);
  fs.rmSync(dir, { recursive: true, force: true });
});
