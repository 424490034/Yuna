/**
 * @jest-environment node
 */
/**
 * pluginCatalog 测试 — 清单正式校验 + 市场条目去重/非法源拒绝。
 */
import {
  parseMarketplaceCatalogPlugins,
  validatePluginManifest,
} from '../pluginCatalog';
import { loadMarketplaceManifestFile } from '../pluginInstall';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

describe('validatePluginManifest 正式清单校验', () => {
  it('合法清单通过校验', () => {
    expect(
      validatePluginManifest({
        id: 'demo',
        name: 'Demo',
        version: '1.0.0',
        description: '测试',
        contribution: {
          skillsDir: 'skills',
          commands: [{ name: 'plan', slash: '/plan', body: 'x' }],
          tools: [],
          hooks: [],
          settings: [],
        },
      }),
    ).toEqual({ ok: true, errors: [] });
  });

  it('未知贡献类型拒绝', () => {
    const invalid = validatePluginManifest({
      name: 'Demo',
      contribution: { lspServers: { ts: { command: 'x' } } },
    });
    expect(invalid.ok).toBe(false);
    expect(invalid.errors.some((item) => item.includes('未知贡献类型'))).toBe(true);
  });

  it('非对象与缺失 name 视为非法', () => {
    expect(validatePluginManifest(null).ok).toBe(false);
    expect(validatePluginManifest([]).ok).toBe(false);
    const missing = validatePluginManifest({ version: '1.0.0' });
    expect(missing.ok).toBe(false);
    expect(missing.errors.join('；')).toMatch(/name/);
  });

  it('id/版本/contribution 字段类型非法时报错', () => {
    const invalid = validatePluginManifest({
      id: 'bad id!',
      name: 'Demo',
      version: 1,
      contribution: {
        skillsDir: 1,
        commands: [{ name: '', body: 1 }],
        tools: {},
        hooks: 'x',
        settings: 'x',
      },
    });
    expect(invalid.ok).toBe(false);
    expect(invalid.errors.length).toBeGreaterThan(2);
  });
});

describe('parseMarketplaceCatalogPlugins 去重与源拒绝', () => {
  it('同名插件仅保留首个并记录去重错误', () => {
    const parsed = parseMarketplaceCatalogPlugins([
      { name: 'demo', source: './a' },
      { name: 'demo', source: './b' },
      { name: 'other', source: 'git:github.com/foo/bar' },
    ]);
    expect(parsed.plugins.map((item) => item.name)).toEqual(['demo', 'other']);
    expect(parsed.errors.some((error) => error.includes('duplicate'))).toBe(true);
  });

  it('缺失 name 或源不可解释的条目被拒绝', () => {
    const parsed = parseMarketplaceCatalogPlugins([
      { source: './a' },
      { name: 'empty', source: '' },
      { name: 'unknown', source: { source: 'unknown-kind' } },
      { name: 'npm', source: { source: 'npm', package: 'x' } },
      { name: 'gh', source: { source: 'github' } },
      { name: 'sub', source: { source: 'git-subdir', url: 'x', path: '../escape' } },
    ]);
    expect(parsed.plugins).toEqual([]);
    expect(parsed.errors).toHaveLength(6);
  });

  it('字符串源支持 ./、git: 与 URL，大小写不同视为同名去重', () => {
    const parsed = parseMarketplaceCatalogPlugins([
      { name: 'P1', source: './a' },
      { name: 'p1', source: 'git:github.com/foo/bar' },
      { name: 'p2', source: 'https://example.com/repo.git' },
      { name: 'p3', source: 'https://github.com/foo/bar' },
    ]);
    expect(parsed.plugins.map((item) => item.name)).toEqual(['P1', 'p2', 'p3']);
    expect(parsed.errors).toHaveLength(1);
    expect(parsed.errors[0]).toMatch(/duplicate/);
  });

  it('npm 源 spec 合法被接受，非法 spec 被拒绝', () => {
    const parsed = parseMarketplaceCatalogPlugins([
      { name: 'a', source: { source: 'npm', spec: 'foo@1.0.0' } },
      { name: 'b', source: { source: 'npm', spec: 'https://example.com/pkg-1.0.0.tgz' } },
      { name: 'c', source: { source: 'npm', spec: 'foo;rm -rf /' } },
      { name: 'd', source: { source: 'npm' } },
    ]);
    expect(parsed.plugins.map((item) => item.name)).toEqual(['a', 'b']);
    expect(parsed.errors).toHaveLength(2);
    expect(parsed.errors[0]).toMatch(/非普通包声明/);
    expect(parsed.errors[1]).toMatch(/npm 源缺少 spec/);
  });
});

describe('loadMarketplaceManifestFile 端到端归一', () => {
  it('读取清单时去重并拒绝不可解释源', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-catalog-'));
    try {
      const manifestPath = path.join(root, 'marketplace.json');
      fs.writeFileSync(
        manifestPath,
        JSON.stringify({
          name: 'm',
          plugins: [
            { name: 'demo', source: './a' },
            { name: 'demo', source: './b' },
            { name: 'bad', source: { source: 'npm', package: 'x' } },
            { name: 'ok', source: 'https://example.com/repo.git' },
          ],
        }),
        'utf8',
      );
      const loaded = loadMarketplaceManifestFile(manifestPath);
      expect(loaded?.plugins.map((item) => item.name)).toEqual(['demo', 'ok']);
      expect(loaded?.errors).toHaveLength(2);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});
