/**
 * workspaceFileCore 测试 — .yuna-workspace 文件序列化/解析纯函数。
 *
 * 覆盖：untitled 序列化（绝对路径）、保存时绝对→相对改写（基准=文件所在目录，主项目写 "."）、
 * 解析（相对基准还原绝对路径）、损坏 JSON/空 folders 容错。
 */

import path from 'node:path';

import {
  extractWorkspaceFilePathsFromArgv,
  parseWorkspaceFileContent,
  serializeUntitledFolders,
  serializeWorkspaceFoldersForSave,
} from '../workspaceFileCore';

describe('workspaceFileCore 序列化', () => {
  it('untitled 序列化：folders 绝对路径，主项目在前', () => {
    const json = serializeUntitledFolders(['D:\\work\\main', 'D:\\code\\vscode-main']);
    const parsed = JSON.parse(json) as { folders: Array<{ path: string }> };
    expect(parsed.folders).toEqual([
      { path: 'D:\\work\\main' },
      { path: 'D:\\code\\vscode-main' },
    ]);
  });

  it('保存序列化：主项目写相对 targetDir 路径（文件在主项目内时为 "."），参考项目写相对文件所在目录的路径', () => {
    // info 典型场景：文件保存于主项目父目录（saveUntitled 默认位置），主项目须写 "main" 而非 "."
    const json = serializeWorkspaceFoldersForSave({
      mainRoot: 'D:\\work\\main',
      refPaths: ['D:\\work\\vscode-main', 'D:\\other\\lib'],
      targetDir: 'D:\\work',
    });
    const parsed = JSON.parse(json) as { folders: Array<{ path: string }> };
    expect(parsed.folders).toEqual([
      { path: 'main', name: 'main' },
      { path: 'vscode-main', name: 'vscode-main' },
      { path: '../other/lib', name: 'lib' },
    ]);
  });

  it('保存序列化：文件保存在主项目内部时主项目写 "."（round-trip 一致）', () => {
    const json = serializeWorkspaceFoldersForSave({
      mainRoot: 'D:\\work\\main',
      refPaths: [],
      targetDir: 'D:\\work\\main',
    });
    const parsed = JSON.parse(json) as { folders: Array<{ path: string }> };
    expect(parsed.folders).toEqual([{ path: '.', name: 'main' }]);
  });

  it('保存序列化：同盘符外目录用相对路径；跨盘符回退绝对路径', () => {
    const sameDrive = JSON.parse(
      serializeWorkspaceFoldersForSave({
        mainRoot: 'D:\\work\\main',
        refPaths: ['D:\\lib\\shared'],
        targetDir: 'D:\\work',
      }),
    ) as { folders: Array<{ path: string }> };
    expect(sameDrive.folders[1].path).toBe('../lib/shared');

    const crossDrive = JSON.parse(
      serializeWorkspaceFoldersForSave({
        mainRoot: 'D:\\work\\main',
        refPaths: ['E:\\other\\proj'],
        targetDir: 'D:\\work',
      }),
    ) as { folders: Array<{ path: string }> };
    expect(crossDrive.folders[1].path).toBe('E:\\other\\proj');
  });
});

describe('workspaceFileCore 解析', () => {
  it('相对路径按文件所在目录解析还原绝对路径；主项目取 folders[0]', () => {
    const content = JSON.stringify({
      folders: [{ path: '.', name: 'main' }, { path: '../other/lib' }],
    });
    const r = parseWorkspaceFileContent(content, 'D:\\work\\main.yuna-workspace');
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.mainRoot).toBe('D:\\work');
      expect(r.refPaths).toEqual(['D:\\other\\lib']);
    }
  });

  it('绝对路径条目原样保留', () => {
    const content = JSON.stringify({
      folders: [{ path: 'D:\\work\\main' }, { path: 'E:\\other\\proj' }],
    });
    const r = parseWorkspaceFileContent(content, 'C:\\any\\ws.yuna-workspace');
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.mainRoot).toBe('D:\\work\\main');
      expect(r.refPaths).toEqual(['E:\\other\\proj']);
    }
  });

  it('损坏 JSON / 非数组 folders / 空 folders 均拒绝', () => {
    expect(parseWorkspaceFileContent('{broken', 'D:\\a.yuna-workspace').ok).toBe(false);
    expect(parseWorkspaceFileContent('{"folders":{}}', 'D:\\a.yuna-workspace').ok).toBe(false);
    expect(parseWorkspaceFileContent('{"folders":[]}', 'D:\\a.yuna-workspace').ok).toBe(false);
  });

  it('folders 条目缺 path 拒绝（防脏文件静默丢项目）', () => {
    const content = JSON.stringify({ folders: [{ name: 'no-path' }] });
    expect(parseWorkspaceFileContent(content, 'D:\\a.yuna-workspace').ok).toBe(false);
  });

  it('容错解析：// 注释与尾逗号剥离后可解析', () => {
    const content = [
      '{',
      '  // 主项目说明注释',
      '  "folders": [',
      '    { "path": ".", "name": "main" }, // 行尾注释',
      '    { "path": "../other/lib", },',
      '  ],',
      '}',
    ].join('\n');
    const r = parseWorkspaceFileContent(content, 'D:\\work\\main.yuna-workspace');
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.mainRoot).toBe('D:\\work');
      expect(r.refPaths).toEqual(['D:\\other\\lib']);
    }
  });

  it('容错解析不误伤：字符串值内含 http://x 原样保留，仅尾部注释被剥', () => {
    const content =
      '{ "folders": [ { "path": "D:\\\\proj", "name": "docs at http://x.y/z" } ] } // trailing';
    const r = parseWorkspaceFileContent(content, 'D:\\a.yuna-workspace');
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.mainRoot).toBe('D:\\proj');
      expect(r.mainName).toBe('docs at http://x.y/z');
    }
  });

  it('name 字段解析：主项目 mainName 与参考条目 name 保留，空串/缺省回落', () => {
    const content = JSON.stringify({
      folders: [
        { path: '.', name: '自定义主项目' },
        { path: '../other/lib', name: '参考库' },
        { path: '../other/anon' },
        { path: '../other/blank', name: '   ' },
      ],
    });
    const r = parseWorkspaceFileContent(content, 'D:\\work\\main.yuna-workspace');
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.mainName).toBe('自定义主项目');
      expect(r.refEntries).toEqual([
        { absPath: 'D:\\other\\lib', name: '参考库' },
        { absPath: 'D:\\other\\anon' },
        { absPath: 'D:\\other\\blank' },
      ]);
      // info refPaths 与 refEntries 同序同位（快照落库仍用纯路径形态）
      expect(r.refPaths).toEqual(['D:\\other\\lib', 'D:\\other\\anon', 'D:\\other\\blank']);
    }
  });
});

describe('workspaceFileCore extractWorkspaceFilePathsFromArgv', () => {
  it('提取绝对路径的 .yuna-workspace 参数（大小写不敏感）', () => {
    const r = extractWorkspaceFilePathsFromArgv([
      'D:\\work\\combo.YUNA-WORKSPACE',
      'C:\\other\\a.yuna-workspace',
    ]);
    expect(r).toEqual([
      path.resolve('D:\\work\\combo.YUNA-WORKSPACE'),
      path.resolve('C:\\other\\a.yuna-workspace'),
    ]);
  });

  it('忽略相对路径/其它扩展名/开关参数，剥离引号包裹', () => {
    const r = extractWorkspaceFilePathsFromArgv([
      '--hidden',
      '"C:\\my dir\\ws.yuna-workspace"',
      'combo.yuna-workspace',
      'D:\\work\\notes.txt',
      'C:\\app\\config.json',
    ]);
    expect(r).toEqual([path.resolve('C:\\my dir\\ws.yuna-workspace')]);
  });

  it('空 argv 或全不匹配返回空数组', () => {
    expect(extractWorkspaceFilePathsFromArgv([])).toEqual([]);
    expect(extractWorkspaceFilePathsFromArgv(['--flag', 'D:\\x.txt'])).toEqual([]);
  });
});
