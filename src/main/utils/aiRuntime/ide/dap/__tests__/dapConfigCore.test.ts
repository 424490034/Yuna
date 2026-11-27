/**
 * DAP 配置源与适配器选择单测
 *
 * @jest-environment node
 */

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  loadDapAdapterConfigs,
  selectAttachAdapter,
  selectLaunchAdapter,
} from '../dapConfigCore';

describe('dapConfigCore', () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'dap-config-'));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
  });

  it('读取工作区 dap.json 覆盖内置适配器', () => {
    writeFileSync(
      path.join(dir, 'dap.json'),
      JSON.stringify({
        adapters: {
          debugpy: { command: process.execPath, args: ['-e', '0'] },
          custom: {
            command: process.execPath,
            fileTypes: ['.xyz'],
            rootMarkers: ['marker.txt'],
            launchDefaults: { request: 'launch' },
          },
        },
      }),
      'utf8',
    );
    const configs = loadDapAdapterConfigs(dir);
    expect(configs.get('debugpy')?.command).toBe(process.execPath);
    expect(configs.get('debugpy')?.args).toEqual(['-e', '0']);
  });

  it('读取 YAML 配置覆盖', () => {
    writeFileSync(
      path.join(dir, 'dap.yaml'),
      `adapters:\n  debugpy:\n    command: ${JSON.stringify(process.execPath)}\n    args: ["-c", "1"]\n`,
      'utf8',
    );
    const configs = loadDapAdapterConfigs(dir);
    expect(configs.get('debugpy')?.command).toBe(process.execPath);
    expect(configs.get('debugpy')?.args).toEqual(['-c', '1']);
  });

  it('按扩展名与根标记选择启动适配器', () => {
    mkdirSync(path.join(dir, 'src'));
    writeFileSync(path.join(dir, 'pyproject.toml'), '# py', 'utf8');
    writeFileSync(
      path.join(dir, 'dap.json'),
      JSON.stringify({ adapters: { debugpy: { command: process.execPath } } }),
      'utf8',
    );
    const program = path.join(dir, 'src', 'main.py');
    writeFileSync(program, 'print(1)', 'utf8');
    const configs = loadDapAdapterConfigs(dir);
    const selection = selectLaunchAdapter({ program, cwd: dir, configs });
    expect(selection.kind).toBe('adapter');
    if (selection.kind === 'adapter') {
      expect(selection.adapter.id).toBe('debugpy');
    }
  });

  it('显式指定不可用适配器时返回 unavailable', () => {
    const program = path.join(dir, 'main.py');
    writeFileSync(program, 'print(1)', 'utf8');
    const selection = selectLaunchAdapter({
      program,
      cwd: dir,
      adapterId: 'debugpy',
      configs: new Map([
        [
          'debugpy',
          {
            id: 'debugpy',
            command: path.join(dir, 'missing-adapter'),
            args: [],
            fileTypes: ['.py'],
            rootMarkers: [],
          },
        ],
      ]),
    });
    expect(selection.kind).toBe('unavailable');
  });

  it('按附加端口选择适配器', async () => {
    const configs = loadDapAdapterConfigs(dir);
    configs.set('remote', {
      id: 'remote',
      command: process.execPath,
      args: [],
      fileTypes: [],
      rootMarkers: [],
      attachDefaults: { request: 'attach', port: 9229 },
    });
    const selection = await selectAttachAdapter({
      cwd: dir,
      port: 9229,
      configs,
      probeV8Inspector: async () => false,
    });
    expect(selection.kind).toBe('adapter');
    if (selection.kind === 'adapter') {
      expect(selection.adapter.id).toBe('remote');
    }
  });
});
