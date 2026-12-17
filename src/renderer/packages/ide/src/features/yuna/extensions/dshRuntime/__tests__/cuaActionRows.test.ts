/**
 * CUA 动作行用例：从客户端 bundle 中提取动作派生逻辑、图标表与 8 语言字典，
 * 校验 22 个方法派生的 49 个动作 kind 全部具备图标映射与非空本地化文案。
 */
import fs from 'node:fs';
import path from 'node:path';

/** 读取 CUA 客户端 bundle 源码 */
function readCuaClientSource(): string {
  return fs.readFileSync(
    path.join(process.cwd(), 'node_modules', '@deepseek-ai', 'dsh-cua', 'lib', 'client.js'),
    'utf8',
  );
}

/** 从 bundle 片段求值动作派生逻辑（actionKind 与依赖常量） */
function loadActionKind(source: string): {
  METHOD_KINDS: string[];
  actionKind: (method: string, params: Record<string, unknown>) => string | undefined;
} {
  const start = source.indexOf('const METHOD_KINDS=');
  const end = source.indexOf('function excerpt', start);
  if (start < 0 || end < 0) {
    throw new Error('未能定位动作派生逻辑片段');
  }
  const factory = new Function(
    `${source.slice(start, end)};return { METHOD_KINDS, actionKind };`,
  ) as () => {
    METHOD_KINDS: string[];
    actionKind: (method: string, params: Record<string, unknown>) => string | undefined;
  };
  return factory();
}

/** 从 bundle 片段求值 8 语言字典 */
function loadLocales(source: string): Record<string, Record<string, string>> {
  const start = source.indexOf('const en$1=');
  const end = source.indexOf(';const PROVIDER_PLATFORMS=', start);
  if (start < 0 || end < 0) {
    throw new Error('未能定位语言字典片段');
  }
  const factory = new Function(
    `${source.slice(start, end)};return { en: en$1, zh: zh$1, ja: ja$1, es: es$1, fr: fr$1, de: de$1, ru: ru$1, pt: pt$1 };`,
  ) as () => Record<string, Record<string, string>>;
  return factory();
}

/** 从 bundle 片段提取 ACTION_ICONS 键集与图标取值 */
function loadActionIcons(source: string): Map<string, string> {
  const start = source.indexOf('ACTION_ICONS=');
  const end = source.indexOf(';const noop=', start);
  if (start < 0 || end < 0) {
    throw new Error('未能定位动作图标表片段');
  }
  const objectSource = source.slice(start + 'ACTION_ICONS='.length, end);
  const icons = new Map<string, string>();
  for (const match of objectSource.matchAll(/[,{]([A-Za-z_$][\w$]*):([A-Z_]+)/g)) {
    icons.set(match[1], match[2]);
  }
  return icons;
}

/** 覆盖 22 个方法与各类参数分支的调用样例（用于枚举全部 49 个 kind） */
const ACTION_CASES: Array<[string, Record<string, unknown>]> = [
  ['getCapabilities', {}],
  ['listApps', {}],
  ['findApps', { query: 'x' }],
  ['findApps', { query: '' }],
  ['getApp', {}],
  ['launchApp', {}],
  ['activate', {}],
  ['show', {}],
  ['listWindows', {}],
  ['getState', {}],
  ['getState', { windowId: 'w' }],
  ['getState', { showDiff: true }],
  ['getState', { windowId: 'w', showDiff: true }],
  ['listActions', {}],
  ['getActionSchema', {}],
  ['performAction', {}],
  ['invoke', {}],
  ['mouseMove', {}],
  ['click', { mouseButton: 'left' }],
  ['click', { mouseButton: 'right' }],
  ['click', { mouseButton: 'middle' }],
  ['click', { mouseButton: 'left', clickCount: 2 }],
  ['click', { mouseButton: 'right', clickCount: 2 }],
  ['click', { mouseButton: 'middle', clickCount: 2 }],
  ['click', { mouseButton: 'left', holdMs: 10 }],
  ['click', { mouseButton: 'right', holdMs: 10 }],
  ['click', { mouseButton: 'middle', holdMs: 10 }],
  ['click', { mouseButton: 'left', clickCount: 2, holdMs: 10 }],
  ['click', { mouseButton: 'right', clickCount: 2, holdMs: 10 }],
  ['click', { mouseButton: 'middle', clickCount: 2, holdMs: 10 }],
  ['setValue', {}],
  ['selectText', {}],
  ['selectText', { selectionType: 'cursor_before' }],
  ['selectText', { selectionType: 'cursor_after' }],
  ['typeText', {}],
  ['paste', {}],
  ['pressKey', {}],
  ['scroll', {}],
  ['drag', { mouseButton: 'left' }],
  ['drag', { mouseButton: 'right' }],
  ['drag', { mouseButton: 'middle' }],
  ['screenshot', {}],
  ['toggleMouse', { mouseButton: 'left', direction: 'down' }],
  ['toggleMouse', { mouseButton: 'right', direction: 'down' }],
  ['toggleMouse', { mouseButton: 'middle', direction: 'down' }],
  ['toggleMouse', { mouseButton: 'left', direction: 'up' }],
  ['toggleMouse', { mouseButton: 'right', direction: 'up' }],
  ['toggleMouse', { mouseButton: 'middle', direction: 'up' }],
  ['sendKeyEvent', { direction: 'down' }],
  ['sendKeyEvent', { direction: 'up' }],
];

describe('CUA 动作行 kind 文案与图标派生', () => {
  it('22 个方法派生 49 个 kind，且每个 kind 均在 ACTION_ICONS 有图标映射', () => {
    const source = readCuaClientSource();
    const { METHOD_KINDS, actionKind } = loadActionKind(source);
    expect(METHOD_KINDS).toHaveLength(22);
    const kinds = new Set<string>();
    for (const [method, params] of ACTION_CASES) {
      const kind = actionKind(method, params);
      expect(typeof kind).toBe('string');
      kinds.add(kind as string);
    }
    expect(kinds.size).toBe(49);
    const icons = loadActionIcons(source);
    expect(icons.size).toBe(49);
    for (const kind of kinds) {
      const icon = icons.get(kind);
      expect(icon).toBeDefined();
      expect(['CURSOR', 'KEYBOARD', 'SCREENSHOT', 'WINDOW']).toContain(icon);
    }
  });

  it('49 个 kind 在 8 语言字典中均有非空 action.<kind> 文案', () => {
    const source = readCuaClientSource();
    const { actionKind } = loadActionKind(source);
    const locales = loadLocales(source);
    expect(Object.keys(locales).sort()).toEqual(['de', 'en', 'es', 'fr', 'ja', 'pt', 'ru', 'zh']);
    const kinds = new Set<string>();
    for (const [method, params] of ACTION_CASES) {
      const kind = actionKind(method, params);
      if (typeof kind === 'string') {
        kinds.add(kind);
      }
    }
    for (const dictionary of Object.values(locales)) {
      for (const kind of kinds) {
        const text = dictionary[`action.${kind}`];
        expect(typeof text).toBe('string');
        expect(text?.trim().length ?? 0).toBeGreaterThan(0);
      }
    }
  });
});
