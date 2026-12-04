/**
 * @jest-environment node
 */
/**
 * pluginCatalogVersion 测试 — 市场目录版本解析优先级与预览/安装一致性。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { readPluginDirectoryVersion, resolveCatalogVersionForEntry } from '../pluginCatalogVersion';

let root: string;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-catalog-version-'));
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

/** 写 JSON 文件 */
function writeJson(file: string, data: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(data), 'utf8');
}

describe('readPluginDirectoryVersion 目录版本优先级', () => {
  it('claude 清单 > 根 plugin.json > 自有清单 > package.json', () => {
    writeJson(path.join(root, '.claude-plugin', 'plugin.json'), { version: '2.0.0' });
    writeJson(path.join(root, 'plugin.json'), { version: '1.5.0' });
    writeJson(path.join(root, 'async.plugin.json'), { version: '1.0.0' });
    writeJson(path.join(root, 'package.json'), { version: '0.9.0' });
    expect(readPluginDirectoryVersion(root)).toBe('2.0.0');
  });

  it('目录无版本时返回 null', () => {
    writeJson(path.join(root, 'plugin.json'), { name: 'demo' });
    expect(readPluginDirectoryVersion(root)).toBeNull();
  });
});

describe('resolveCatalogVersionForEntry 预览与安装共用解析', () => {
  it('本地目录源读取插件清单版本，优先于条目版本', () => {
    writeJson(path.join(root, 'async.plugin.json'), { name: 'demo', version: '2.0.0' });
    const resolved = resolveCatalogVersionForEntry({
      manifestPath: path.join(path.dirname(root), 'marketplace.json'),
      entry: { name: 'demo', source: `./${path.basename(root)}`, version: '1.0.0' },
    });
    expect(resolved).toEqual({ version: '2.0.0', localDir: root, declared: true });
  });

  it('本地目录源未声明版本时回落条目版本，再回落 0.0.0（回落值标记未声明）', () => {
    fs.mkdirSync(path.join(root, 'demo'), { recursive: true });
    writeJson(path.join(root, 'demo', 'plugin.json'), { name: 'demo' });
    const manifestPath = path.join(root, 'marketplace.json');
    const withEntry = resolveCatalogVersionForEntry({
      manifestPath,
      entry: { name: 'demo', source: './demo', version: '1.1.0' },
    });
    expect(withEntry).toEqual({ version: '1.1.0', localDir: path.join(root, 'demo'), declared: true });
    const withoutEntry = resolveCatalogVersionForEntry({
      manifestPath,
      entry: { name: 'demo', source: './demo' },
    });
    expect(withoutEntry).toEqual({ version: '0.0.0', localDir: path.join(root, 'demo'), declared: false });
  });

  it('远程源未声明版本时保持 null（不臆测）', () => {
    const resolved = resolveCatalogVersionForEntry({
      manifestPath: path.join(root, 'marketplace.json'),
      entry: { name: 'demo', source: 'git:github.com/foo/bar' },
    });
    expect(resolved).toEqual({ version: null, localDir: null, declared: false });
  });

  it('安装阶段可直接指定已物化目录', () => {
    writeJson(path.join(root, 'plugin.json'), { version: '3.1.0' });
    const resolved = resolveCatalogVersionForEntry({
      manifestPath: path.join(root, 'marketplace.json'),
      entry: { name: 'demo', source: './missing' },
      stagedDir: root,
    });
    expect(resolved).toEqual({ version: '3.1.0', localDir: root, declared: true });
  });
});
