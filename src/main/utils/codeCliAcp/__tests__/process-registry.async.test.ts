// info ProcessRegistry 异步批量写盘测试：合并写、有界缓存、失败降级

import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { promises as fsPromises } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  PROCESS_REGISTRY_MAX_ENTRIES,
  createProcessRegistry,
} from '../process-registry';
import type { ProcessRegistryEntry } from '../../../../shared/types/codeCliAcp';
import { CodeCli } from '../../../../shared/types/codeCli';

// info 每用例独立临时目录
function makeRegistryPath(): string {
  return join(mkdtempSync(join(tmpdir(), 'codecli-acp-registry-async-')), 'registry.json');
}

// info 构造注册条目
function makeEntry(pid: number, registeredAt = pid): ProcessRegistryEntry {
  return {
    pid,
    threadId: `thread-${pid}`,
    cliId: CodeCli.CLAUDE_CODE,
    registeredAt,
  };
}

// info 读取落盘条目
function readEntries(filePath: string): ProcessRegistryEntry[] {
  const raw = JSON.parse(readFileSync(filePath, 'utf-8')) as {
    entries: ProcessRegistryEntry[];
  };
  return raw.entries;
}

describe('processRegistry 异步写盘', () => {
  let registryPath: string;

  beforeEach(() => {
    registryPath = makeRegistryPath();
  });

  afterEach(() => {
    const dir = join(registryPath, '..');
    if (existsSync(dir)) rmSync(dir, { recursive: true, force: true });
  });

  // info spawn 热路径不等待同步写，flush 一次批量落盘
  it('多次 register 合并且 flush 时只写一次', async () => {
    const writeSpy = jest.spyOn(fsPromises, 'writeFile');
    const registry = createProcessRegistry(registryPath);
    for (let index = 0; index < 20; index += 1) {
      registry.register(makeEntry(1000 + index));
    }
    expect(existsSync(registryPath)).toBe(false);
    await registry.flush();
    expect(writeSpy).toHaveBeenCalledTimes(1);
    expect(readEntries(registryPath)).toHaveLength(20);
    writeSpy.mockRestore();
  });

  // info 缓存有界：超出上限时淘汰最旧条目
  it('缓存条目数不超过上限', async () => {
    const registry = createProcessRegistry(registryPath);
    const total = PROCESS_REGISTRY_MAX_ENTRIES + 5;
    for (let index = 0; index < total; index += 1) {
      registry.register(makeEntry(2000 + index, index));
    }
    const entries = registry.list();
    expect(entries).toHaveLength(PROCESS_REGISTRY_MAX_ENTRIES);
    expect(entries.some((entry) => entry.pid === 2000)).toBe(false);
    await registry.flush();
  });

  // info 写盘失败不抛错，内存缓存仍可用并在下次 flush 重试
  it('写盘失败降级且下次 flush 重试', async () => {
    const writeSpy = jest
      .spyOn(fsPromises, 'writeFile')
      .mockRejectedValueOnce(new Error('disk full'));
    const registry = createProcessRegistry(registryPath);
    registry.register(makeEntry(3000));
    await expect(registry.flush()).resolves.toBeUndefined();
    expect(registry.list()).toHaveLength(1);
    expect(existsSync(registryPath)).toBe(false);
    writeSpy.mockRestore();
    await registry.flush();
    expect(existsSync(registryPath)).toBe(true);
    expect(readEntries(registryPath)[0]?.pid).toBe(3000);
  });
});
