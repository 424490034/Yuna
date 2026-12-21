/**
 * guided 向导提案解析测试。
 */
import {
  guidedChaptersPrompt,
  parseChapterProposals,
  parseSceneProposals,
} from '../writingGuided';
import type { WritingProjectState } from '../writing';

// 测试项目状态
const state: WritingProjectState = {
  project: { format: 1, id: 'p1', title: '灯塔', createdAt: 1, updatedAt: 1, modelId: null },
  outline: {
    format: 1,
    chapters: [
      {
        id: 'c1',
        title: '第一章',
        act: '',
        summary: 'Wren arrives.',
        scenes: [],
      },
    ],
  },
  texts: {},
  bible: [],
  state: [],
  guided: {
    step: 'settings',
    settings: {
      genre: 'Fantasy',
      premise: 'A lighthouse keeper.',
      tone: 'Dry humour',
      pov: '',
      style: '',
    },
    planningChapterId: null,
    writingSceneId: null,
    updatedAt: 0,
  },
  style: '',
};

describe('writingGuided', () => {
  it('解析章节与场景提案并丢弃无效项', () => {
    expect(
      parseChapterProposals(
        'Here you go:\n```json\n{"chapters":[{"title":"Arrival","summary":"Wren reaches the coast."},{"title":"","summary":"drop"}]}\n```',
      ),
    ).toEqual([{ title: 'Arrival', summary: 'Wren reaches the coast.' }]);
    expect(
      parseSceneProposals(
        '{"scenes":[{"title":"The cliff","beats":"Wren climbs."},{"title":"Night","beats":""}]}',
      ),
    ).toEqual([
      { title: 'The cliff', beats: 'Wren climbs.' },
      { title: 'Night', beats: '' },
    ]);
    expect(parseChapterProposals('not json')).toEqual([]);
  });

  it('章节提示包含故事设定', () => {
    const prompt = guidedChaptersPrompt(state);
    expect(prompt).toContain('Fantasy');
    expect(prompt).toContain('A lighthouse keeper.');
  });
});
