import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { classifySource, loadSource } from '../src/torrent.js';
import { CliError, ExitCode } from '../src/errors.js';

// 创建临时目录并在测试结束后清理
function createTempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-dl-torrent-'));
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return dir;
}

test('识别 URL、磁力链接与 .torrent 路径', () => {
  assert.equal(classifySource('https://example.com/a.iso').kind, 'uri');
  assert.equal(classifySource('ftp://example.com/a.iso').kind, 'uri');
  assert.equal(classifySource('magnet:?xt=urn:btih:abc').kind, 'magnet');
  assert.equal(classifySource('./a.torrent').kind, 'torrent-file');
});

test('读取种子文件并转为 base64', (t) => {
  const dir = createTempDir(t);
  const file = path.join(dir, 'a.torrent');
  const content = 'd4:infod4:name1:aee';
  fs.writeFileSync(file, content);

  const loaded = loadSource(file);
  assert.equal(loaded.kind, 'torrent');
  assert.equal(loaded.label, path.resolve(file));
  assert.equal(loaded.torrent, Buffer.from(content).toString('base64'));
});

test('磁力链接直接作为 torrent 字段', () => {
  const loaded = loadSource('magnet:?xt=urn:btih:abc');
  assert.equal(loaded.kind, 'magnet');
  assert.equal(loaded.torrent, 'magnet:?xt=urn:btih:abc');
});

test('无法识别的下载源返回输入错误', () => {
  assert.throws(
    () => classifySource('not-a-valid-source'),
    (error) => {
      assert.ok(error instanceof CliError);
      assert.equal(error.exitCode, ExitCode.INPUT);
      return true;
    },
  );
});

test('种子文件不存在返回输入错误', () => {
  assert.throws(
    () => loadSource('./missing-file.torrent'),
    (error) => {
      assert.ok(error instanceof CliError);
      assert.equal(error.exitCode, ExitCode.INPUT);
      return true;
    },
  );
});
