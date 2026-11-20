/**
 * @jest-environment node
 */
/**
 * pluginSourceResolver 单测 — 市场字符串源解析与回退。
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { isMissingDirectoryErrorCode, resolvePluginStringSource } from '../pluginSourceResolver';

/** 探测当前环境是否支持创建目录链接（Windows 用 junction 免提权） */
function canCreateDirectorySymlink(): boolean {
  const probeRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-symlink-probe-'));
  const probeTarget = path.join(probeRoot, 'target');
  const probeLink = path.join(probeRoot, 'link');
  try {
    fs.mkdirSync(probeTarget);
    fs.symlinkSync(probeTarget, probeLink, process.platform === 'win32' ? 'junction' : 'dir');
    return true;
  } catch {
    return false;
  } finally {
    fs.rmSync(probeRoot, { recursive: true, force: true });
  }
}

// info 链接不可用时明确跳过符号链接用例
const symlinkIt = canCreateDirectorySymlink() ? it : it.skip;

describe('pluginSourceResolver 字符串源', () => {
  let marketRoot: string;
  let contentRoot: string;
  let pluginRoot: string;

  beforeEach(() => {
    marketRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-plugin-src-'));
    contentRoot = path.join(marketRoot, 'market');
    pluginRoot = path.join(marketRoot, 'market', 'plugins');
    fs.mkdirSync(path.join(contentRoot, 'local', 'demo'), { recursive: true });
    fs.mkdirSync(path.join(pluginRoot, 'bare'), { recursive: true });
    fs.mkdirSync(path.join(pluginRoot, 'legacy'), { recursive: true });
  });

  afterEach(() => {
    fs.rmSync(marketRoot, { recursive: true, force: true });
  });

  it('./ 开头相对市场内容根', () => {
    const resolved = resolvePluginStringSource('./local/demo', { contentRoot, pluginRoot });
    expect(resolved).toEqual({ kind: 'directory', dir: path.join(contentRoot, 'local', 'demo') });
  });

  it('裸名相对 metadata.pluginRoot', () => {
    const resolved = resolvePluginStringSource('bare', { contentRoot, pluginRoot });
    expect(resolved).toEqual({ kind: 'directory', dir: path.join(pluginRoot, 'bare') });
  });

  it('./ 目录缺失时按旧规则回退到 pluginRoot', () => {
    const resolved = resolvePluginStringSource('./legacy', { contentRoot, pluginRoot });
    expect(resolved).toEqual({ kind: 'directory', dir: path.join(pluginRoot, 'legacy') });
  });

  it('git: 前缀归一为 GitHub 源', () => {
    const resolved = resolvePluginStringSource('git:github.com/foo/bar@v1', { contentRoot, pluginRoot });
    expect(resolved).toEqual({ kind: 'github', repo: 'foo/bar', ref: 'v1' });
  });

  it('git: 前缀归一为非 GitHub Git 源', () => {
    const resolved = resolvePluginStringSource('git:https://example.com/foo/bar.git', { contentRoot, pluginRoot });
    expect(resolved).toEqual({ kind: 'git', url: 'https://example.com/foo/bar.git' });
  });

  it('http(s) 字符串源按远程 Git 源解析', () => {
    expect(resolvePluginStringSource('https://example.com/foo/bar.git', { contentRoot, pluginRoot })).toEqual({
      kind: 'git',
      url: 'https://example.com/foo/bar.git',
    });
    expect(resolvePluginStringSource('https://github.com/foo/bar#v2', { contentRoot, pluginRoot })).toEqual({
      kind: 'github',
      repo: 'foo/bar',
      ref: 'v2',
    });
  });

  it('越出根目录的路径被拒绝', () => {
    expect(() => resolvePluginStringSource('../outside', { contentRoot, pluginRoot })).toThrow(/outside/);
  });

  it('绝对路径必须使用相对写法', () => {
    expect(() => resolvePluginStringSource(contentRoot, { contentRoot, pluginRoot })).toThrow(/relative/);
  });

  it('目录不存在时报错', () => {
    expect(() => resolvePluginStringSource('missing', { contentRoot, pluginRoot })).toThrow(/does not exist/);
  });

  it('路径首段被同名文件遮挡（ENOTDIR）按目录缺失回退', () => {
    fs.mkdirSync(path.join(pluginRoot, 'shadow', 'plugin'), { recursive: true });
    expect(isMissingDirectoryErrorCode('ENOTDIR')).toBe(true);
    expect(isMissingDirectoryErrorCode('ENOENT')).toBe(true);
    expect(isMissingDirectoryErrorCode('EACCES')).toBe(false);
  });

  symlinkIt('pluginRoot 内指向外部的符号链接被拒绝', () => {
    const outside = path.join(marketRoot, 'outside');
    fs.mkdirSync(outside, { recursive: true });
    fs.symlinkSync(outside, path.join(pluginRoot, 'escape-link'), process.platform === 'win32' ? 'junction' : 'dir');

    expect(() => resolvePluginStringSource('escape-link', { contentRoot, pluginRoot })).toThrow(/outside/);
  });
});
