/**
 * memoryGlobalScopeCore 测试 — 记忆 global 写入作用域门控
 *
 * 覆盖：global 默认关闭、per-project 下拒收 global、显式开关后才可用、
 * 运行时保存门控与全局 bank 跨项目召回。
 */
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import {
  isGlobalMemoryScopeAvailable,
  readMemoryGlobalScopeEnabled,
  readMnemopiScoping,
  resolveMemoryWriteScope,
} from './memoryGlobalScopeCore';
import { MemoryRuntimeCore } from './memoryRuntimeCore';

describe('记忆作用域设置解析', () => {
  it('默认：global 关闭、bank 作用域 per-project、不可用', () => {
    expect(readMemoryGlobalScopeEnabled(undefined)).toBe(false);
    expect(readMnemopiScoping(undefined)).toBe('per-project');
    expect(isGlobalMemoryScopeAvailable(undefined)).toBe(false);
  });

  it('兼容 flat key 与嵌套 memory 字段', () => {
    expect(readMemoryGlobalScopeEnabled({ 'memory.globalScope': true })).toBe(true);
    expect(readMemoryGlobalScopeEnabled({ memory: { globalScope: true } })).toBe(true);
    expect(readMnemopiScoping({ 'memory.mnemopiScoping': 'global' })).toBe('global');
    expect(readMnemopiScoping({ memory: { mnemopiScoping: 'per-project-tagged' } })).toBe(
      'per-project-tagged',
    );
    expect(readMnemopiScoping({ 'memory.mnemopiScoping': 'bogus' })).toBe('per-project');
  });

  it('仅 mnemopi 后端且作用域非 per-project、开关显式打开时可用', () => {
    const base = {
      'memory.backend': 'mnemopi',
      'memory.globalScope': true,
      'memory.mnemopiScoping': 'per-project-tagged',
    };
    expect(isGlobalMemoryScopeAvailable(base)).toBe(true);
    expect(isGlobalMemoryScopeAvailable({ ...base, 'memory.mnemopiScoping': 'global' })).toBe(true);
    expect(isGlobalMemoryScopeAvailable({ ...base, 'memory.mnemopiScoping': 'per-project' })).toBe(false);
    expect(isGlobalMemoryScopeAvailable({ ...base, 'memory.backend': 'local' })).toBe(false);
    expect(isGlobalMemoryScopeAvailable({ 'memory.backend': 'mnemopi' })).toBe(false);
  });
});

describe('resolveMemoryWriteScope 写入门控', () => {
  it('默认写入当前项目作用域', () => {
    expect(resolveMemoryWriteScope({ settings: { 'memory.backend': 'mnemopi' } })).toEqual({
      ok: true,
      scope: 'project',
    });
  });

  it('开关关闭时拒收 global 并区分原因', () => {
    expect(
      resolveMemoryWriteScope({
        settings: {
          'memory.backend': 'mnemopi',
          'memory.mnemopiScoping': 'per-project-tagged',
        },
        requested: 'global',
      }),
    ).toEqual({ ok: false, error: 'global-scope-disabled' });
    expect(
      resolveMemoryWriteScope({
        settings: { 'memory.backend': 'mnemopi' },
        requested: 'global',
      }),
    ).toEqual({ ok: false, error: 'global-scope-unavailable' });
  });

  it('开关打开且作用域允许时放行 global', () => {
    expect(
      resolveMemoryWriteScope({
        settings: {
          'memory.backend': 'mnemopi',
          'memory.globalScope': true,
          'memory.mnemopiScoping': 'per-project-tagged',
        },
        requested: 'global',
      }),
    ).toEqual({ ok: true, scope: 'global' });
  });
});

describe('MemoryRuntimeCore 全局写入接线', () => {
  let dir = '';

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-mem-global-'));
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('开关关闭时 save 拒收 global', async () => {
    const runtime = new MemoryRuntimeCore({
      'memory.backend': 'mnemopi',
      'memory.mnemopiScoping': 'per-project-tagged',
    });
    await expect(
      runtime.save({ agentDir: dir, cwd: 'C:/proj-a' }, { content: '全局偏好', scope: 'global' }),
    ).rejects.toThrow('global-scope-disabled');
  });

  it('开关打开且 tagged 作用域：全局记忆可被其他项目召回', async () => {
    const settings = {
      'memory.backend': 'mnemopi',
      'memory.globalScope': true,
      'memory.mnemopiScoping': 'per-project-tagged',
    };
    const writer = new MemoryRuntimeCore(settings);
    const saved = await writer.save(
      { agentDir: dir, cwd: 'C:/proj-a' },
      { content: '全局编码偏好', scope: 'global' },
    );
    expect(saved.stored).toBe(1);

    const reader = new MemoryRuntimeCore(settings);
    const found = await reader.search({ agentDir: dir, cwd: 'C:/proj-b' }, '全局编码');
    expect(found.count).toBe(1);
    expect(found.items[0]?.content).toBe('全局编码偏好');
  });

  it('per-project 作用域即使开关打开也拒收 global', async () => {
    const runtime = new MemoryRuntimeCore({
      'memory.backend': 'mnemopi',
      'memory.globalScope': true,
      'memory.mnemopiScoping': 'per-project',
    });
    await expect(
      runtime.save({ agentDir: dir, cwd: 'C:/proj-a' }, { content: '全局偏好', scope: 'global' }),
    ).rejects.toThrow('global-scope-unavailable');
  });
});

