import path from 'node:path';
import {
  EXTERNAL_ROOT_KEY,
  GIT_ERROR_ROOT_KEY,
  MAIN_ROOT_KEY,
  displayNameFor,
  externalFileIdFor,
  fileIdFor,
  gitErrorDocIdFor,
  isAbsoluteFilePathLike,
  parseFileId,
  resolveFileTarget,
  workspaceMainFolderMatches,
  type YunaFolder,
} from '../../../../../../agent-chat/src/utils/workspaceFolders';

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

/**
 * 打开目标归属解析：工具/面板给出的绝对路径必须先换算成 { rootKey, rel }，
 * 否则会被当成工作区相对路径越界拒绝（编辑器落到空白内容）。
 */
describe('渲染层 resolveFileTarget 归属解析', () => {
  const mainRootAbs = 'D:\\work\\main';

  it('相对路径直通主项目（既有语义零改动）', () => {
    expect(resolveFileTarget('src/a.ts', { folders: sampleFolders(), mainRootAbs })).toEqual({
      rootKey: MAIN_ROOT_KEY,
      rel: 'src/a.ts',
    });
  });

  it('相对路径按 fallbackRootKey 归属（调用方已解析出参考根时）', () => {
    expect(
      resolveFileTarget('src/vs/code.ts', {
        folders: sampleFolders(),
        mainRootAbs,
        fallbackRootKey: 'd:/code/vscode-main',
      }),
    ).toEqual({ rootKey: 'd:/code/vscode-main', rel: 'src/vs/code.ts' });
  });

  it('主根内绝对路径换算为主项目相对路径（大小写/分隔符不敏感）', () => {
    expect(resolveFileTarget('D:/work/main/src/a.ts', { folders: sampleFolders(), mainRootAbs })).toEqual({
      rootKey: MAIN_ROOT_KEY,
      rel: 'src/a.ts',
    });
    expect(resolveFileTarget('d:\\WORK\\main\\src\\a.ts', { folders: sampleFolders(), mainRootAbs })).toEqual({
      rootKey: MAIN_ROOT_KEY,
      rel: 'src/a.ts',
    });
  });

  it('参考根内绝对路径换算为参考项目归属', () => {
    expect(
      resolveFileTarget('D:/code/vscode-main/src/vs/code.ts', { folders: sampleFolders(), mainRootAbs }),
    ).toEqual({ rootKey: 'd:/code/vscode-main', rel: 'src/vs/code.ts' });
  });

  it('多个参考根命中时取最长前缀', () => {
    const nested: YunaFolder[] = [
      ...sampleFolders(),
      {
        rootKey: 'd:/code/vscode-main/src',
        absPath: 'D:\\code\\vscode-main\\src',
        name: 'src',
        kind: 'reference',
      },
    ];
    expect(
      resolveFileTarget('D:/code/vscode-main/src/vs/code.ts', { folders: nested, mainRootAbs }),
    ).toEqual({ rootKey: 'd:/code/vscode-main/src', rel: 'vs/code.ts' });
  });

  it('不在任何已知根内回落 ext 轨（承载绝对路径，避免越界空白）', () => {
    expect(resolveFileTarget('D:/other/repo/a.ts', { folders: sampleFolders(), mainRootAbs })).toEqual({
      rootKey: EXTERNAL_ROOT_KEY,
      rel: 'D:/other/repo/a.ts',
    });
  });

  it('根目录本身不当作文件（回落 ext，交由调用方决定）', () => {
    expect(resolveFileTarget('D:/work/main', { folders: sampleFolders(), mainRootAbs }).rootKey).toBe(
      EXTERNAL_ROOT_KEY,
    );
  });

  it('主根未就绪（folders 为空）时绝对路径回落 ext 而非越界', () => {
    expect(resolveFileTarget('D:/work/main/src/a.ts', { folders: [] })).toEqual({
      rootKey: EXTERNAL_ROOT_KEY,
      rel: 'D:/work/main/src/a.ts',
    });
  });

  it('不可达参考根（exists=false）不参与归属匹配', () => {
    const offline: YunaFolder[] = [
      { rootKey: MAIN_ROOT_KEY, absPath: 'D:\\work\\main', name: 'main', kind: 'main' },
      {
        rootKey: 'd:/code/vscode-main',
        absPath: 'D:\\code\\vscode-main',
        name: 'vscode-main',
        kind: 'reference',
        exists: false,
      },
    ];
    expect(
      resolveFileTarget('D:/code/vscode-main/src/vs/code.ts', { folders: offline, mainRootAbs }),
    ).toEqual({ rootKey: EXTERNAL_ROOT_KEY, rel: 'D:/code/vscode-main/src/vs/code.ts' });
  });

  it('解析结果按归属根可拼回原文件（与主进程沙箱 resolveInRoot 同构，保证能读到内容）', () => {
    const folders = sampleFolders();
    const absInput = 'D:/code/vscode-main/src/vs/code.ts';
    const target = resolveFileTarget(absInput, { folders, mainRootAbs });
    const folder = folders.find((f) => f.rootKey === target.rootKey);
    expect(folder).toBeTruthy();
    const rebuilt = path.resolve(folder!.absPath, target.rel).replace(/\\/g, '/').toLowerCase();
    expect(rebuilt).toBe(absInput.toLowerCase());
  });

  it('isAbsoluteFilePathLike 覆盖盘符 / UNC / POSIX 根', () => {
    expect(isAbsoluteFilePathLike('D:\\a.ts')).toBe(true);
    expect(isAbsoluteFilePathLike('//server/share/a.ts')).toBe(true);
    expect(isAbsoluteFilePathLike('/home/a.ts')).toBe(true);
    expect(isAbsoluteFilePathLike('src/a.ts')).toBe(false);
    expect(isAbsoluteFilePathLike('./src/a.ts')).toBe(false);
  });

  it('workspaceMainFolderMatches 仅在主 folder 已切到目标工作区时为 true', () => {
    const folders = sampleFolders();
    expect(workspaceMainFolderMatches(folders, 'd:/WORK/main/')).toBe(true);
    expect(workspaceMainFolderMatches(folders, 'D:\\work\\main')).toBe(true);
    expect(workspaceMainFolderMatches(folders, 'd:/work/other')).toBe(false);
    expect(workspaceMainFolderMatches(folders, null)).toBe(false);
    expect(workspaceMainFolderMatches([], 'd:/work/main')).toBe(false);
  });
});
