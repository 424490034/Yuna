import path from 'node:path';
import {
  MAIN_ROOT_KEY,
  buildFolder,
  isNestedPath,
  normRootKey,
  resolveInFolder,
  type YunaFolder,
} from '../types/ide/workspaceFolders';

/** 构造标准 folder 列表（主项目 + 一个参考项目） */
function sampleFolders(): YunaFolder[] {
  const main = buildFolder('main', 'D:\\work\\main-project');
  const ref = buildFolder('reference', 'D:\\code\\vscode-main');
  return [main, ref];
}

describe('workspaceFolders 纯函数', () => {
  it('normRootKey 统一斜杠与小写', () => {
    expect(normRootKey(' D:\\Work\\Main-Project\\ ')).toBe('d:/work/main-project');
    expect(normRootKey('/Home/User/Proj')).toBe('/home/user/proj');
  });

  it('buildFolder 派生 rootKey 与默认名称', () => {
    const folder = buildFolder('reference', 'D:\\Code\\Vscode-Main');
    expect(folder.kind).toBe('reference');
    expect(folder.rootKey).toBe('d:/code/vscode-main');
    expect(folder.absPath).toBe(path.normalize('D:\\Code\\Vscode-Main'));
    expect(folder.name).toBe('Vscode-Main');
  });

  it('buildFolder 支持显式别名', () => {
    const folder = buildFolder('main', 'D:\\work\\main', '主项目');
    expect(folder.name).toBe('主项目');
    expect(folder.rootKey).toBe(MAIN_ROOT_KEY);
  });

  it('buildFolder 拒绝非绝对路径', () => {
    expect(() => buildFolder('main', 'relative/path')).toThrow();
  });

  it('resolveInFolder rootKey 缺省视为主项目', () => {
    const folders = sampleFolders();
    const resolved = resolveInFolder({ folders, rel: 'src/a.ts' });
    expect(resolved).toBe(path.normalize('D:\\work\\main-project\\src\\a.ts'));
  });

  it('resolveInFolder rootKey=main 显式等价缺省', () => {
    const folders = sampleFolders();
    expect(resolveInFolder({ folders, rootKey: MAIN_ROOT_KEY, rel: '.' })).toBe(
      path.normalize('D:\\work\\main-project')
    );
  });

  it('resolveInFolder 按 rootKey 命中参考项目', () => {
    const folders = sampleFolders();
    const resolved = resolveInFolder({ folders, rootKey: 'd:/code/vscode-main', rel: 'src/vs/code.ts' });
    expect(resolved).toBe(path.normalize('D:\\code\\vscode-main\\src\\vs\\code.ts'));
  });

  it('resolveInFolder 未知 rootKey 返回 null', () => {
    expect(resolveInFolder({ folders: sampleFolders(), rootKey: 'd:/nowhere', rel: 'a.ts' })).toBeNull();
  });

  it('resolveInFolder 参考项目内越界仍拒绝', () => {
    const folders = sampleFolders();
    expect(resolveInFolder({ folders, rootKey: 'd:/code/vscode-main', rel: '../outside.txt' })).toBeNull();
  });

  it('resolveInFolder 主项目缺省时返回 null', () => {
    expect(resolveInFolder({ folders: [], rel: 'a.ts' })).toBeNull();
  });

  it('isNestedPath 自身相等视为嵌套', () => {
    expect(isNestedPath('D:\\work\\main', 'D:/work/main')).toBe(true);
  });

  it('isNestedPath 检测父子双向嵌套', () => {
    expect(isNestedPath('D:\\work', 'D:\\work\\main')).toBe(true);
    expect(isNestedPath('D:\\work\\main', 'D:\\work')).toBe(true);
    expect(isNestedPath('D:\\work\\main2', 'D:\\work\\main')).toBe(false);
    expect(isNestedPath('D:\\other', 'D:\\work\\main')).toBe(false);
  });
});
