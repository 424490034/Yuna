/**
 * Writing 全书导出测试：Markdown 与纯文本格式。
 */
import type { WritingProjectState } from '../writing';
import { exportWritingBook } from '../writingExport';

// 测试状态
const state: WritingProjectState = {
  project: { format: 1, id: 'p1', title: '灯塔', createdAt: 1, updatedAt: 1, modelId: null },
  outline: {
    format: 1,
    chapters: [
      {
        id: 'c1',
        title: '第一章',
        act: '',
        summary: '',
        scenes: [
          { id: 's1', title: '到达', beats: '', summary: '', status: 'draft', targetWords: null },
          { id: 's2', title: '空场景', beats: '', summary: '', status: 'idea', targetWords: null },
        ],
      },
    ],
  },
  texts: { s1: '夜色里，灯塔亮了。', s2: '' },
  bible: [],
  state: [],
  guided: {
    step: 'settings',
    settings: { genre: '', premise: '', tone: '', pov: '', style: '' },
    planningChapterId: null,
    writingSceneId: null,
    updatedAt: 0,
  },
  style: '',
};

describe('exportWritingBook', () => {
  it('Markdown 带标题层级并跳过空场景', () => {
    const md = exportWritingBook(state, 'markdown');
    expect(md).toContain('# 灯塔');
    expect(md).toContain('## 第一章');
    expect(md).toContain('### 到达');
    expect(md).toContain('夜色里，灯塔亮了。');
    expect(md).not.toContain('空场景');
  });

  it('纯文本不带标题层级', () => {
    const text = exportWritingBook(state, 'text');
    expect(text).not.toContain('#');
    expect(text).toContain('灯塔');
    expect(text).toContain('第一章');
    expect(text).toContain('夜色里，灯塔亮了。');
  });
});
