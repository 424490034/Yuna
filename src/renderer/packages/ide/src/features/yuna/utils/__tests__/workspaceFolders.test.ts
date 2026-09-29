import {
  EXTERNAL_ROOT_KEY,
  GIT_ERROR_ROOT_KEY,
  MAIN_ROOT_KEY,
  displayNameFor,
  externalFileIdFor,
  fileIdFor,
  gitErrorDocIdFor,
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

  it('externalFileIdFor 用 ext 前缀承载绝对路径', () => {
    expect(externalFileIdFor('D:\\outside\\a.ts')).toBe('tab:ext:D:/outside/a.ts');
  });

  it('parseFileId 优先识别 ext 前缀（不被参考项目分支吞掉）', () => {
    expect(parseFileId(externalFileIdFor('D:\\outside\\a.ts'), sampleFolders())).toEqual({
      rootKey: EXTERNAL_ROOT_KEY,
      rel: 'D:/outside/a.ts',
    });
    // info 无 folders 上下文（引导页/空窗口）同样可解析
    expect(parseFileId('tab:ext:/tmp/a.ts')).toEqual({
      rootKey: EXTERNAL_ROOT_KEY,
      rel: '/tmp/a.ts',
    });
  });

  it('ext 轨与参考项目轨互不混淆', () => {
    // info 参考项目 id 必须命中已知 folder 键；裸 ext 只在 tab:ext: 轨上成立
    expect(parseFileId('tab:ref:ext:a.ts', sampleFolders())).toBeNull();
  });

  it('displayNameFor 外部文件返回纯文件名（绝对路径由 tooltip 承载）', () => {
    expect(displayNameFor(sampleFolders(), EXTERNAL_ROOT_KEY, 'D:\\outside\\deep\\a.ts')).toBe('a.ts');
  });

  it('gitErrorDocIdFor 用第四轨承载虚拟文档（无 folders 上下文也可解析）', () => {
    expect(gitErrorDocIdFor('1712-ab12cd')).toBe('tab:git-error:1712-ab12cd');
    expect(parseFileId('tab:git-error:1712-ab12cd', sampleFolders())).toEqual({
      rootKey: GIT_ERROR_ROOT_KEY,
      rel: '1712-ab12cd',
    });
    expect(parseFileId('tab:git-error:1712-ab12cd')).toEqual({
      rootKey: GIT_ERROR_ROOT_KEY,
      rel: '1712-ab12cd',
    });
  });

  it('git-error 轨不被参考项目分支吞掉（与 ext 轨同理）', () => {
    expect(parseFileId('tab:ref:git-error:a.ts', sampleFolders())).toBeNull();
    // info git-error 根键不是 folder 键，即便传入 folders 也不应被解析为参考项目
    expect(parseFileId('tab:git-error:git-error:a.ts', sampleFolders())).toEqual({
      rootKey: GIT_ERROR_ROOT_KEY,
      rel: 'git-error:a.ts',
    });
  });

  it('displayNameFor git 错误虚拟文档返回文档 id（无消歧前缀）', () => {
    expect(displayNameFor(sampleFolders(), GIT_ERROR_ROOT_KEY, '1712-ab12cd')).toBe('1712-ab12cd');
  });
});
