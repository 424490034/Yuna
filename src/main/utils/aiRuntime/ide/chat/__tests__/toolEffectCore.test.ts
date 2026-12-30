// info toolEffectCore 单测：effect 等待规则 / effect 归类 / 文件键归一与重叠 / 文件收窄等待
import {
  effectWaitsFor,
  fileOrderWaitsFor,
  normalizeToolPath,
  resolveToolEffect,
  toolFilesOverlap,
  type EarlierToolCallEffect,
  type ToolEffect,
} from '../toolEffectCore';

/** 构造前序调用副作用视图 */
function earlier(
  effect: ToolEffect,
  touchedFiles?: readonly string[],
): EarlierToolCallEffect {
  return { name: 'x', effect, args: {}, touchedFiles };
}

describe('effectWaitsFor 等待矩阵', () => {
  it('read 只等待更早的 write 与 exec', () => {
    expect(effectWaitsFor('read', 'read')).toBe(false);
    expect(effectWaitsFor('read', 'write')).toBe(true);
    expect(effectWaitsFor('read', 'exec')).toBe(true);
  });

  it('write 等待任何更早调用', () => {
    expect(effectWaitsFor('write', 'read')).toBe(true);
    expect(effectWaitsFor('write', 'write')).toBe(true);
    expect(effectWaitsFor('write', 'exec')).toBe(true);
  });

  it('exec 只等待更早的 write（命令之间不互相等待）', () => {
    expect(effectWaitsFor('exec', 'read')).toBe(false);
    expect(effectWaitsFor('exec', 'write')).toBe(true);
    expect(effectWaitsFor('exec', 'exec')).toBe(false);
  });
});

describe('resolveToolEffect 归类', () => {
  it('读工具归 read', () => {
    expect(resolveToolEffect('read_file')).toBe('read');
    expect(resolveToolEffect('read')).toBe('read');
    expect(resolveToolEffect('grep')).toBe('read');
    expect(resolveToolEffect('TaskCreate')).toBe('read');
  });

  it('写工具归 write', () => {
    expect(resolveToolEffect('write_file')).toBe('write');
    expect(resolveToolEffect('edit_file')).toBe('write');
    expect(resolveToolEffect('move_path')).toBe('write');
  });

  it('命令/未知工具默认归 exec（保守屏障）', () => {
    expect(resolveToolEffect('run_command')).toBe('exec');
    expect(resolveToolEffect('bash')).toBe('exec');
    expect(resolveToolEffect('ast_edit')).toBe('exec');
    expect(resolveToolEffect('apply_patch')).toBe('exec');
    expect(resolveToolEffect('str_replace_editor')).toBe('exec');
    expect(resolveToolEffect('some_future_tool')).toBe('exec');
    expect(resolveToolEffect('mcp__demo__tool')).toBe('exec');
  });

  it('显式声明优先于名称归类', () => {
    expect(resolveToolEffect('read_file', 'write')).toBe('write');
    expect(resolveToolEffect('mcp__demo__tool', 'read')).toBe('read');
  });
});

describe('normalizeToolPath 归一', () => {
  it('反斜杠转斜杠并去掉开头 ./', () => {
    expect(normalizeToolPath('src\\a.ts')).toBe('src/a.ts');
    expect(normalizeToolPath('./src/a.ts')).toBe('src/a.ts');
    expect(normalizeToolPath('  ./a.ts  ')).toBe('a.ts');
  });
});

describe('toolFilesOverlap 重叠判定', () => {
  it('相同文件键重叠', () => {
    expect(toolFilesOverlap(['src/a.ts'], ['src/a.ts'])).toBe(true);
  });

  it('目录包含其下文件视为重叠', () => {
    expect(toolFilesOverlap(['src/'], ['src/a.ts'])).toBe(true);
    expect(toolFilesOverlap(['src/a.ts'], ['src/'])).toBe(true);
  });

  it('归档/数据库成员共享容器键', () => {
    expect(toolFilesOverlap(['a.zip:dir/f.txt'], ['a.zip:dir/g.txt'])).toBe(true);
    expect(toolFilesOverlap(['db.sqlite:t1'], ['db.sqlite:t2'])).toBe(true);
  });

  it('不同文件不重叠', () => {
    expect(toolFilesOverlap(['src/a.ts'], ['src/b.ts'])).toBe(false);
    expect(toolFilesOverlap(['src/a.ts'], ['lib/a.ts'])).toBe(false);
  });

  it('Windows 盘符冒号不当作容器分隔', () => {
    expect(toolFilesOverlap(['C:/work/a.ts'], ['C:/work/b.ts'])).toBe(false);
    expect(toolFilesOverlap(['C:/work/a.ts'], ['C:/work/a.ts'])).toBe(true);
  });
});

describe('fileOrderWaitsFor 文件收窄', () => {
  it('命令类前序恒等待', () => {
    expect(fileOrderWaitsFor('read', ['a.ts'], earlier('exec'))).toBe(true);
  });

  it('文件未知时保守等待', () => {
    expect(fileOrderWaitsFor('read', undefined, earlier('write', ['a.ts']))).toBe(true);
    expect(fileOrderWaitsFor('read', ['a.ts'], earlier('write', undefined))).toBe(true);
  });

  it('不同文件不等待，同文件等待', () => {
    expect(fileOrderWaitsFor('write', ['b.ts'], earlier('write', ['a.ts']))).toBe(false);
    expect(fileOrderWaitsFor('write', ['a.ts'], earlier('write', ['a.ts']))).toBe(true);
    expect(fileOrderWaitsFor('read', ['a.ts'], earlier('read', ['b.ts']))).toBe(false);
  });
});
