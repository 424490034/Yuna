/**
 * E 层回归：明暗主题令牌完整性、关键面板共享类与初始主题解析。
 * 直接读取真实样式文件并调用主题解析模块，不做视觉替身。
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  INITIAL_WINDOW_THEME_QUERY_PARAM,
  readInitialWindowThemeSnapshot,
} from '../../../../../agent-chat/src/utils/initialWindowTheme';

/** 主题样式目录 */
const STYLE_DIR = 'src/renderer/packages/agent-chat/src/styles';

/** 读取样式文本 */
const readStyle = (file: string): string => readFileSync(join(STYLE_DIR, file), 'utf8');

/** 两套主题都必须提供的核心令牌 */
const REQUIRED_TOKENS = [
  '--void-bg-0',
  '--void-bg-1',
  '--void-fg-0',
  '--void-fg-2',
  '--void-border-soft',
  '--void-ring',
];

/** 关键面板共享类 */
const REQUIRED_PANEL_CLASSES = [
  '.ref-settings-panel',
  '.ref-settings-agent-card',
  '.ref-settings-git-field',
  '.ref-mcp-server-row',
  '.ref-service-list',
];

/** 测试用偏好存储，避免触碰真实本地数据 */
const createStorage = (initial: string | null = null) => {
  /** 存储内容 */
  let value = initial;
  return {
    getItem: (_key: string): string | null => value,
    setItem: (_key: string, next: string): void => {
      value = next;
    },
  };
};

describe('E 层：主题样式文件', () => {
  it('明暗两套主题均定义核心令牌且取值不同', () => {
    const dark = readStyle('theme-dark.css');
    const light = readStyle('theme-light.css');
    for (const token of REQUIRED_TOKENS) {
      expect(dark).toContain(token);
      expect(light).toContain(token);
    }
    expect(dark).not.toBe(light);
  });

  it('关键面板共享类在样式入口中存在', () => {
    const index = readStyle('index.css');
    for (const selector of REQUIRED_PANEL_CLASSES) {
      expect(index).toContain(selector);
    }
  });
});

describe('E 层：初始窗口主题解析', () => {
  it('查询参数中的深色主题直接生效', () => {
    const payload = encodeURIComponent(
      JSON.stringify({ colorMode: 'dark', scheme: 'dark', ui: null }),
    );
    const snapshot = readInitialWindowThemeSnapshot(
      `?${INITIAL_WINDOW_THEME_QUERY_PARAM}=${payload}`,
      { prefersDark: false, storage: createStorage() },
    );
    expect(snapshot).toMatchObject({ colorMode: 'dark', effectiveScheme: 'dark' });
  });

  it('system 模式按系统偏好解析为浅色', () => {
    const payload = encodeURIComponent(
      JSON.stringify({ colorMode: 'system', scheme: null, ui: null }),
    );
    const snapshot = readInitialWindowThemeSnapshot(
      `?${INITIAL_WINDOW_THEME_QUERY_PARAM}=${payload}`,
      { prefersDark: false, storage: createStorage() },
    );
    expect(snapshot).toMatchObject({ colorMode: 'system', effectiveScheme: 'light' });
  });

  it('查询参数缺失时回落到存储快照', () => {
    const stored = JSON.stringify({ colorMode: 'light', scheme: 'light', ui: null });
    const snapshot = readInitialWindowThemeSnapshot('', {
      prefersDark: true,
      storage: createStorage(stored),
    });
    expect(snapshot).toMatchObject({ colorMode: 'light', effectiveScheme: 'light' });
  });

  it('损坏载荷返回 null 而非抛出', () => {
    const snapshot = readInitialWindowThemeSnapshot(
      `?${INITIAL_WINDOW_THEME_QUERY_PARAM}=not-json`,
      { prefersDark: true, storage: createStorage() },
    );
    expect(snapshot).toBeNull();
  });
});
