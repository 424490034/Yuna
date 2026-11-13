// info 作用域运行态释放：工作区关闭与进程退出停止 watcher 并清空快照
jest.mock('node:fs', () => {
  const actual = jest.requireActual('node:fs') as typeof import('node:fs');
  return { ...actual, watch: jest.fn() };
});

import * as fsSync from 'node:fs';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import { clearSettingsForTests, registerSetting } from '../settingsRegistryCore';
import {
  disposeAllSettingsScopedRuntimes,
  disposeSettingsScopedRuntime,
  ensureSettingsScopedRuntime,
  getScopedSettingsSnapshot,
} from '../settingsScopedService';

// info 工作区临时目录
let workspaceRoot = '';

// info 监听器关闭计数
let closedWatchers = 0;

// info 最近一次装配的 watcher 关闭桩
const watchMock = jest.mocked(fsSync.watch);

beforeEach(async () => {
  clearSettingsForTests();
  registerSetting({ id: 'a.flag', type: 'boolean', default: false });
  workspaceRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-scoped-dispose-'));
  await fs.mkdir(path.join(workspaceRoot, '.yuna'), { recursive: true });
  closedWatchers = 0;
  watchMock.mockClear();
  watchMock.mockImplementation((() => ({
    on: () => undefined,
    close: () => {
      closedWatchers += 1;
    },
    ref: () => undefined,
    unref: () => undefined,
  })) as unknown as typeof fsSync.watch);
});

afterEach(async () => {
  disposeAllSettingsScopedRuntimes();
  await fs.rm(workspaceRoot, { recursive: true, force: true });
});

describe('settingsScopedService dispose', () => {
  it('关闭工作区时释放 watcher 并清空快照', async () => {
    const runtime = ensureSettingsScopedRuntime(workspaceRoot);
    await runtime.ready;
    expect(watchMock).toHaveBeenCalled();
    expect(getScopedSettingsSnapshot(workspaceRoot)).toBeDefined();
    disposeSettingsScopedRuntime(workspaceRoot);
    expect(closedWatchers).toBe(1);
    expect(getScopedSettingsSnapshot(workspaceRoot)).toBeUndefined();
  });

  it('进程退出时释放全部工作区运行态', async () => {
    const first = ensureSettingsScopedRuntime(workspaceRoot);
    await first.ready;
    const secondRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-scoped-dispose-'));
    await fs.mkdir(path.join(secondRoot, '.yuna'), { recursive: true });
    const second = ensureSettingsScopedRuntime(secondRoot);
    await second.ready;
    disposeAllSettingsScopedRuntimes();
    expect(closedWatchers).toBe(2);
    expect(getScopedSettingsSnapshot(workspaceRoot)).toBeUndefined();
    expect(getScopedSettingsSnapshot(secondRoot)).toBeUndefined();
    await fs.rm(secondRoot, { recursive: true, force: true });
  });
});
