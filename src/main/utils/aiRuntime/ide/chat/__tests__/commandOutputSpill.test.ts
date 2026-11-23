// info commandOutputSpill 单测：落 local:// 根、阈值判定、未溢出即删、父子共享编号。

import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  createShellOutputSpillWriter,
  SHELL_SPILL_THRESHOLD_BYTES,
} from '../commandOutputSpill';

jest.setTimeout(30_000);

describe('createShellOutputSpillWriter', () => {
  // info 每个 it 独立根目录，避免跨用例编号/残留互相影响
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(path.join(os.tmpdir(), 'cmd-spill-'));
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('无会话 id 时返回 null（无 local:// 根，不保留溢出）', () => {
    expect(createShellOutputSpillWriter()).toBeNull();
    expect(createShellOutputSpillWriter({})).toBeNull();
  });

  it('会话存在但无工作区时仍写会话 local:// 根', async () => {
    const writer = createShellOutputSpillWriter({
      sessionId: 'thread-no-workspace',
      localRootOverride: root,
    });
    expect(writer).not.toBeNull();
    const big = Buffer.from('B'.repeat(SHELL_SPILL_THRESHOLD_BYTES + 1000), 'utf8');
    writer?.append(big);

    const result = await writer!.finalizeAsync();

    expect(result.spilled).toBe(true);
    expect(result.logRelPath).toBe('local://0.log');
    expect(result.inMemory).toBeUndefined();
    expect(readFileSync(path.join(root, '0.log'), 'utf8')).toBe(big.toString('utf8'));
  });

  it('阈值内不建文件，只有超阈值才开始落盘', async () => {
    const writer = createShellOutputSpillWriter({ sessionId: 'thread-lazy', localRootOverride: root });
    writer?.append(Buffer.from('A'.repeat(SHELL_SPILL_THRESHOLD_BYTES)));
    expect(existsSync(path.join(root, '0.log'))).toBe(false);

    writer?.append(Buffer.from('B'));
    expect(existsSync(path.join(root, '0.log'))).toBe(true);
    await writer!.finalizeAsync();
  });

  it('指定工件目录时溢出落在 <artifactsDir>/local', async () => {
    const writer = createShellOutputSpillWriter({
      sessionId: 'thread-artifacts',
      artifactsDir: root,
    });
    writer?.append(Buffer.from('A'.repeat(SHELL_SPILL_THRESHOLD_BYTES + 1), 'utf8'));

    const result = await writer!.finalizeAsync();

    expect(result.spilled).toBe(true);
    expect(result.logRelPath).toBe('local://0.log');
    expect(existsSync(path.join(root, 'local', '0.log'))).toBe(true);
  });

  it('父子会话共享同一根时编号连续、互不覆盖', async () => {
    const parent = createShellOutputSpillWriter({
      sessionId: 'thread-shared',
      localRootOverride: root,
    });
    const child = createShellOutputSpillWriter({
      sessionId: 'thread-shared',
      localRootOverride: root,
    });
    parent?.append(Buffer.from('P'.repeat(SHELL_SPILL_THRESHOLD_BYTES + 1), 'utf8'));
    child?.append(Buffer.from('C'.repeat(SHELL_SPILL_THRESHOLD_BYTES + 1), 'utf8'));

    const parentResult = await parent!.finalizeAsync();
    const childResult = await child!.finalizeAsync();

    expect(parentResult.logRelPath).toBe('local://0.log');
    expect(childResult.logRelPath).toBe('local://1.log');
    expect(existsSync(path.join(root, '0.log'))).toBe(true);
    expect(existsSync(path.join(root, '1.log'))).toBe(true);
  });

  it('不同根各自从 1 开始编号', async () => {
    const otherRoot = mkdtempSync(path.join(os.tmpdir(), 'cmd-spill-other-'));
    try {
      const first = createShellOutputSpillWriter({ sessionId: 's1', localRootOverride: root });
      const second = createShellOutputSpillWriter({ sessionId: 's2', localRootOverride: otherRoot });
      first?.append(Buffer.from('X'.repeat(SHELL_SPILL_THRESHOLD_BYTES + 1), 'utf8'));
      second?.append(Buffer.from('Y'.repeat(SHELL_SPILL_THRESHOLD_BYTES + 1), 'utf8'));

      expect((await first!.finalizeAsync()).logRelPath).toBe('local://0.log');
      expect((await second!.finalizeAsync()).logRelPath).toBe('local://0.log');
    } finally {
      rmSync(otherRoot, { recursive: true, force: true });
    }
  });

  it('短输出未超阈值：不建文件也不广告位置', () => {
    const writer = createShellOutputSpillWriter({ sessionId: 'thread-short', localRootOverride: root });
    expect(writer).not.toBeNull();
    writer?.append(Buffer.from('short output', 'utf-8'));

    const result = writer!.finalize();

    expect(result.spilled).toBe(false);
    expect(result.logRelPath).toBe('');
    expect(existsSync(path.join(root, '0.log'))).toBe(false);
  });

  it('超阈值保留完整文件且地址为 local://，不产生 artifact://', async () => {
    const writer = createShellOutputSpillWriter({ sessionId: 'thread-big', localRootOverride: root });
    expect(writer).not.toBeNull();
    const big = Buffer.from('A'.repeat(SHELL_SPILL_THRESHOLD_BYTES + 1000), 'utf-8');
    writer?.append(big.slice(0, 600_000));
    writer?.append(big.slice(600_000));

    const result = await writer!.finalizeAsync();

    expect(result.spilled).toBe(true);
    expect(result.totalBytes).toBe(big.length);
    expect(result.logRelPath.startsWith('local://')).toBe(true);
    expect(result.logRelPath).not.toContain('artifact://');
    expect(readFileSync(path.join(root, '0.log'), 'utf-8')).toBe(big.toString('utf-8'));
  });

  it('100MB 风格连续输出异步落盘、超上限裁剪且保留尾部', async () => {
    const writer = createShellOutputSpillWriter({ sessionId: 'thread-huge', localRootOverride: root });
    const chunkSize = 1024 * 1024;
    for (let index = 0; index < 100; index += 1) {
      const marker = `[chunk-${index}]`;
      const chunk = Buffer.alloc(chunkSize, 0x41);
      chunk.write(marker, 0, 'utf8');
      writer?.append(chunk);
    }
    writer?.append(Buffer.from('[TAIL-END]', 'utf8'));

    const result = await writer!.finalizeAsync();
    const filePath = path.join(root, '0.log');
    const size = statSync(filePath).size;

    expect(result.spilled).toBe(true);
    expect(result.totalBytes).toBe(100 * chunkSize + '[TAIL-END]'.length);
    expect(result.elidedBytes).toBeGreaterThan(0);
    expect(size).toBeLessThan(17 * 1024 * 1024);
    expect(readFileSync(filePath, 'utf8').endsWith('[TAIL-END]')).toBe(true);
  });

  it('空输出不建文件', () => {
    const writer = createShellOutputSpillWriter({ sessionId: 'thread-empty', localRootOverride: root });
    const result = writer!.finalize();
    expect(result.spilled).toBe(false);
    expect(result.totalBytes).toBe(0);
    expect(result.logRelPath).toBe('');
  });
});
