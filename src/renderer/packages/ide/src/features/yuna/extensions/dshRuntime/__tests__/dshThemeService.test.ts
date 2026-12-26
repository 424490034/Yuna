/**
 * @jest-environment jsdom
 */
/**
 * dshThemeService 用例：ThemeRuntime 契约面（注册/偏好/快照/覆盖层/事件）与宿主令牌呈现。
 */
import fs from 'node:fs';
import path from 'node:path';

import { createDshPluginContext } from '../dshContextShim';
import {
  buildHostTokenValues,
  createDshThemePresenter,
  DSH_THEME_TOKEN_ALIASES,
} from '../dshThemeHostApply';
import { createDshThemeService, resetDshThemeServiceForTest } from '../dshThemeService';

/** 清理根节点外观，避免呈现器跨用例残留 */
function resetRootAppearance(): void {
  document.documentElement.removeAttribute('style');
  document.documentElement.removeAttribute('data-color-scheme');
  document.getElementById('dsh-theme-host-overrides')?.remove();
}

/** 读取主题接管样式表内容 */
function readOverrideCss(): string {
  return document.getElementById('dsh-theme-host-overrides')?.textContent ?? '';
}

beforeEach(() => {
  resetDshThemeServiceForTest();
  resetRootAppearance();
});

afterEach(() => {
  resetDshThemeServiceForTest();
  resetRootAppearance();
});

describe('createDshThemeService 契约', () => {
  it('内置 light/dark 常驻、默认偏好 system 且快照引用在变更前稳定', () => {
    const emit = jest.fn();
    const service = createDshThemeService(emit, createDshThemePresenter(document));
    const first = service.getTheme();
    expect(first.preference).toBe('system');
    expect(first.themes.map((theme) => theme.id)).toEqual(['light', 'dark']);
    expect(first.active.id).toBe('light');
    expect(service.getTheme()).toBe(first);
    expect(emit).not.toHaveBeenCalled();
  });

  it('setTheme 校验未知 id，切换已注册主题递增版本并派发 theme/change', () => {
    const emit = jest.fn();
    const service = createDshThemeService(emit, createDshThemePresenter(document));
    expect(() => service.setTheme('missing')).toThrow('not registered');
    service.register({ id: 'paper', colorScheme: 'light', tokens: { '--dsw-alias-bg-base': '#fff' } });
    const revisionAfterRegister = service.getTheme().revision;
    emit.mockClear();

    service.setTheme('paper');
    expect(service.getTheme().preference).toBe('paper');
    expect(service.getTheme().revision).toBe(revisionAfterRegister + 1);
    expect(emit).toHaveBeenCalledWith('theme/change', service.getTheme());

    // info 同偏好去重：不递增版本也不重复派发
    emit.mockClear();
    service.setTheme('paper');
    expect(emit).not.toHaveBeenCalled();
  });

  it('register 拒绝重复 id 与 system；注销生效主题后偏好回落 system', () => {
    const service = createDshThemeService(jest.fn(), createDshThemePresenter(document));
    expect(() => service.register({ id: 'system', colorScheme: 'light', tokens: {} })).toThrow(
      'preference',
    );
    expect(() => service.register({ id: 'dark', colorScheme: 'dark', tokens: {} })).toThrow(
      'already registered',
    );
    const dispose = service.register({ id: 'paper', colorScheme: 'light', tokens: {} });
    expect(service.getTheme().themes.map((theme) => theme.id)).toContain('paper');
    service.setTheme('paper');
    dispose();
    expect(service.getTheme().themes.map((theme) => theme.id)).not.toContain('paper');
    expect(service.getTheme().preference).toBe('system');
    // info 重复调用注销幂等
    expect(() => dispose()).not.toThrow();
  });

  it('overrideTokens 校验单值字符串并支持按明暗合成与移除', () => {
    const service = createDshThemeService(jest.fn(), createDshThemePresenter(document));
    service.register({ id: 'paper', colorScheme: 'dark', tokens: { '--dsw-alias-bg-base': '#000' } });
    service.setTheme('paper');
    expect(() =>
      service.overrideTokens('pkg', { '--dsw-alias-bg-base': '#111' as unknown as { light: string; dark: string } }),
    ).toThrow('bare string');
    expect(() =>
      service.overrideTokens('pkg', { '--dsw-alias-bg-base': { light: '#111' } as unknown as { light: string; dark: string } }),
    ).toThrow('{ light, dark }');

    const remove = service.overrideTokens('pkg', {
      '--dsw-alias-bg-base': { light: '#eee', dark: '#111' },
    });
    expect(service.getTheme().active.tokens['--dsw-alias-bg-base']).toBe('#111');
    expect(service.exportInspectTokens().map((token) => token.name)).toContain('--dsw-alias-bg-base');
    remove();
    expect(service.getTheme().active.tokens['--dsw-alias-bg-base']).toBe('#000');
  });
});

describe('宿主令牌呈现桥', () => {
  it('按别名优先序把 DSH 令牌映射为宿主令牌（首个语义别名优先）', () => {
    const values = buildHostTokenValues({
      '--dsw-alias-bg-base': 'rgb(1, 2, 3)',
      '--dsw-alias-bg-layer-1': 'rgb(4, 5, 6)',
      '--dsw-specific-bubble': 'rgb(7, 8, 9)',
      '--dsw-unmapped-token': '#fff',
    });
    expect(values.get('--void-bg-0')).toBe('rgb(1, 2, 3)');
    expect(values.get('--void-bg-1')).toBe('rgb(4, 5, 6)');
    expect(values.size).toBe(2);
  });

  it('主题生效时经独立样式表接管宿主令牌与配色属性，交还内置后移除并恢复', () => {
    const root = document.documentElement;
    root.style.setProperty('--void-bg-0', 'rgb(9, 9, 9)');
    root.setAttribute('data-color-scheme', 'light');
    const service = createDshThemeService(jest.fn(), createDshThemePresenter(document));
    service.register({
      id: 'ink',
      colorScheme: 'dark',
      tokens: {
        '--dsw-alias-bg-base': 'rgb(10, 20, 30)',
        '--dsw-alias-brand-primary': 'rgb(200, 100, 50)',
      },
    });
    service.setTheme('ink');
    const css = readOverrideCss();
    expect(css).toContain('--void-bg-0: rgb(10, 20, 30) !important;');
    expect(css).toContain('--void-accent: rgb(200, 100, 50) !important;');
    // info 宿主原有内联值不被改动，交还内置后直接生效
    expect(root.style.getPropertyValue('--void-bg-0')).toBe('rgb(9, 9, 9)');
    expect(root.getAttribute('data-color-scheme')).toBe('dark');

    service.setTheme('system');
    expect(document.getElementById('dsh-theme-host-overrides')).toBeNull();
    expect(root.style.getPropertyValue('--void-bg-0')).toBe('rgb(9, 9, 9)');
    expect(root.getAttribute('data-color-scheme')).toBe('light');
  });

  it('宿主重写内联外观与配色属性后，主题接管仍保持并有刷新信号', async () => {
    const root = document.documentElement;
    root.setAttribute('data-color-scheme', 'light');
    const service = createDshThemeService(jest.fn(), createDshThemePresenter(document));
    service.register({
      id: 'ink',
      colorScheme: 'dark',
      tokens: { '--dsw-alias-bg-base': 'rgb(10, 20, 30)' },
    });
    service.setTheme('ink');
    const cssBefore = readOverrideCss();
    expect(cssBefore).toContain('--void-bg-0: rgb(10, 20, 30) !important;');

    // info 模拟宿主外观重应用：清理内联令牌并改回宿主配色
    root.style.removeProperty('--void-bg-0');
    root.style.setProperty('--void-accent', 'rgb(1, 1, 1)');
    root.setAttribute('data-color-scheme', 'light');
    await Promise.resolve();
    await Promise.resolve();

    expect(readOverrideCss()).toBe(cssBefore);
    expect(root.getAttribute('data-color-scheme')).toBe('dark');
    expect(root.style.getPropertyValue('--dsh-theme-revision')).not.toBe('');

    service.setTheme('system');
    expect(root.style.getPropertyValue('--dsh-theme-revision')).toBe('');
  });

  it('主题提供基础层时把宿主外壳令牌派生到主题层色', () => {
    const service = createDshThemeService(jest.fn(), createDshThemePresenter(document));
    service.register({
      id: 'ink',
      colorScheme: 'dark',
      tokens: {
        '--dsw-alias-bg-base': 'rgb(10, 20, 30)',
        '--dsw-alias-bg-layer-1': 'rgb(20, 30, 40)',
        '--dsw-alias-bg-layer-2': 'rgb(30, 40, 50)',
        '--dsw-alias-brand-primary': 'rgb(200, 100, 50)',
      },
    });
    service.setTheme('ink');
    const css = readOverrideCss();
    expect(css).toContain('--void-settings-root-bg: var(--void-bg-1) !important;');
    expect(css).toContain('--void-settings-sidebar-bg: var(--void-bg-2) !important;');
    expect(css).toContain('--void-settings-backdrop-bg: var(--void-bg-0) !important;');
    expect(css).toContain('--void-accent-cool: var(--void-accent) !important;');
    service.setTheme('system');
    expect(document.getElementById('dsh-theme-host-overrides')).toBeNull();
  });

  it('主题未提供基础层时不派生外壳表面令牌，仅品牌色派生', () => {
    const service = createDshThemeService(jest.fn(), createDshThemePresenter(document));
    service.register({
      id: 'accent-only',
      colorScheme: 'dark',
      tokens: { '--dsw-alias-brand-primary': 'rgb(200, 100, 50)' },
    });
    service.setTheme('accent-only');
    const css = readOverrideCss();
    expect(css).toContain('--void-accent: rgb(200, 100, 50) !important;');
    expect(css).toContain('--void-accent-cool: var(--void-accent) !important;');
    expect(css).not.toContain('--void-settings-root-bg');
    expect(css).not.toContain('--void-settings-sidebar-bg');
    service.setTheme('system');
  });

  it('宿主别名表与 styles/index.css 别名层逐项一致', () => {
    const cssPath = path.resolve(__dirname, '../../../styles/index.css');
    const lines = fs.readFileSync(cssPath, 'utf8').split(/\r?\n/);
    const cssPairs = new Set<string>();
    let inAliasBlock = false;
    for (const line of lines) {
      if (line.includes('.ref-plugin-slot-scope,')) {
        inAliasBlock = true;
        continue;
      }
      if (!inAliasBlock) {
        continue;
      }
      if (line.trim() === '}') {
        inAliasBlock = false;
        continue;
      }
      const match = line.match(/^\s*(--dsw-[a-z0-9-]+)\s*:\s*var\((--void-[a-z0-9-]+)\)\s*;?\s*$/);
      if (match) {
        cssPairs.add(`${match[1]}=>${match[2]}`);
      }
    }
    const tsPairs = new Set(DSH_THEME_TOKEN_ALIASES.map(([dsw, host]) => `${dsw}=>${host}`));
    expect(cssPairs.size).toBeGreaterThan(40);
    expect([...cssPairs].sort()).toEqual([...tsPairs].sort());
  });
});

describe('ctx.theme 集成', () => {
  it('ctx.theme 与 ctx.get("theme") 同源，theme/change 事件送达插件 ctx.on', () => {
    const bundle = createDshPluginContext('user:theme');
    const ctx = bundle.ctx as unknown as {
      theme: {
        register: (definition: {
          id: string;
          colorScheme: 'light' | 'dark';
          tokens: Record<string, string>;
        }) => () => void;
        setTheme: (id: string) => void;
        getTheme: () => { preference: string };
      };
      get: (name: string) => unknown;
      on: (name: string, handler: (payload?: unknown) => void) => () => void;
    };
    expect(ctx.get('theme')).toBe(ctx.theme);
    const snapshots: string[] = [];
    ctx.on('theme/change', (payload) => {
      const snapshot = payload as { preference: string };
      snapshots.push(snapshot.preference);
    });
    ctx.theme.register({
      id: 'bamboo',
      colorScheme: 'light',
      tokens: { '--dsw-alias-bg-base': 'rgb(239, 248, 241)' },
    });
    ctx.theme.setTheme('bamboo');
    expect(ctx.theme.getTheme().preference).toBe('bamboo');
    expect(snapshots).toContain('bamboo');
    expect(readOverrideCss()).toContain('--void-bg-0: rgb(239, 248, 241) !important;');
  });
});

it('主题快照暴露 fontSizes/fontFamilies（官方布局 ThemePresenter 消费）', () => {
  const service = createDshThemeService(jest.fn(), createDshThemePresenter(document));
  const snapshot = service.getTheme();
  expect(snapshot.fontSizes).toEqual({ text: 13, code: 12, terminal: 12 });
  expect(snapshot.fontFamilies.text).toContain('sans-serif');
  expect(snapshot.fontFamilies.code).toContain('monospace');
  expect(snapshot.fontFamilies.terminal).toContain('monospace');
});
