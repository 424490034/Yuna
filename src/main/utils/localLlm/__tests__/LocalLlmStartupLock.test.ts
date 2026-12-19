/**
 * LocalLlmStartupLock 定向测试。
 *
 * 覆盖原子占位、覆盖接管、只删除自身记录、损坏锁识别与并发占位唯一性。
 *
 * @jest-environment node
 */

import { promises as fs } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  LOCAL_LLM_STARTUP_LOCK_FILE_NAME,
  LocalLlmStartupLock,
  type LocalLlmStartupLockRecord,
} from '../LocalLlmStartupLock';

// 测试工作目录
let workDir = '';

// 测试锁文件路径
let lockFilePath = '';

// 构造测试锁记录
function buildRecord(overrides: Partial<LocalLlmStartupLockRecord> = {}): LocalLlmStartupLockRecord {
  return {
    version: 1,
    pid: 4242,
    port: 51234,
    token: 'lock-test-token-1234567890',
    moduleId: 'test.local-llm',
    moduleVersion: '1.0.0',
    moduleKey: 'a'.repeat(64),
    moduleRoot: join(workDir, 'module'),
    entrypointPath: join(workDir, 'module', 'engine.exe'),
    startedAt: '2026-12-19T00:00:00.000Z',
    ...overrides,
  };
}

// 创建使用空权限收紧实现的锁读写器
function createLock(): LocalLlmStartupLock {
  return new LocalLlmStartupLock({
    lockFilePath,
    tightenPermissions: async () => undefined,
  });
}

beforeEach(async () => {
  workDir = await fs.mkdtemp(join(tmpdir(), 'local-llm-lock-'));
  lockFilePath = join(workDir, 'local-llm', LOCAL_LLM_STARTUP_LOCK_FILE_NAME);
});

afterEach(async () => {
  await fs.rm(workDir, { recursive: true, force: true });
});

describe('LocalLlmStartupLock', () => {
  it('缺失时返回 missing，原子占位后返回 present，重复占位返回已有记录', async () => {
    const lock = createLock();
    expect(await lock.read()).toEqual({ state: 'missing' });
    const first = buildRecord();
    const acquired = await lock.tryAcquire(first);
    expect(acquired).toEqual({ acquired: true, record: first });
    const read = await lock.read();
    expect(read).toEqual({ state: 'present', record: first });
    const second = buildRecord({ token: 'another-token-1234567890', pid: 9999 });
    const rejected = await lock.tryAcquire(second);
    expect(rejected.acquired).toBe(false);
    if (!rejected.acquired) {
      expect(rejected.existing).toEqual({ state: 'present', record: first });
    }
    const text = await fs.readFile(lockFilePath, 'utf8');
    expect(JSON.parse(text)).toEqual(first);
  });

  it('并发占位只有一个成功', async () => {
    const lock = createLock();
    const attempts = await Promise.all(
      Array.from({ length: 8 }, (_value, index) =>
        lock.tryAcquire(buildRecord({ token: `token-${index}-1234567890`, pid: 1000 + index })),
      ),
    );
    const winners = attempts.filter((attempt) => attempt.acquired);
    expect(winners).toHaveLength(1);
    const read = await lock.read();
    expect(read.state).toBe('present');
  });

  it('replace 覆盖旧记录；旧记录无法 release，新记录可以 release', async () => {
    const lock = createLock();
    const original = buildRecord();
    await expect(lock.tryAcquire(original)).resolves.toMatchObject({ acquired: true });
    const claimed = buildRecord({
      pid: 9001,
      startedAt: '2026-12-19T01:00:00.000Z',
    });
    await lock.replace(claimed);
    expect(await lock.read()).toEqual({ state: 'present', record: claimed });
    await expect(lock.release(original)).resolves.toBe(false);
    expect((await lock.read()).state).toBe('present');
    await expect(lock.release(claimed)).resolves.toBe(true);
    expect(await lock.read()).toEqual({ state: 'missing' });
    await expect(lock.release(claimed)).resolves.toBe(false);
  });

  it('识别损坏 JSON 与结构非法记录，clear 可无条件清理', async () => {
    const lock = createLock();
    await fs.mkdir(join(workDir, 'local-llm'), { recursive: true });
    await fs.writeFile(lockFilePath, '{broken', 'utf8');
    expect(await lock.read()).toEqual({ state: 'invalid', reason: 'invalid_json' });
    await fs.writeFile(lockFilePath, JSON.stringify({ version: 1, pid: -1 }), 'utf8');
    expect(await lock.read()).toEqual({ state: 'invalid', reason: 'invalid_record' });
    await lock.clear();
    expect(await lock.read()).toEqual({ state: 'missing' });
  });

  it('令牌含空白或端口非法的记录被判定为损坏', async () => {
    const lock = createLock();
    await fs.mkdir(join(workDir, 'local-llm'), { recursive: true });
    await fs.writeFile(lockFilePath, JSON.stringify(buildRecord({ token: 'bad token' })), 'utf8');
    expect(await lock.read()).toEqual({ state: 'invalid', reason: 'invalid_record' });
    await fs.writeFile(lockFilePath, JSON.stringify(buildRecord({ port: 70000 })), 'utf8');
    expect(await lock.read()).toEqual({ state: 'invalid', reason: 'invalid_record' });
  });
});
