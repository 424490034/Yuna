import {
  MAIN_ROOT_KEY,
  displayNameFor,
  fileIdFor,
  parseFileId,
  type YunaFolder,
} from '../workspaceFolders';

/** 构造标准 folder 列表 */
function sampleFolders(): YunaFolder[] {
  return [
    { rootKey: MAIN_ROOT_KEY, absPath: 'D:\\work\\main', name: 'main', kind: 'main' },
    { rootKey: 'd:/code/vscode-main', absPath: 'D:\\code\\vscode-main', name: 'vscode-main', kind: 'reference' },
  ];
}

describe('渲染层 workspaceFolders 工具', () => {
  it('fileIdFor 主项目保持旧格式 tab:<rel>（兼容红线）', () => {
    expect(fileIdFor(MAIN_ROOT_KEY, 'src/a.ts')).toBe('tab:src/a.ts');
    expect(fileIdFor('', 'src/a.ts')).toBe('tab:src/a.ts');
    expect(fileIdFor(MAIN_ROOT_KEY, 'src\\a.ts')).toBe('tab:src/a.ts');
  });

  it('fileIdFor 参考项目使用 ref 前缀 + rootKey', () => {
    expect(fileIdFor('d:/code/vscode-main', 'src/vs/code.ts')).toBe(
      'tab:ref:d:/code/vscode-main:src/vs/code.ts',
    );
  });

  it('parseFileId 往返一致（参考项目按已知 folders 最长前缀匹配）', () => {
    const refId = fileIdFor('d:/code/vscode-main', 'src/vs/code.ts');
    expect(parseFileId(refId, sampleFolders())).toEqual({
      rootKey: 'd:/code/vscode-main',
      rel: 'src/vs/code.ts',
    });
    const mainId = fileIdFor(MAIN_ROOT_KEY, 'src/a.ts');
    expect(parseFileId(mainId)).toEqual({ rootKey: MAIN_ROOT_KEY, rel: 'src/a.ts' });
  });

  it('parseFileId 无 folders 时盘符 rootKey 启发式回退', () => {
    const refId = fileIdFor('d:/code/vscode-main', 'src/vs/code.ts');
    expect(parseFileId(refId)).toEqual({ rootKey: 'd:/code/vscode-main', rel: 'src/vs/code.ts' });
  });

  it('parseFileId 非法格式返回 null', () => {
    expect(parseFileId('not-a-tab-id')).toBeNull();
    expect(parseFileId('tab:ref:')).toBeNull();
    expect(parseFileId('tab:ref:no-rel-sep')).toBeNull();
  });

  it('displayNameFor 主项目返回纯相对路径', () => {
    expect(displayNameFor(sampleFolders(), MAIN_ROOT_KEY, 'src\\a.ts')).toBe('src/a.ts');
  });

  it('displayNameFor 参考项目返回 项目名 • 相对路径 消歧格式', () => {
    expect(displayNameFor(sampleFolders(), 'd:/code/vscode-main', 'src/vs/code.ts')).toBe(
      'vscode-main • src/vs/code.ts',
    );
  });

  it('displayNameFor 未知参考项目降级纯相对路径', () => {
    expect(displayNameFor(sampleFolders(), 'd:/ghost', 'a.ts')).toBe('a.ts');
  });
});
