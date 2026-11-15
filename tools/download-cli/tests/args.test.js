import test from 'node:test';
import assert from 'node:assert/strict';
import { parseArgv } from '../src/args.js';
import { CliError, ExitCode } from '../src/errors.js';

// 断言抛出参数错误
function assertUsageError(fn, pattern) {
  assert.throws(fn, (error) => {
    assert.ok(error instanceof CliError);
    assert.equal(error.exitCode, ExitCode.USAGE);
    if (pattern) {
      assert.match(error.message, pattern);
    }
    return true;
  });
}

test('add 解析下载源与目录选项', () => {
  const parsed = parseArgv([
    'add',
    'https://example.com/a.iso',
    'magnet:?xt=urn:btih:abc',
    '--dir',
    '/tmp/downloads',
    '--duplicate-policy',
    'reuse',
  ]);

  assert.equal(parsed.command, 'add');
  assert.deepEqual(parsed.positionals, [
    'https://example.com/a.iso',
    'magnet:?xt=urn:btih:abc',
  ]);
  assert.equal(parsed.options.dir, '/tmp/downloads');
  assert.equal(parsed.options['duplicate-policy'], 'reuse');
});

test('add 支持重复 --out', () => {
  const parsed = parseArgv([
    'add',
    'https://example.com/a.iso',
    'https://example.com/b.iso',
    '--out',
    'a.iso',
    '--out',
    'b.iso',
  ]);

  assert.deepEqual(parsed.options.out, ['a.iso', 'b.iso']);
});

test('list 解析状态过滤', () => {
  const parsed = parseArgv(['list', '--status', 'active', '--json']);
  assert.equal(parsed.command, 'list');
  assert.equal(parsed.options.status, 'active');
  assert.equal(parsed.options.json, true);
});

test('watch 需要 --stats', () => {
  assertUsageError(() => parseArgv(['watch']), /--stats/);
});

test('watch 解析统计参数', () => {
  const parsed = parseArgv([
    'watch',
    '--stats',
    '--interval',
    '500',
    '--duration',
    '2000',
    '--once',
  ]);

  assert.equal(parsed.command, 'watch');
  assert.equal(parsed.options.stats, true);
  assert.equal(parsed.options.interval, 500);
  assert.equal(parsed.options.duration, 2000);
  assert.equal(parsed.options.once, true);
});

test('pause/resume/remove 要求至少一个 GID', () => {
  assertUsageError(() => parseArgv(['pause']), /至少需要一个 GID/);
  assertUsageError(() => parseArgv(['resume']), /至少需要一个 GID/);
  assertUsageError(() => parseArgv(['remove']), /至少需要一个 GID/);
});

test('未知命令与未知选项返回用法错误', () => {
  assertUsageError(() => parseArgv(['unknown']), /未知命令/);
  assertUsageError(() => parseArgv(['list', '--dir', '/tmp']), /不支持选项/);
});

test('非法端口与非法策略返回用法错误', () => {
  assertUsageError(() => parseArgv(['list', '--port', '0']), /--port/);
  assertUsageError(
    () => parseArgv(['add', 'https://example.com/a.iso', '--duplicate-policy', 'bad']),
    /--duplicate-policy/,
  );
});

test('--token 与 --token-stdin 互斥', () => {
  assertUsageError(
    () => parseArgv(['list', '--token', 'abc', '--token-stdin']),
    /不能同时使用/,
  );
});

test('help 与 version 可脱离命令使用', () => {
  assert.equal(parseArgv(['--help']).command, 'help');
  assert.equal(parseArgv(['-v']).command, 'version');
});
