/**
 * A 层回归：基础启动、窗口可见闸门、设置读写与作用域文件往返。
 * 仅调用真实模块，不依赖后端网络与本地用户数据。
 */

import {
  clearSettingsForTests,
  lookupSetting,
  registerSetting,
} from '../../main/utils/aiRuntime/ide/settings/settingsRegistryCore';
import { createLayeredSettings } from '../../main/utils/aiRuntime/ide/settings/layeredSettingsCore';
import {
  parseProjectSettingsFile,
  serializeProjectSettings,
} from '../../main/utils/aiRuntime/ide/settings/settingsScopedFileCore';
import {
  WINDOW_VISIBLE_TIMEOUT_MS,
  waitForWindowVisible,
  type WindowVisibilitySource,
} from '../../main/utils/startup/windowVisibleGate';

/** 窗口可见性桩，记录 show 监听数量 */
const createWindowStub = (visible: boolean): {
  source: WindowVisibilitySource;
  emitShow: () => void;
  listenerCount: () => number;
} => {
  /** 当前 show 监听器 */
  let listener: (() => void) | null = null;
  const source: WindowVisibilitySource = {
    isVisible: () => visible,
    once: (event, handler) => {
      if (event === 'show') {
        listener = handler;
      }
    },
    removeListener: (event, handler) => {
      if (event === 'show' && listener === handler) {
        listener = null;
      }
    },
  };
  return {
    source,
    emitShow: () => listener?.(),
    listenerCount: () => (listener ? 1 : 0),
  };
};

/** 读取已注册设置句柄，缺失时直接失败 */
const requireHandle = (id: string) => {
  const handle = lookupSetting(id);
  if (!handle) {
    throw new Error(`setting handle missing: ${id}`);
  }
  return handle;
};

describe('A 层：窗口可见闸门', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it('窗口已可见时立即返回且不悬挂监听', async () => {
    const stub = createWindowStub(true);
    await expect(waitForWindowVisible(stub.source)).resolves.toBeUndefined();
    expect(stub.listenerCount()).toBe(0);
  });

  it('窗口未可见时等待 show 事件并释放监听', async () => {
    const stub = createWindowStub(false);
    const gate = waitForWindowVisible(stub.source, 10_000);
    expect(stub.listenerCount()).toBe(1);
    stub.emitShow();
    await expect(gate).resolves.toBeUndefined();
    expect(stub.listenerCount()).toBe(0);
  });

  it('等待超时后仍会释放监听并继续', async () => {
    jest.useFakeTimers();
    const stub = createWindowStub(false);
    const gate = waitForWindowVisible(stub.source);
    expect(stub.listenerCount()).toBe(1);
    jest.advanceTimersByTime(WINDOW_VISIBLE_TIMEOUT_MS);
    await expect(gate).resolves.toBeUndefined();
    expect(stub.listenerCount()).toBe(0);
  });
});

describe('A 层：设置分层读写', () => {
  beforeEach(() => {
    clearSettingsForTests();
  });

  afterAll(() => {
    clearSettingsForTests();
  });

  it('global 写入回调持久化，project 覆盖后来源随层级变化', () => {
    registerSetting({ id: 'regression.a.flag', type: 'boolean', default: false });
    /** 记录持久化调用 */
    const persisted: Array<[string, unknown]> = [];
    const settings = createLayeredSettings({
      persistGlobal: (id, value) => persisted.push([id, value]),
    });
    const handle = requireHandle('regression.a.flag');

    settings.set(handle, true, 'global');
    expect(settings.get(handle)).toBe(true);
    expect(settings.provenance(handle)).toBe('global');
    expect(persisted).toEqual([['regression.a.flag', true]]);

    settings.set(handle, false, 'project');
    expect(settings.get(handle)).toBe(false);
    expect(settings.provenance(handle)).toBe('project');
  });

  it('运行时覆盖优先于持久化层，清除后回落到下层', () => {
    registerSetting({ id: 'regression.a.mode', type: 'string', default: 'balanced' });
    const settings = createLayeredSettings();
    const handle = requireHandle('regression.a.mode');

    settings.set(handle, 'fast', 'global');
    settings.override(handle, 'safe');
    expect(settings.get(handle)).toBe('safe');
    expect(settings.provenance(handle)).toBe('runtime');

    settings.clearOverride(handle);
    expect(settings.get(handle)).toBe('fast');
    expect(settings.provenance(handle)).toBe('global');
  });

  it('写入前经过类型校验，非法值不改变现有状态', () => {
    registerSetting({ id: 'regression.a.count', type: 'number', default: 2 });
    const settings = createLayeredSettings();
    const handle = requireHandle('regression.a.count');

    expect(() => settings.set(handle, 'bad', 'global')).toThrow();
    expect(settings.get(handle)).toBe(2);
    expect(settings.provenance(handle)).toBe('default');
  });
});

describe('A 层：作用域设置文件往返', () => {
  it('序列化后重新解析保持项目层与路径作用域一致', () => {
    const text = serializeProjectSettings({
      project: { 'regression.a.enabled': true },
      scopes: [
        {
          paths: ['/ws/packages/app'],
          rawPaths: ['packages/app'],
          values: { 'regression.a.enabled': false },
        },
      ],
    });
    const parsed = parseProjectSettingsFile({ text, workspaceRoot: '/ws', platform: 'linux' });
    expect(parsed.project).toEqual({ 'regression.a.enabled': true });
    expect(parsed.scopes).toEqual([
      {
        paths: ['/ws/packages/app'],
        rawPaths: ['packages/app'],
        values: { 'regression.a.enabled': false },
      },
    ]);
  });

  it('损坏 JSON 返回空层并只告警一次', () => {
    /** 收集告警文本 */
    const warnings: string[] = [];
    const parsed = parseProjectSettingsFile({
      text: '{ broken',
      workspaceRoot: '/ws',
      platform: 'linux',
      warn: (message) => warnings.push(message),
    });
    expect(parsed).toEqual({ project: {}, scopes: [] });
    expect(warnings).toHaveLength(1);
  });
});
