/**
 * @jest-environment node
 */
/**
 * pluginClientManifestCore 用例：client 段解析、路径安全、源码地址构造。
 */
import os from 'os';
import path from 'path';
import fs from 'fs';
import {
  buildPluginClientEntryUrl,
  parsePluginClientDeclaration,
  resolveDshClientEntryFromPackage,
} from '../pluginClientManifestCore';

describe('parsePluginClientDeclaration', () => {
  it('解析入口与槽位（去重、去空白）', () => {
    expect(
      parsePluginClientDeclaration({
        entry: ' dist/client.js ',
        slots: ['chat.composer.above', ' chat.composer.above ', '', 'sidebar.right.tab'],
      }),
    ).toEqual({
      entry: 'dist/client.js',
      slots: ['chat.composer.above', 'sidebar.right.tab'],
    });
  });

  it('Windows 分隔符归一为正斜杠', () => {
    expect(parsePluginClientDeclaration({ entry: 'dist\\client.js' })?.entry).toBe('dist/client.js');
  });

  it('拒绝绝对路径与越级路径', () => {
    expect(parsePluginClientDeclaration({ entry: '/etc/passwd.js' })).toBeNull();
    expect(parsePluginClientDeclaration({ entry: 'C:\\temp\\client.js' })).toBeNull();
    expect(parsePluginClientDeclaration({ entry: '../outside.js' })).toBeNull();
    expect(parsePluginClientDeclaration({ entry: 'a/../../b.js' })).toBeNull();
  });

  it('缺失或非法形态返回 null', () => {
    expect(parsePluginClientDeclaration(null)).toBeNull();
    expect(parsePluginClientDeclaration([])).toBeNull();
    expect(parsePluginClientDeclaration({})).toBeNull();
    expect(parsePluginClientDeclaration({ entry: '   ' })).toBeNull();
    expect(parsePluginClientDeclaration({ slots: ['a'] })).toBeNull();
  });

  it('解析 dsh 官方客户端入口：显式 dsh.client.entry 优先，其次 exports["./client"] 默认目标', () => {
    expect(
      resolveDshClientEntryFromPackage({
        dsh: { client: { platform: 'web', entry: 'lib/custom-client.js' } },
        exports: { './client': { default: './lib/client.browser.js' } },
      }),
    ).toBe('lib/custom-client.js');
    // info 官方行包未写 dsh.client.entry：exports 对象 default 指向真实入口
    expect(
      resolveDshClientEntryFromPackage({
        dsh: { client: { platform: 'web', isolation: 'script' } },
        exports: { './client': { default: './lib/client.browser.js' } },
      }),
    ).toBe('lib/client.browser.js');
    expect(
      resolveDshClientEntryFromPackage({
        exports: { './client': './dist/client.mjs' },
      }),
    ).toBe('dist/client.mjs');
    expect(resolveDshClientEntryFromPackage({ dsh: { client: { platform: 'web' } } })).toBeUndefined();
    expect(resolveDshClientEntryFromPackage(null)).toBeUndefined();
    expect(resolveDshClientEntryFromPackage([])).toBeUndefined();
  });

  it('无 slots 声明时返回空数组（不限制）', () => {
    expect(parsePluginClientDeclaration({ entry: 'dist\\client.js' })).toEqual({
      entry: 'dist/client.js',
      slots: [],
    });
  });
});

describe('buildPluginClientEntryUrl', () => {
  it('构造带查询参数的源码地址', () => {
    const url = buildPluginClientEntryUrl({
      baseUrl: 'http://127.0.0.1:14520/',
      installDir: 'D:/plugins/demo',
      entry: 'dist/client.js',
      yunaWinId: 'win-1',
    });
    expect(url).toContain('http://127.0.0.1:14520/ide/plugin/file?');
    expect(url).toContain('path=dist%2Fclient.js');
    expect(url).toContain('yunaWinId=win-1');
  });

  it('非 http(s) 基址或空入口返回 null', () => {
    expect(
      buildPluginClientEntryUrl({ baseUrl: 'file:///app', installDir: '/p', entry: 'a.js' }),
    ).toBeNull();
    expect(
      buildPluginClientEntryUrl({ baseUrl: 'http://127.0.0.1:1', installDir: '/p', entry: '  ' }),
    ).toBeNull();
  });

  // ── 第四轮 P2：U7 四字段 + U6-lite rev ──

  it('dsh.client 四字段归一：inject/external 去重去空白，immediately 布尔', () => {
    expect(
      parsePluginClientDeclaration({
        entry: 'lib/client.js',
        slots: [],
        inject: ['@deepseek-ai/dsh-client-ui-slots', ' @deepseek-ai/dsh-client-ui-slots ', '', 42],
        external: ['@deepseek-ai/dsh-client-locale/client'],
        immediately: true,
      }),
    ).toEqual({
      entry: 'lib/client.js',
      slots: [],
      inject: ['@deepseek-ai/dsh-client-ui-slots'],
      external: ['@deepseek-ai/dsh-client-locale/client'],
      immediately: true,
    });
  });

  it('四字段缺省时不出现在声明里', () => {
    const declaration = parsePluginClientDeclaration({ entry: 'lib/client.js' });
    expect(declaration).toEqual({ entry: 'lib/client.js', slots: [] });
    expect(declaration?.inject).toBeUndefined();
    expect(declaration?.external).toBeUndefined();
    expect(declaration?.immediately).toBeUndefined();
  });

  it('入口文件存在时 URL 带 rev=artifactRevision（12 位 hex），不存在时省略', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-client-url-'));
    const entryPath = path.join(dir, 'client.js');
    fs.writeFileSync(entryPath, '// demo');
    const url = buildPluginClientEntryUrl({
      baseUrl: 'http://127.0.0.1:14520',
      installDir: dir,
      entry: 'client.js',
    });
    // info U6 全套：rev = mtime+ctime+size 三元组 framedHash（官方 artifactRevision 口径）
    expect(url).toMatch(/rev=[0-9a-f]{12}$/);
    // info 不存在的文件 stat 失败省略 rev，回退恒定 URL
    const missing = buildPluginClientEntryUrl({
      baseUrl: 'http://127.0.0.1:14520',
      installDir: dir,
      entry: 'missing.js',
    });
    expect(missing).not.toContain('rev=');
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('isolation 声明解析：合法枚举透传，非法值丢弃', () => {
    expect(parsePluginClientDeclaration({ entry: 'lib/client.js', isolation: 'style' })?.isolation).toBe('style');
    expect(
      parsePluginClientDeclaration({ entry: 'lib/client.js', isolation: 'scriptandstyle' })?.isolation,
    ).toBe('scriptandstyle');
    expect(parsePluginClientDeclaration({ entry: 'lib/client.js', isolation: 'bogus' })?.isolation).toBeUndefined();
    expect(parsePluginClientDeclaration({ entry: 'lib/client.js' })?.isolation).toBeUndefined();
  });
});
