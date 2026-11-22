/**
 * @jest-environment jsdom
 */
import { createRequire } from 'node:module';

/** 以 CommonJS 方式加载 Web 脚本 */
const requireWeb = createRequire(__filename);

/** 主题偏好 */
type ThemePreference = 'system' | 'light' | 'dark';

/** 主题模块结构 */
interface ThemeShape {
  /** 初始化主题控制 */
  init: (node?: HTMLSelectElement | null) => ThemePreference;
  /** 应用主题偏好 */
  apply: (value: ThemePreference | string) => 'light' | 'dark';
  /** 解析实际主题 */
  resolve: (value: ThemePreference | string) => 'light' | 'dark';
  /** 读取当前偏好 */
  getPreference: () => ThemePreference;
}

/** 弹窗模块结构 */
interface DialogShape {
  /** 打开弹窗 */
  open: (options: {
    title?: string;
    body?: HTMLElement;
    actions?: Array<{ label: string; onClick?: () => void }>;
    focus?: HTMLElement;
  }) => void;
  /** 关闭弹窗 */
  close: () => void;
}

/** 系统浅色偏好 */
let systemLight = true;
/** 系统主题监听器 */
const mediaListeners = new Set<() => void>();

/**
 * 构建 matchMedia 桩
 * @param query 媒体查询
 * @returns 查询结果
 */
const matchMediaStub = (query: string): MediaQueryList =>
  ({
    matches: query.indexOf('prefers-color-scheme: light') >= 0 && systemLight,
    media: query,
    onchange: null,
    addEventListener: (_name: string, listener: EventListenerOrEventListenerObject) => {
      if (typeof listener === 'function') {
        mediaListeners.add(listener as () => void);
      }
    },
    removeEventListener: (
      _name: string,
      listener: EventListenerOrEventListenerObject,
    ) => {
      if (typeof listener === 'function') {
        mediaListeners.delete(listener as () => void);
      }
    },
    addListener: (listener: () => void) => {
      mediaListeners.add(listener);
    },
    removeListener: (listener: () => void) => {
      mediaListeners.delete(listener);
    },
    dispatchEvent: () => false,
  }) as MediaQueryList;

/**
 * 读取主题模块
 * @returns 主题模块
 */
const loadTheme = (): ThemeShape => {
  requireWeb('../web/theme.js');
  return (window as unknown as { YunaTheme: ThemeShape }).YunaTheme;
};

/**
 * 读取弹窗模块
 * @returns 弹窗模块
 */
const loadDialogs = (): DialogShape => {
  requireWeb('../web/ui.js');
  requireWeb('../web/dialogs.js');
  return (window as unknown as { YunaDialogs: DialogShape }).YunaDialogs;
};

describe('web 主题跟随', () => {
  beforeAll(() => {
    document.body.innerHTML = `
      <select id="theme-select">
        <option value="system">跟随系统</option>
        <option value="light">浅色</option>
        <option value="dark">深色</option>
      </select>
    `;
  });

  beforeEach(() => {
    systemLight = true;
    mediaListeners.clear();
    window.localStorage.clear();
    window.matchMedia = matchMediaStub;
    globalThis.matchMedia = matchMediaStub;
  });

  it('系统主题变化解析为浅色或深色', () => {
    const theme = loadTheme();
    expect(theme.apply('system')).toBe('light');
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
    expect(
      document.documentElement.getAttribute('data-theme-preference'),
    ).toBe('system');

    systemLight = false;
    expect(theme.apply('system')).toBe('dark');
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
  });

  it('手动浅色与深色覆盖系统主题', () => {
    const theme = loadTheme();
    expect(theme.apply('dark')).toBe('dark');
    expect(theme.apply('light')).toBe('light');
    expect(theme.getPreference()).toBe('light');
    expect(theme.resolve('dark')).toBe('dark');
  });

  it('读取存储偏好并响应选择与系统变化', () => {
    const theme = loadTheme();
    const select = document.getElementById('theme-select') as HTMLSelectElement;
    window.localStorage.setItem('yuna.headless.theme', 'system');
    theme.init(select);
    expect(select.value).toBe('system');
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');

    systemLight = false;
    mediaListeners.forEach((listener) => listener());
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');

    select.value = 'light';
    select.dispatchEvent(new Event('change'));
    expect(window.localStorage.getItem('yuna.headless.theme')).toBe('light');
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');

    systemLight = false;
    mediaListeners.forEach((listener) => listener());
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
  });

  it('非法偏好回退为系统主题', () => {
    const theme = loadTheme();
    expect(theme.apply('neon')).toBe('light');
    expect(theme.getPreference()).toBe('system');
  });
});

describe('web 弹窗键盘与焦点', () => {
  /** 弹窗模块 */
  let dialogs: DialogShape;

  beforeAll(() => {
    document.body.innerHTML = `
      <main id="main-content" tabindex="-1"></main>
      <button id="trigger" type="button">打开弹窗</button>
      <div id="modal" hidden>
        <div id="modal-backdrop"></div>
        <div
          class="modal__panel"
          role="dialog"
          aria-modal="true"
          aria-labelledby="modal-title"
          aria-describedby="modal-body"
          tabindex="-1"
        >
          <h3 id="modal-title"></h3>
          <button id="modal-close" type="button">关闭</button>
          <div id="modal-body"></div>
          <div id="modal-actions"></div>
        </div>
      </div>
    `;
    dialogs = loadDialogs();
  });

  beforeEach(() => {
    jest.useFakeTimers();
    const modal = document.getElementById('modal') as HTMLElement;
    modal.hidden = true;
    (document.getElementById('modal-title') as HTMLElement).textContent = '';
    (document.getElementById('modal-body') as HTMLElement).textContent = '';
    (document.getElementById('modal-actions') as HTMLElement).textContent = '';
    (document.getElementById('trigger') as HTMLButtonElement).focus();
  });

  afterEach(() => {
    dialogs.close();
    jest.clearAllTimers();
    jest.useRealTimers();
  });

  /**
   * 打开含两个操作按钮的弹窗
   */
  const openDialog = (): void => {
    dialogs.open({
      title: '测试弹窗',
      body: document.createElement('p'),
      actions: [{ label: '取消' }, { label: '确定' }],
    });
    jest.runOnlyPendingTimers();
  };

  it('打开后焦点进入弹窗，关闭后回到触发按钮', () => {
    const modal = document.getElementById('modal') as HTMLElement;
    const trigger = document.getElementById('trigger') as HTMLButtonElement;
    expect(document.activeElement).toBe(trigger);

    openDialog();
    expect(modal.hidden).toBe(false);
    expect(document.activeElement).toBe(document.getElementById('modal-close'));

    document.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    );
    expect(modal.hidden).toBe(true);
    expect(document.activeElement).toBe(trigger);
  });

  it('Tab 与 Shift+Tab 在弹窗内循环', () => {
    openDialog();
    const buttons = Array.from(
      document.querySelectorAll<HTMLButtonElement>(
        '#modal-close, #modal-actions button',
      ),
    );
    const first = buttons[0];
    const last = buttons[buttons.length - 1];
    expect(first).toBe(document.getElementById('modal-close'));

    last.focus();
    document.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }),
    );
    expect(document.activeElement).toBe(first);

    first.focus();
    document.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Tab',
        shiftKey: true,
        bubbles: true,
      }),
    );
    expect(document.activeElement).toBe(last);
  });

  it('焦点移出弹窗时自动拉回', () => {
    openDialog();
    const trigger = document.getElementById('trigger') as HTMLButtonElement;
    const closeButton = document.getElementById('modal-close') as HTMLButtonElement;

    trigger.focus();
    trigger.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    expect(document.activeElement).toBe(closeButton);
  });
});
