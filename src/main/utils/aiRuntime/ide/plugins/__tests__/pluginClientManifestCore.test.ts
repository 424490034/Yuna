/**
 * @jest-environment node
 */
/**
 * pluginClientManifestCore 用例：client 段解析、路径安全、源码地址构造。
 */
import {
  buildPluginClientEntryUrl,
  parsePluginClientDeclaration,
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

  it('无 slots 声明时返回空数组（不限制）', () => {
    expect(parsePluginClientDeclaration({ entry: 'dist/client.js' })).toEqual({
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
});
