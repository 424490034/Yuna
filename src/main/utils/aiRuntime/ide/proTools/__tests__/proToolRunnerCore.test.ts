/**
 * 专业工具外部运行器测试：真实子进程、超时、取消、输出封顶与并发上限。
 */

import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ProToolRunner } from '../proToolRunnerCore';

/** 临时目录 */
let root = '';

beforeEach(() => {
  root = mkdtempSync(path.join(os.tmpdir(), 'pro-tool-runner-'));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
});

/** 写入临时脚本并返回路径 */
function writeScript(name: string, source: string): string {
  const script = path.join(root, name);
  writeFileSync(script, source, 'utf8');
  return script;
}

/** 等待指定毫秒 */
function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** 创建默认运行器 */
function createRunner(): ProToolRunner {
  return new ProToolRunner();
}

describe('proToolRunnerCore 真实执行', () => {
  it('收集退出码与标准输出/错误', async () => {
    const script = writeScript(
      'exit.cjs',
      "process.stdout.write('hello');process.stderr.write('warn');process.exit(3);",
    );
    const result = await createRunner().run({
      command: process.execPath,
      args: [script],
    });
    expect(result.ok).toBe(false);
    expect(result.exitCode).toBe(3);
    expect(result.stdout.toString('utf8')).toBe('hello');
    expect(result.stderr.toString('utf8')).toBe('warn');
    expect(result.error).toContain('3');
  });

  it('保持二进制输出原样', async () => {
    const script = writeScript(
      'binary.cjs',
      'process.stdout.write(Buffer.from([0,1,2,255]));',
    );
    const result = await createRunner().run({
      command: process.execPath,
      args: [script],
    });
    expect(result.ok).toBe(true);
    expect(result.stdout.equals(Buffer.from([0, 1, 2, 255]))).toBe(true);
  });

  it('不经过 shell 解释参数', async () => {
    const script = writeScript(
      'args.cjs',
      'process.stdout.write(JSON.stringify(process.argv.slice(2)));',
    );
    const marker = '; echo hacked && echo hacked';
    const result = await createRunner().run({
      command: process.execPath,
      args: [script, marker],
    });
    expect(result.ok).toBe(true);
    expect(JSON.parse(result.stdout.toString('utf8'))).toEqual([marker]);
  });

  it('启动失败时返回结构化错误', async () => {
    const result = await createRunner().run({
      command: path.join(root, 'missing-executable'),
    });
    expect(result.ok).toBe(false);
    expect(result.exitCode).toBeNull();
    expect(result.error).not.toBeNull();
  });
});

describe('proToolRunnerCore 超时与取消', () => {
  it('超时后终止进程并清理活动计数', async () => {
    const marker = path.join(root, 'late-marker.txt');
    const script = writeScript(
      'timeout.cjs',
      [
        "const fs = require('node:fs');",
        `setTimeout(() => fs.writeFileSync(${JSON.stringify(marker)}, 'late'), 400);`,
        'setInterval(() => {}, 1000);',
      ].join('\n'),
    );
    const runner = createRunner();
    const started = Date.now();
    const result = await runner.run({
      command: process.execPath,
      args: [script],
      timeoutMs: 100,
    });
    expect(result.timedOut).toBe(true);
    expect(result.ok).toBe(false);
    expect(result.error).toContain('超时');
    expect(Date.now() - started).toBeLessThan(5000);
    expect(runner.activeCount).toBe(0);
    await delay(500);
    expect(existsSync(marker)).toBe(false);
  });

  it('取消信号终止进程并返回取消结果', async () => {
    const script = writeScript('cancel.cjs', 'setInterval(() => {}, 1000);');
    const controller = new AbortController();
    const runner = createRunner();
    const pending = runner.run({
      command: process.execPath,
      args: [script],
      signal: controller.signal,
    });
    setTimeout(() => controller.abort(), 80);
    const result = await pending;
    expect(result.cancelled).toBe(true);
    expect(result.ok).toBe(false);
    expect(result.error).toContain('取消');
    expect(runner.activeCount).toBe(0);
  });

  it('已取消的信号不会启动进程', async () => {
    const controller = new AbortController();
    controller.abort();
    const result = await createRunner().run({
      command: process.execPath,
      args: ['-e', 'process.exit(0)'],
      signal: controller.signal,
    });
    expect(result.cancelled).toBe(true);
    expect(result.exitCode).toBeNull();
  });
});

describe('proToolRunnerCore 输出封顶', () => {
  it('stdout/stderr 总字节受限并标记超限', async () => {
    const script = writeScript(
      'output.cjs',
      [
        "process.stdout.write(Buffer.alloc(262144, 0x41));",
        "process.stderr.write(Buffer.alloc(262144, 0x42));",
        'setInterval(() => {}, 1000);',
      ].join('\n'),
    );
    const result = await createRunner().run({
      command: process.execPath,
      args: [script],
      maxOutputBytes: 2048,
      timeoutMs: 5000,
    });
    expect(result.outputLimitExceeded).toBe(true);
    expect(result.ok).toBe(false);
    expect(result.totalOutputBytes).toBeLessThanOrEqual(2048);
    expect(result.stdout.length + result.stderr.length).toBeLessThanOrEqual(2048);
  });
});

describe('proToolRunnerCore 并发上限', () => {
  it('并发数受 maxConcurrent 限制并排队执行', async () => {
    const log = path.join(root, 'concurrency.log');
    const script = writeScript(
      'concurrency.cjs',
      [
        "const fs = require('node:fs');",
        'const [logFile, id, sleep] = process.argv.slice(2);',
        "fs.appendFileSync(logFile, `start ${id}\\n`);",
        "setTimeout(() => fs.appendFileSync(logFile, `end ${id}\\n`), Number(sleep));",
      ].join('\n'),
    );
    const runner = new ProToolRunner({ maxConcurrent: 1 });
    const tasks = ['a', 'b', 'c'].map((id) =>
      runner.run({ command: process.execPath, args: [script, log, id, '120'] }),
    );
    expect(runner.activeCount).toBe(1);
    expect(runner.pendingCount).toBe(2);
    const results = await Promise.all(tasks);
    expect(results.every((result) => result.ok)).toBe(true);

    let running = 0;
    let maxRunning = 0;
    for (const line of readFileSync(log, 'utf8').trim().split('\n')) {
      running += line.startsWith('start') ? 1 : -1;
      maxRunning = Math.max(maxRunning, running);
    }
    expect(maxRunning).toBe(1);
    expect(runner.activeCount).toBe(0);
    expect(runner.pendingCount).toBe(0);
  });
});
