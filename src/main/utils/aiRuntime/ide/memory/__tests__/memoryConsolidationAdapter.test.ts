/**
 * 记忆巩固适配单测（映射、去重、配额）
 */

import type { MemoryNoteInput } from '../memdir';
import { consolidateExtractedNotes } from '../memoryConsolidationAdapter';

/** 构造抽取条目 */
function note(title: string, content: string, type = 'project'): MemoryNoteInput {
  return { title, description: `${title} 描述`, content, type };
}

describe('consolidateExtractedNotes', () => {
  it('高度相似的条目归并为一条', () => {
    const result = consolidateExtractedNotes([
      note('构建命令', '项目使用 pnpm 构建'),
      note('构建命令', '项目使用 pnpm 构建'),
    ]);
    expect(result.notes).toHaveLength(1);
    expect(result.result.merged.length).toBeGreaterThan(0);
  });

  it('不同主题全部保留', () => {
    const result = consolidateExtractedNotes([
      note('构建命令', '项目使用 pnpm 构建'),
      note('测试框架', '单元测试使用 jest'),
    ]);
    expect(result.notes).toHaveLength(2);
    expect(result.result.merged).toHaveLength(0);
  });

  it('超过配额时按可信度裁剪', () => {
    const notes = [
      note('用户偏好', '偏好中文回复', 'user'),
      note('项目事实 A', '事实 A 内容', 'project'),
      note('项目事实 B', '事实 B 内容', 'project'),
    ];
    const result = consolidateExtractedNotes(notes, { quota: 1 });
    expect(result.notes).toHaveLength(1);
    expect(result.notes[0]?.title).toBe('用户偏好');
  });

  it('保留条目保持原有顺序与分类', () => {
    const result = consolidateExtractedNotes([
      note('第一条', '内容一'),
      note('第二条', '内容二'),
    ]);
    expect(result.notes.map((item) => item.title)).toEqual(['第一条', '第二条']);
  });

  it('归并条目正文与分类写回存活条目', () => {
    const first: MemoryNoteInput = {
      title: '构建命令',
      description: '构建命令 描述',
      content: '项目使用 pnpm 构建',
      type: 'project',
      category: 'build',
    };
    const second: MemoryNoteInput = {
      title: '构建命令',
      description: '构建命令 描述',
      content: '构建命令需要先安装依赖',
      type: 'project',
      category: 'tooling',
    };
    const result = consolidateExtractedNotes([first, second], { mergeThreshold: 0.2 });
    expect(result.notes).toHaveLength(1);
    expect(result.notes[0]?.content).toContain('项目使用 pnpm 构建');
    expect(result.notes[0]?.content).toContain('构建命令需要先安装依赖');
    expect(result.notes[0]?.category).toBe('build');
  });
});
