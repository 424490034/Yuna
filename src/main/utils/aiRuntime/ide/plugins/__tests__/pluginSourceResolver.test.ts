/**
 * @jest-environment node
 */
/**
 * pluginSourceResolver 单测 — 市场字符串源解析与回退。
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { resolvePluginStringSource } from '../pluginSourceResolver';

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

  it('越出根目录的路径被拒绝', () => {
    expect(() => resolvePluginStringSource('../outside', { contentRoot, pluginRoot })).toThrow(/outside/);
  });

  it('绝对路径与远程地址必须使用既定写法', () => {
    expect(() => resolvePluginStringSource(contentRoot, { contentRoot, pluginRoot })).toThrow(/relative/);
    expect(() => resolvePluginStringSource('https://example.com/p.git', { contentRoot, pluginRoot })).toThrow(/git:/);
  });

  it('目录不存在时报错', () => {
    expect(() => resolvePluginStringSource('missing', { contentRoot, pluginRoot })).toThrow(/does not exist/);
  });
});
