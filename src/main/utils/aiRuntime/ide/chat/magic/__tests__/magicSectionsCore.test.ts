/**
 * magicSectionsCore 测试 — `# path` 段落切分、重复路径合并、边界拒绝
 */
import { magicEditPaths, parseMagicInput, splitMagicSections } from '../magicSectionsCore';
import { MagicEditError } from '../magicTypes';

describe('splitMagicSections', () => {
  it('按 `# path` 切分并保留首个文件头之前的正文', () => {
    const { runs, outside } = splitMagicSections('前言\n# a.ts\n- 改 A\n# b.ts\n- 改 B\n');
    expect(outside).toBe('前言');
    expect(runs.map((run) => run.path)).toEqual(['a.ts', 'b.ts']);
    expect(runs[0].text).toBe('- 改 A\n');
    expect(runs[1].text).toBe('- 改 B\n\n');
  });

  it('代码围栏内的 `# ` 行不作为文件头', () => {
    const input = '# a.sh\n- 在第 2 行后插入：\n```sh\n# 启动任务\nstart\n```\n';
    const { runs } = splitMagicSections(input);
    expect(runs).toHaveLength(1);
    expect(runs[0].path).toBe('a.sh');
    expect(runs[0].text).toContain('# 启动任务');
  });

  it('容忍 CRLF 载荷', () => {
    const { runs } = splitMagicSections('# a.ts\r\n- 改 A\r\n');
    expect(runs.map((run) => run.path)).toEqual(['a.ts']);
    expect(runs[0].text).toBe('- 改 A\n\n');
  });
});

describe('magicEditPaths', () => {
  it('去重保序', () => {
    expect(magicEditPaths('# a.ts\n- 1\n# b.ts\n- 2\n# a.ts\n- 3')).toEqual(['a.ts', 'b.ts']);
  });
});

describe('parseMagicInput', () => {
  it('合并同路径多段正文', () => {
    expect(parseMagicInput('# a.ts\n- 改 x\n# b.ts\n- 改 y\n# a.ts\n- 改 z')).toEqual([
      { path: 'a.ts', change: '- 改 x\n\n- 改 z' },
      { path: 'b.ts', change: '- 改 y' },
    ]);
  });

  it('拒绝首个文件头之前的正文', () => {
    expect(() => parseMagicInput('- 改 x\n# a.ts\n- 好')).toThrow(MagicEditError);
    expect(() => parseMagicInput('- 改 x\n# a.ts\n- 好')).toThrow('# path');
  });

  it('拒绝无改动的段落', () => {
    expect(() => parseMagicInput('# a.ts\n# b.ts\n- 删除第 3 行')).toThrow('a.ts');
  });

  it('拒绝空载荷', () => {
    expect(() => parseMagicInput('   ')).toThrow(MagicEditError);
  });
});
