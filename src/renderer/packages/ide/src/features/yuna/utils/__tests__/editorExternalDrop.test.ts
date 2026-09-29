import {
  collectExternalDropEntries,
  resolveExternalDropPaths,
  splitExternalDropEntries,
  type ExternalDropEntry,
} from '../editorExternalDrop';

/** 构造仅用于路径解析的假 File（本模块不读取文件内容） */
function fakeFile(name: string): File {
  return { name } as unknown as File;
}

/** 构造只暴露 items/files/非文件项的假 dataTransfer（模拟操作系统拖放的最小形状） */
function fakeDataTransfer(
  items: Array<{ kind: string; file?: File; isDirectory?: boolean | null }>,
  files: File[] = [],
): DataTransfer {
  return {
    items: items.map((item) => ({
      kind: item.kind,
      getAsFile: () => item.file ?? null,
      webkitGetAsEntry: () =>
        item.isDirectory == null ? null : { isDirectory: item.isDirectory },
    })),
    files,
  } as unknown as DataTransfer;
}

describe('编辑器区仓外拖放条目解析', () => {
  it('按 items 逐项提取并区分文件与目录', () => {
    const entries = collectExternalDropEntries(
      fakeDataTransfer([
        { kind: 'file', file: fakeFile('a.ts'), isDirectory: false },
        { kind: 'file', file: fakeFile('folder'), isDirectory: true },
      ]),
    );
    expect(entries.map((e) => [e.file.name, e.isDirectory])).toEqual([
      ['a.ts', false],
      ['folder', true],
    ]);
  });

  it('跳过非文件项与读取不到 File 的项', () => {
    const entries = collectExternalDropEntries(
      fakeDataTransfer([
        { kind: 'string', file: fakeFile('ignored') },
        { kind: 'file' },
        { kind: 'file', file: fakeFile('b.ts'), isDirectory: false },
      ]),
    );
    expect(entries.map((e) => e.file.name)).toEqual(['b.ts']);
  });

  it('entry 不可探测时按文件处理（不误判为目录去开工作区）', () => {
    const entries = collectExternalDropEntries(
      fakeDataTransfer([{ kind: 'file', file: fakeFile('c.ts'), isDirectory: null }]),
    );
    expect(entries).toEqual([{ file: expect.anything(), isDirectory: false }]);
  });

  it('items 为空时回落 files，且一律视为文件', () => {
    const entries = collectExternalDropEntries(fakeDataTransfer([], [fakeFile('d.ts'), fakeFile('e.ts')]));
    expect(entries.map((e) => [e.file.name, e.isDirectory])).toEqual([
      ['d.ts', false],
      ['e.ts', false],
    ]);
  });

  it('分类：目录与文件分离（目录优先用于打开为工作区）', () => {
    const files = [fakeFile('a.ts'), fakeFile('b.ts')];
    const directories = [fakeFile('proj')];
    const split = splitExternalDropEntries([
      { file: files[0], isDirectory: false },
      { file: directories[0], isDirectory: true },
      { file: files[1], isDirectory: false },
    ]);
    expect(split.files.map((f) => f.name)).toEqual(['a.ts', 'b.ts']);
    expect(split.directories.map((f) => f.name)).toEqual(['proj']);
  });

  it('绝对路径解析：无解析能力/解析失败时丢弃，不产生半截路径', () => {
    const entries: ExternalDropEntry[] = [
      { file: fakeFile('a.ts'), isDirectory: false },
      { file: fakeFile('b.ts'), isDirectory: false },
    ];
    expect(resolveExternalDropPaths(entries, undefined)).toEqual([]);
    expect(resolveExternalDropPaths(entries, (f) => (f.name === 'a.ts' ? '/abs/a.ts' : null))).toEqual([
      '/abs/a.ts',
    ]);
  });
});
