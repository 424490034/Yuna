/**
 * guided 向导提案解析测试。
 */
import {
  canonRulesFromText,
  canonRulesOf,
  canonRulesProblem,
  guidedChaptersPrompt,
  guidedActsPrompt,
  guidedSizeProblem,
  guidedStorySize,
  normalizeGuidedActs,
  normalizeGuidedSettings,
  parseChapterProposals,
  parseActProposals,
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

  it('按长度默认与显式数字解析规模', () => {
    expect(guidedStorySize(state.guided.settings)).toEqual({ chapters: 20, scenesPerChapter: 2, wordsPerScene: 3750 });
    expect(guidedStorySize({ ...state.guided.settings, length: 'short', chapters: null })).toEqual({
      chapters: 3,
      scenesPerChapter: 2,
      wordsPerScene: 1800,
    });
    expect(guidedStorySize({ ...state.guided.settings, chapters: 42, wordsPerScene: 900 }).chapters).toBe(42);
    expect(guidedSizeProblem('chapters', 200)).toContain('whole number');
    expect(guidedSizeProblem('chapters', null)).toBeNull();
  });

  it('canon 规则解析与上限', () => {
    expect(canonRulesFromText('a hero\n \nb hero')).toEqual(['a hero', 'b hero']);
    expect(canonRulesProblem(['ok'])).toBeNull();
    expect(canonRulesProblem(['x'.repeat(600)])).not.toBeNull();
    expect(canonRulesProblem(Array.from({ length: 51 }, () => 'r'))).not.toBeNull();
    expect(canonRulesOf({ canonRules: ['  spaced  '] })).toEqual(['spaced']);
    expect(canonRulesOf({ canonRules: ['x'.repeat(501)] })).toEqual([]);
    const prompt = guidedChaptersPrompt({
      ...state,
      guided: { ...state.guided, settings: { ...state.guided.settings, canonRules: ['The keeper never leaves'] } },
    });
    expect(prompt).toContain('Canon rules');
    expect(prompt).toContain('The keeper never leaves');
    expect(prompt).toContain('about 20 chapters');
  });

  it('设定规范化保留可选字段', () => {
    const normalized = normalizeGuidedSettings({
      genre: 'g',
      length: 'novella',
      planning: 'full',
      chapters: 5,
      scenesPerChapter: null,
      canonRules: ['r1', 'r2'],
      skipQuestions: true,
      questionsPerRound: 3,
      draftMethod: 'whole',
      bookAuthor: 'Ada',
      bookLanguage: 'zh',
      planModelId: 'model-x',
      bogus: 1,
    });
    expect(normalized.length).toBe('novella');
    expect(normalized.planning).toBe('full');
    expect(normalized.chapters).toBe(5);
    expect(normalized.planModelId).toBe('model-x');
    expect(normalized.canonRules).toEqual(['r1', 'r2']);
    expect(normalized.skipQuestions).toBe(true);
    expect(normalized.draftMethod).toBe('whole');
    expect(normalized.bookLanguage).toBe('zh');
    expect((normalized as Record<string, unknown>).bogus).toBeUndefined();
  });

  it('幕规划：提示、解析与规范化', () => {
    const withActs = {
      ...state,
      guided: { ...state.guided, acts: [{ title: '第一幕', intent: '建立世界' }] },
    };
    expect(guidedActsPrompt(state)).toContain('acts');
    const chapters = guidedChaptersPrompt(withActs);
    expect(chapters).toContain('第一幕');
    expect(chapters).toContain('建立世界');
    expect(
      parseActProposals('{"acts":[{"title":"A1","intent":"i1"},{"title":"","intent":"x"},{"title":"A2"}]}'),
    ).toEqual([
      { title: 'A1', intent: 'i1' },
      { title: 'A2', intent: '' },
    ]);
    expect(parseActProposals('nope')).toEqual([]);
    expect(
      normalizeGuidedActs([{ title: ' B ', intent: 'x'.repeat(700) }, null, { title: '' }]),
    ).toEqual([{ title: 'B', intent: 'x'.repeat(600) }]);
    expect(normalizeGuidedActs(undefined)).toEqual([]);
  });
});
