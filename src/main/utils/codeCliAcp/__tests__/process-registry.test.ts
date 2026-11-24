// info ProcessRegistry 测试：注册/注销/列表/损坏兜底/孤儿收割

import { mkdtempSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createProcessRegistry } from '../process-registry';
import type { ProcessRegistryEntry } from '../../../../shared/types/codeCliAcp';
import { CodeCli } from '../../../../shared/types/codeCli';

// info 每用例独立临时目录，避免注册表文件串扰
function makeRegistryPath(): string {
  return join(mkdtempSync(join(tmpdir(), 'codecli-acp-registry-')), 'registry.json');
}

// info 构造注册条目
function makeEntry(pid: number): ProcessRegistryEntry {
  return { pid, threadId: `thread-${pid}`, cliId: CodeCli.CLAUDE_CODE, registeredAt: 1_700_000_000_000 };
}

describe('createProcessRegistry', () => {
  let registryPath: string;

  beforeEach(() => {
    registryPath = makeRegistryPath();
  });

  afterEach(() => {
    // info 清理临时目录（忽略不存在）
    const dir = join(registryPath, '..');
    if (existsSync(dir)) rmSync(dir, { recursive: true, force: true });
  });

  // info 注册后可列出，flush 后落盘
  it('register 后 list 返回条目并异步落盘', async () => {
    const registry = createProcessRegistry(registryPath);
    registry.register(makeEntry(123));
    expect(registry.list()).toHaveLength(1);
    expect(registry.list()[0]).toMatchObject({ pid: 123, threadId: 'thread-123' });
    expect(existsSync(registryPath)).toBe(false);
    await registry.flush();
    expect(existsSync(registryPath)).toBe(true);
  });

  // info 注销后移除
  it('unregister 后 list 不再包含该条目', async () => {
    const registry = createProcessRegistry(registryPath);
    registry.register(makeEntry(123));
    registry.register(makeEntry(456));
    registry.unregister(123);
    expect(registry.list()).toHaveLength(1);
    expect(registry.list()[0]?.pid).toBe(456);
    await registry.flush();
  });

  // info 文件损坏时兜底为空（不崩溃）
  it('注册表文件损坏时 list 返回空数组', () => {
    writeFileSync(registryPath, 'not-json{{{', 'utf-8');
    const registry = createProcessRegistry(registryPath);
    expect(registry.list()).toEqual([]);
  });

  // info 文件不存在时列表为空
  it('注册表文件不存在时 list 返回空数组', () => {
    const registry = createProcessRegistry(registryPath);
    expect(registry.list()).toEqual([]);
  });

  // info 孤儿收割：全部判定孤儿时逐条 kill 并清空
  it('reapOrphansOnBoot 对校验通过条目执行 kill 回调并清空注册表', async () => {
    const registry = createProcessRegistry(registryPath);
    registry.register(makeEntry(111));
    registry.register(makeEntry(222));
    const killed: number[] = [];
    await registry.reapOrphansOnBoot(async (entry) => {
      killed.push(entry.pid);
      return true;
    });
    expect(killed).toEqual([111, 222]);
    expect(registry.list()).toEqual([]);
  });

  // info 校验不通过（进程已死）的条目直接清理不 kill
  it('reapOrphansOnBoot 校验不通过条目不执行 kill 仍清空', async () => {
    const registry = createProcessRegistry(registryPath);
    registry.register(makeEntry(111));
    registry.register(makeEntry(222));
    const killed: number[] = [];
    await registry.reapOrphansOnBoot(async (entry) => {
      // info 仅 111 判定存活需要 kill
      if (entry.pid === 111) {
        killed.push(entry.pid);
        return true;
      }
      return false;
    });
    expect(killed).toEqual([111]);
    expect(registry.list()).toEqual([]);
  });

  // info kill 回调异常不阻塞其余收割
  it('reapOrphansOnBoot 单条 kill 抛错不阻塞其余条目', async () => {
    const registry = createProcessRegistry(registryPath);
    registry.register(makeEntry(111));
    registry.register(makeEntry(222));
    await registry.reapOrphansOnBoot(async (entry) => {
      if (entry.pid === 111) throw new Error('taskkill failed');
      return true;
    });
    expect(registry.list()).toEqual([]);
  });
});
