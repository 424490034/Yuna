/**
 * petNotify.test.ts - 桌宠系统通知门禁与负载构造测试
 * 覆盖：总开关 / 前台免打扰 / 聚焦判定矩阵、负载默认值与截断、点击回会话、异常兜底。
 * @jest-environment node
 */

// info electron 桩：仅需 BrowserWindow.getFocusedWindow
jest.mock('electron', () => ({
  BrowserWindow: { getFocusedWindow: jest.fn() },
}));

// info 通知窗桩：记录调用参数，避免真实创建窗口
jest.mock('../../ElectronNotification', () => ({
  winNotification: jest.fn(),
}));

// info 日志桩：异常兜底不落盘
jest.mock('../../logger', () => ({
  aiLogger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

// info 设置存储桩：门禁读取由用例注入
jest.mock('../petSettingsStore', () => ({
  getPetSettingsStore: jest.fn(),
}));

// info 跳转桩：点击通知不得真实聚焦窗口
jest.mock('../petFocusThread', () => ({
  focusIdeThread: jest.fn(),
}));

import { winNotification } from '../../ElectronNotification';
import { getPetSettingsStore } from '../petSettingsStore';
import { focusIdeThread } from '../petFocusThread';
import {
  buildPetNotifyPayload,
  isPetChatThreadId,
  notifyPetWaitingInput,
  notifyPetWorkEnd,
  shouldNotifyPet,
} from '../petNotify';

/** 通知窗桩引用 */
const winNotificationMock = winNotification as jest.Mock;

/** 设置存储桩引用 */
const getPetSettingsStoreMock = getPetSettingsStore as unknown as jest.Mock;

/** 聚焦窗口桩引用 */
const getFocusedWindowMock = (
  jest.requireMock('electron') as { BrowserWindow: { getFocusedWindow: jest.Mock } }
).BrowserWindow.getFocusedWindow;

/** 跳转桩引用 */
const focusIdeThreadMock = focusIdeThread as unknown as jest.Mock;

/** 设置探针形状（仅通知相关字段） */
interface SettingsProbe {
  /** 系统通知总开关 */
  notificationsEnabled: boolean;
  /** 窗口聚焦时仍发系统通知 */
  notifyWhenFocused: boolean;
  /** 点击通知回会话开关 */
  clickToIde: boolean;
}

/** 构造设置探针（缺省全开） */
const makeSettings = (overrides: Partial<SettingsProbe> = {}): SettingsProbe => ({
  notificationsEnabled: overrides.notificationsEnabled ?? true,
  notifyWhenFocused: overrides.notifyWhenFocused ?? false,
  clickToIde: overrides.clickToIde ?? true,
});

/** 注入设置存储返回值 */
const injectSettings = (overrides: Partial<SettingsProbe> = {}): void => {
  const settings = makeSettings(overrides);
  getPetSettingsStoreMock.mockReturnValue({ getSettings: () => settings });
};

/**
 * 构造假聚焦窗口
 * @param url 页面地址（判定是否 ide 宿主；null=地址不可读）
 * @param visible 是否可见
 */
const makeFocusedWindow = (url: string | null, visible = false) => ({
  isDestroyed: () => false,
  isFocused: () => true,
  isVisible: () => visible,
  webContents: {
    getURL: () => {
      if (url === null) {
        throw new Error('webContents-unavailable');
      }
      return url;
    },
  },
});

/** ide 宿主页面地址 */
const IDE_URL = 'http://127.0.0.1:3000/packages/ide/ide.html?yunaWinId=w1';

/** 主窗口页面地址 */
const MAIN_URL = 'http://127.0.0.1:3000/index.html?hashRouter=main';

/** 等待动态导入链路落地（点击回调内的懒加载） */
const flushAsync = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

describe('shouldNotifyPet 门禁矩阵', () => {
  it('总开关关闭时无论聚焦与否都不通知', () => {
    const settings = makeSettings({ notificationsEnabled: false, notifyWhenFocused: true });
    expect(shouldNotifyPet({ settings, focused: false })).toBe(false);
    expect(shouldNotifyPet({ settings, focused: true })).toBe(false);
  });

  it('前台免打扰开启且 ide 聚焦时不通知', () => {
    const settings = makeSettings({ notifyWhenFocused: false });
    expect(shouldNotifyPet({ settings, focused: true })).toBe(false);
  });

  it('前台免打扰开启且 ide 未聚焦时通知', () => {
    const settings = makeSettings({ notifyWhenFocused: false });
    expect(shouldNotifyPet({ settings, focused: false })).toBe(true);
  });

  it('前台仍通知开启时聚焦也通知', () => {
    const settings = makeSettings({ notifyWhenFocused: true });
    expect(shouldNotifyPet({ settings, focused: true })).toBe(true);
    expect(shouldNotifyPet({ settings, focused: false })).toBe(true);
  });
});

describe('buildPetNotifyPayload 负载构造', () => {
  it('收工负载空文案回退默认值', () => {
    const content = buildPetNotifyPayload('work-end', {
      title: '  ',
      body: '',
    });
    expect(content.title).toBe('任务完成');
    expect(content.body).toBe('已收工');
  });

  it('等待输入负载空文案回退默认值', () => {
    const content = buildPetNotifyPayload('waiting-input', {
      title: '',
      body: '   ',
    });
    expect(content.title).toBe('等待你的输入');
    expect(content.body).toBe('需要你输入或确认');
  });

  it('超长标题与正文按上限截断并压缩空白', () => {
    const content = buildPetNotifyPayload('work-end', {
      title: `标题${'甲'.repeat(80)}`,
      body: `正文${'乙'.repeat(300)}`,
    });
    expect(content.title.length).toBeLessThanOrEqual(61);
    expect(content.body.length).toBeLessThanOrEqual(161);
    expect(content.body).not.toContain('  ');
    expect(content.body.endsWith('…')).toBe(true);
  });
});

describe('notifyPetWorkEnd / notifyPetWaitingInput 展示门禁', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    getFocusedWindowMock.mockReturnValue(null);
    focusIdeThreadMock.mockResolvedValue({ ok: true });
  });

  it('总开关关闭时不弹通知窗', () => {
    injectSettings({ notificationsEnabled: false });
    notifyPetWorkEnd({ title: '任务A', body: '已完成', threadId: 't1' });
    expect(winNotificationMock).not.toHaveBeenCalled();
  });

  it('前台免打扰开启且 ide 聚焦时不弹通知窗', () => {
    injectSettings({ notifyWhenFocused: false });
    getFocusedWindowMock.mockReturnValue(makeFocusedWindow(IDE_URL, true));
    notifyPetWaitingInput({ title: '任务A', body: '需要你输入', threadId: 't1' });
    expect(winNotificationMock).not.toHaveBeenCalled();
  });

  it('地址不可读时按聚焦且可见判定为专注，不弹通知窗', () => {
    injectSettings({ notifyWhenFocused: false });
    getFocusedWindowMock.mockReturnValue(makeFocusedWindow(null, true));
    notifyPetWaitingInput({ title: '任务A', body: '需要你输入', threadId: 't1' });
    expect(winNotificationMock).not.toHaveBeenCalled();
  });

  it('主窗口聚焦但不可见不算专注，仍弹通知窗', () => {
    injectSettings({ notifyWhenFocused: false });
    getFocusedWindowMock.mockReturnValue(makeFocusedWindow(MAIN_URL, false));
    notifyPetWorkEnd({ title: '任务A', body: '已完成', threadId: 't1' });
    expect(winNotificationMock).toHaveBeenCalledTimes(1);
    expect(winNotificationMock.mock.calls[0][0]).toMatchObject({
      title: '任务A',
      body: '已完成',
    });
  });

  it('前台仍通知开启且 ide 聚焦时弹通知窗', () => {
    injectSettings({ notifyWhenFocused: true });
    getFocusedWindowMock.mockReturnValue(makeFocusedWindow(IDE_URL, true));
    notifyPetWorkEnd({ title: '任务A', body: '已完成', threadId: 't1' });
    expect(winNotificationMock).toHaveBeenCalledTimes(1);
  });

  it('点击通知窗回到对应会话', async () => {
    injectSettings();
    notifyPetWorkEnd({ title: '任务A', body: '已完成', threadId: 't1' });
    const options = winNotificationMock.mock.calls[0][0] as { onClick?: () => void };
    expect(typeof options.onClick).toBe('function');
    options.onClick?.();
    await flushAsync();
    expect(focusIdeThreadMock).toHaveBeenCalledWith('t1');
    expect(focusIdeThreadMock).toHaveBeenCalledTimes(1);
  });

  it('关闭点击跳转时通知窗不带点击回调', () => {
    injectSettings({ clickToIde: false });
    notifyPetWorkEnd({ title: '任务A', body: '已完成', threadId: 't1' });
    const options = winNotificationMock.mock.calls[0][0] as { onClick?: () => void };
    expect(options.onClick).toBeUndefined();
  });

  it('缺少线程 id 时不挂点击回调', () => {
    injectSettings();
    notifyPetWorkEnd({ title: '任务A', body: '已完成', threadId: '  ' });
    const options = winNotificationMock.mock.calls[0][0] as { onClick?: () => void };
    expect(options.onClick).toBeUndefined();
  });

  it('设置读取异常时静默不抛错', () => {
    getPetSettingsStoreMock.mockImplementation(() => {
      throw new Error('store-broken');
    });
    expect(() =>
      notifyPetWorkEnd({ title: '任务A', body: '已完成', threadId: 't1' }),
    ).not.toThrow();
    expect(winNotificationMock).not.toHaveBeenCalled();
  });
});

describe('petNotify 桌宠内部对话线程判定', () => {
  it('pet-desktop- 前缀判定为桌宠线程', () => {
    expect(isPetChatThreadId('pet-desktop-main')).toBe(true);
    expect(isPetChatThreadId('pet-desktop-gemini#whisper')).toBe(true);
  });

  it('普通 ide 线程不判定为桌宠线程', () => {
    expect(isPetChatThreadId('thread-123')).toBe(false);
    expect(isPetChatThreadId('pet-desktop')).toBe(false);
  });
});
