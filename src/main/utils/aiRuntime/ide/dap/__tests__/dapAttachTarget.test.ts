/**
 * DAP 附加目标探测单测：pid 运行时推断、端口 V8 探测与显式适配器优先
 *
 * @jest-environment node
 */

import { selectAttachAdapter } from '../dapConfigCore';
import type { DapAdapterDefinition } from '../dapAdapters';
import {
  normalizeAttachPid,
  runtimeAdapterNameForImage,
  runtimeAdapterForPid,
} from '../dapTargetProbeCore';

/** 构造可用适配器 */
function adapter(id: string): DapAdapterDefinition {
  return {
    id,
    command: process.execPath,
    args: [],
    fileTypes: [],
    rootMarkers: [],
    attachDefaults: { request: 'attach' },
  };
}

/** 构造附加配置表 */
function configs(): Map<string, DapAdapterDefinition> {
  return new Map([
    ['js-debug-adapter', adapter('js-debug-adapter')],
    ['debugpy', adapter('debugpy')],
    ['custom', adapter('custom')],
  ]);
}

describe('pid 与 V8 探测基础函数', () => {
  it('pid 归一化与可执行名映射', () => {
    expect(normalizeAttachPid(123)).toBe(123);
    expect(normalizeAttachPid(0)).toBeUndefined();
    expect(normalizeAttachPid(1.5)).toBeUndefined();
    expect(normalizeAttachPid(undefined)).toBeUndefined();
    expect(runtimeAdapterNameForImage('node.exe')).toBe('js-debug-adapter');
    expect(runtimeAdapterNameForImage('python3.12')).toBe('debugpy');
    expect(runtimeAdapterNameForImage('bash')).toBeUndefined();
  });

  it('按注入的可执行名推断运行时适配器', () => {
    expect(runtimeAdapterForPid(10, () => 'node')).toBe('js-debug-adapter');
    expect(runtimeAdapterForPid(11, () => 'python')).toBe('debugpy');
    expect(runtimeAdapterForPid(12, () => null)).toBeUndefined();
    expect(runtimeAdapterForPid(0, () => 'node')).toBeUndefined();
  });
});

describe('selectAttachAdapter 自动选择', () => {
  it('pid 指向 node 时自动选择 js-debug', async () => {
    const selection = await selectAttachAdapter({
      cwd: process.cwd(),
      pid: 42,
      configs: configs(),
      resolveExecutableName: () => 'node',
    });
    expect(selection.kind).toBe('adapter');
    if (selection.kind === 'adapter') {
      expect(selection.adapter.id).toBe('js-debug-adapter');
    }
  });

  it('pid 指向 python 时自动选择 debugpy', async () => {
    const selection = await selectAttachAdapter({
      cwd: process.cwd(),
      pid: 43,
      configs: configs(),
      resolveExecutableName: () => 'python3',
    });
    expect(selection.kind).toBe('adapter');
    if (selection.kind === 'adapter') {
      expect(selection.adapter.id).toBe('debugpy');
    }
  });

  it('端口探测到 V8 选择 js-debug，否则回退 debugpy', async () => {
    const withV8 = await selectAttachAdapter({
      cwd: process.cwd(),
      port: 9229,
      configs: configs(),
      probeV8Inspector: async () => true,
    });
    expect(withV8.kind).toBe('adapter');
    if (withV8.kind === 'adapter') {
      expect(withV8.adapter.id).toBe('js-debug-adapter');
    }
    const withoutV8 = await selectAttachAdapter({
      cwd: process.cwd(),
      port: 9229,
      configs: configs(),
      probeV8Inspector: async () => false,
    });
    expect(withoutV8.kind).toBe('adapter');
    if (withoutV8.kind === 'adapter') {
      expect(withoutV8.adapter.id).toBe('debugpy');
    }
  });

  it('显式适配器优先且不触达探测', async () => {
    let probed = false;
    const selection = await selectAttachAdapter({
      cwd: process.cwd(),
      adapterId: 'custom',
      port: 9229,
      configs: configs(),
      probeV8Inspector: async () => {
        probed = true;
        return true;
      },
    });
    expect(selection.kind).toBe('adapter');
    if (selection.kind === 'adapter') {
      expect(selection.adapter.id).toBe('custom');
    }
    expect(probed).toBe(false);
  });
});
