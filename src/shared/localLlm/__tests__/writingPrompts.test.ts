/**
 * Writing 提示词测试：改写 / 扩写 / 压缩 / 对话化 / 总结场景与章节。
 */
import type { WritingProjectState } from '../writing';
import {
  writingCheckUserMessage,
  writingInterviewSystem,
  writingUserMessage,
} from '../writingPrompts';

// 构造测试项目
function makeState(): WritingProjectState {
  return {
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
            { id: 's1', title: '到达', beats: '', summary: '', status: 'draft', targetWords: 500 },
            { id: 's2', title: '夜晚', beats: '', summary: '', status: 'draft', targetWords: 500 },
          ],
        },
      ],
    },
    texts: { s1: 'Wren reached the cliff.', s2: 'The lighthouse was dark.' },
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
}

describe('writingUserMessage actions', () => {
  it('改写、扩写、压缩、对话化都带上当前场景正文与指令', () => {
    const state = makeState();
    const rewrite = writingUserMessage(state, 's1', 'rewrite');
    expect(rewrite).toContain('Wren reached the cliff.');
    expect(rewrite).toContain('Rewrite the current scene text');
    expect(writingUserMessage(state, 's1', 'expand')).toContain('Expand the current scene text');
    expect(writingUserMessage(state, 's1', 'condense')).toContain('Condense the current scene text');
    expect(writingUserMessage(state, 's1', 'dialogue')).toContain('dialogue-driven scene');
  });

  it('总结场景与章节分别给出对应任务与正文', () => {
    const state = makeState();
    const scene = writingUserMessage(state, 's1', 'summarizeScene');
    expect(scene).toContain('Summarize what happens in this scene');
    expect(scene).not.toContain('The lighthouse was dark.');
    const chapter = writingUserMessage(state, 's1', 'summarizeChapter');
    expect(chapter).toContain('Summarize this chapter');
    expect(chapter).toContain('Wren reached the cliff.');
    expect(chapter).toContain('The lighthouse was dark.');
  });

  it('风格说明进入写作与检查提示词', () => {
    const state = makeState();
    state.style = '短句，克制。';
    expect(writingUserMessage(state, 's1', 'draft')).toContain('短句，克制。');
    expect(writingCheckUserMessage(state, 's1')).toContain('短句，克制。');
  });

  it('角色访谈系统提示包含角色条目与风格', () => {
    const state = makeState();
    state.style = '短句，克制。';
    state.bible = [
      {
        id: 'wren',
        name: 'Wren',
        kind: 'character',
        aliases: [],
        triggers: [],
        priority: 50,
        always: false,
        body: 'Lighthouse keeper.',
        problems: [],
      },
    ];
    const system = writingInterviewSystem(state, 'wren');
    expect(system).toContain('Wren');
    expect(system).toContain('Lighthouse keeper.');
    expect(system).toContain('短句，克制。');
    expect(writingInterviewSystem(state, 'missing')).toBe('');
  });
});
