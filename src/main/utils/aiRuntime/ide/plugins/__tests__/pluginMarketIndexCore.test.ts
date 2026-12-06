/**
 * @jest-environment node
 */
/**
 * pluginMarketIndexCore 单测 — 官方 dsh 市场 index 解析、校验与 marketplace.json 转换。
 */

import {
  indexToMarketplaceManifestData,
  isMarketIndexValue,
  localizedTextToText,
  MarketIndexError,
  marketInstallTarget,
  marketNameFromIndex,
  marketSourceToPluginEntrySource,
  parseMarketIndex,
  type MarketIndex,
} from '../pluginMarketIndexCore';

/** 合法最小 index（单插件单 npm 版本） */
function minimalIndex(): Record<string, unknown> {
  return {
    format: 1,
    title: { en: 'Demo Market', 'zh-CN': '演示市场' },
    metadata: { categories: ['tools'] },
    plugins: [
      {
        name: '@acme/dsh-pet',
        description: { 'zh-CN': '桌面宠物插件' },
        metadata: { category: 'tools', keywords: ['pet', 'desktop'] },
        versions: [
          { version: '1.2.3', publishTimestamp: 1700000000, source: { type: 'npm' } },
          { version: '1.10.0', publishTimestamp: 1700001000, source: { type: 'npm' } },
        ],
      },
    ],
  };
}

describe('isMarketIndexValue', () => {
  it('format:1 或带 versions 的插件数组视为 index', () => {
    expect(isMarketIndexValue(minimalIndex())).toBe(true);
    expect(isMarketIndexValue({ plugins: [{ versions: [{ version: '1.0.0', source: { type: 'npm' } }] }] })).toBe(true);
  });

  it('普通 marketplace.json 不是 index', () => {
    expect(isMarketIndexValue({ name: 'm', plugins: [{ name: 'demo', source: './a' }] })).toBe(false);
    expect(isMarketIndexValue({ name: 'm', plugins: [] })).toBe(false);
    expect(isMarketIndexValue({ name: 'm', plugins: [{ name: 'x' }] })).toBe(false);
    expect(isMarketIndexValue(null)).toBe(false);
  });
});

describe('parseMarketIndex', () => {
  it('合法 index 归一且 versions 降序（rcompare）', () => {
    const index = parseMarketIndex(minimalIndex());
    expect(index.format).toBe(1);
    expect(index.plugins[0].versions.map((item) => item.version)).toEqual(['1.10.0', '1.2.3']);
    expect(index.plugins[0].metadata?.keywords).toEqual(['pet', 'desktop']);
  });

  it('format 非 1 拒绝', () => {
    expect(() => parseMarketIndex({ ...minimalIndex(), format: 2 })).toThrow(MarketIndexError);
  });

  it('插件名重复拒绝', () => {
    const value = minimalIndex() as Record<string, unknown>;
    const plugins = value.plugins as Array<Record<string, unknown>>;
    plugins.push({ ...plugins[0] });
    expect(() => parseMarketIndex(value)).toThrow(/duplicated/);
  });

  it('非精确 SemVer 拒绝（区间形态）', () => {
    const value = minimalIndex() as Record<string, unknown>;
    (value.plugins as Array<Record<string, unknown>>)[0].versions = [
      { version: '^1.0.0', source: { type: 'npm' } },
    ];
    expect(() => parseMarketIndex(value)).toThrow(/must be an exact SemVer version/);
  });

  it('版本重复拒绝', () => {
    const value = minimalIndex() as Record<string, unknown>;
    (value.plugins as Array<Record<string, unknown>>)[0].versions = [
      { version: '1.0.0', source: { type: 'npm' } },
      { version: '1.0.0', source: { type: 'npm' } },
    ];
    expect(() => parseMarketIndex(value)).toThrow(/duplicated/);
  });

  it('git 源要求 https url 与 40 位 commit', () => {
    const value = minimalIndex() as Record<string, unknown>;
    (value.plugins as Array<Record<string, unknown>>)[0].versions = [
      { version: '1.0.0', source: { type: 'git', url: 'git@github.com:a/b', commit: 'a'.repeat(40) } },
    ];
    expect(() => parseMarketIndex(value)).toThrow(MarketIndexError);
    (value.plugins as Array<Record<string, unknown>>)[0].versions = [
      { version: '1.0.0', source: { type: 'git', url: 'https://github.com/a/b', commit: 'short' } },
    ];
    expect(() => parseMarketIndex(value)).toThrow(MarketIndexError);
    (value.plugins as Array<Record<string, unknown>>)[0].versions = [
      { version: '1.0.0', source: { type: 'git', url: 'https://github.com/a/b', commit: `${'a'.repeat(39)}B` } },
    ];
    const parsed = parseMarketIndex(value);
    expect(parsed.plugins[0].versions[0].source).toEqual({ type: 'git', url: 'https://github.com/a/b', commit: `${'a'.repeat(39)}b` });
  });

  it('未声明的 category 拒绝', () => {
    const value = minimalIndex() as Record<string, unknown>;
    (value.plugins as Array<Record<string, unknown>>)[0].metadata = { category: 'other' };
    expect(() => parseMarketIndex(value)).toThrow(/not declared/);
  });

  it('错误携带 JSON path', () => {
    try {
      parseMarketIndex({ format: 1, plugins: [{ name: 'x', versions: [{ version: 'bad', source: { type: 'npm' } }] }] });
      throw new Error('should not reach');
    } catch (error) {
      expect(error).toBeInstanceOf(MarketIndexError);
      expect((error as MarketIndexError).indexPath).toBe('$.plugins[0].versions[0].version');
    }
  });
});

describe('marketInstallTarget', () => {
  it('npm 源 → name@version', () => {
    expect(marketInstallTarget('pkg', { version: '1.0.0', source: { type: 'npm' } })).toBe('pkg@1.0.0');
  });

  it('git 源 → git+url#commit（补 .git；path 归一）', () => {
    expect(
      marketInstallTarget('pkg', { version: '1.0.0', source: { type: 'git', url: 'https://github.com/a/b', commit: 'c'.repeat(40) } }),
    ).toBe(`git+https://github.com/a/b.git#${'c'.repeat(40)}`);
    expect(
      marketInstallTarget('pkg', {
        version: '1.0.0',
        source: { type: 'git', url: 'https://github.com/a/b.git', commit: 'c'.repeat(40), path: 'packages/pet' },
      }),
    ).toBe(`git+https://github.com/a/b.git#${'c'.repeat(40)}&path:/packages/pet`);
  });
});

describe('marketSourceToPluginEntrySource', () => {
  it('npm 源映射为内核 npm 安装源', () => {
    expect(marketSourceToPluginEntrySource('pkg', { version: '1.0.0', source: { type: 'npm' } })).toEqual({
      source: 'npm',
      spec: 'pkg@1.0.0',
    });
  });

  it('git 源映射为 git 安装源（带 path 时为 git-subdir）', () => {
    const commit = 'd'.repeat(40);
    expect(marketSourceToPluginEntrySource('pkg', { version: '1.0.0', source: { type: 'git', url: 'https://x/a', commit } })).toEqual({
      source: 'git',
      url: 'https://x/a',
      ref: commit,
    });
    expect(
      marketSourceToPluginEntrySource('pkg', { version: '1.0.0', source: { type: 'git', url: 'https://x/a', commit, path: 'pkg' } }),
    ).toEqual({ source: 'git-subdir', url: 'https://x/a', ref: commit, path: 'pkg' });
  });
});

describe('localizedTextToText', () => {
  it('优先 zh-CN，其次 en，缺省首个', () => {
    expect(localizedTextToText(' plain ')).toBe('plain');
    expect(localizedTextToText({ en: 'E', 'zh-CN': '中' })).toBe('中');
    expect(localizedTextToText({ ja: 'J', en: 'E' })).toBe('E');
    expect(localizedTextToText({})).toBeUndefined();
    expect(localizedTextToText(undefined)).toBeUndefined();
  });
});

describe('indexToMarketplaceManifestData', () => {
  it('每插件折叠为最新版本条目（source/version/tags 透传）', () => {
    const index: MarketIndex = parseMarketIndex(minimalIndex());
    const manifest = indexToMarketplaceManifestData(index, 'https://example.com/index.json');
    expect(manifest.name).toBe('演示市场');
    expect(manifest.plugins).toHaveLength(1);
    expect(manifest.plugins[0]).toMatchObject({
      name: '@acme/dsh-pet',
      description: '桌面宠物插件',
      version: '1.10.0',
      category: 'tools',
      tags: ['pet', 'desktop'],
    });
    expect(manifest.plugins[0].source).toEqual({ source: 'npm', spec: '@acme/dsh-pet@1.10.0' });
  });

  it('无标题时由 URL 推导市场名', () => {
    const value = minimalIndex() as Record<string, unknown>;
    delete value.title;
    const index = parseMarketIndex(value);
    expect(marketNameFromIndex(index, 'https://example.com/market/acme-index.json')).toBe('acme-index');
    expect(indexToMarketplaceManifestData(index, 'https://example.com/market/acme-index.json').name).toBe('acme-index');
  });
});
