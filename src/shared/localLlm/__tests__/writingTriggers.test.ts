/**
 * 设定条目匹配与写作提示词中的设定集注入测试。
 */
import type { WritingBibleEntry, WritingProjectState, WritingScene } from '../writing';
import { matchEntries } from '../writingTriggers';
import { bibleTextForScene, writingUserMessage } from '../writingPrompts';

// 构造设定条目
function entry(over: Partial<WritingBibleEntry>): WritingBibleEntry {
  return {
    id: 'e1',
    name: 'Wren',
    kind: 'character',
    aliases: [],
    triggers: [],
    priority: 50,
    always: false,
    body: '',
    problems: [],
    ...over,
  };
}

// 构造场景
function scene(over: Partial<WritingScene> = {}): WritingScene {
  return {
    id: 's1',
    title: 'Scene 1',
    beats: '',
    summary: '',
    status: 'idea',
    targetWords: null,
    ...over,
  };
}

describe('writingTriggers / bible prompt', () => {
  it('always、POV、present、sticky 与关键词命中，并从正文带出一层', () => {
    const entries = [
      entry({ id: 'always', name: 'The Sea', always: true }),
      entry({ id: 'pov', name: 'Wren', priority: 70 }),
      entry({ id: 'present', name: 'Mara' }),
      entry({ id: 'sticky', name: 'Old Map' }),
      entry({ id: 'trig', name: 'Lighthouse', triggers: ['beacon'], body: 'Mara guards it.' }),
      entry({ id: 'via', name: 'Mara', priority: 80 }),
    ];
    const found = matchEntries(
      entries,
      'The beacon shines over the sea.',
      scene({ pov: 'pov', present: ['present'], sticky: ['sticky'] }),
    );
    const ids = found.map((item) => item.entry.id);
    expect(ids).toContain('always');
    expect(ids).toContain('pov');
    expect(ids).toContain('present');
    expect(ids).toContain('sticky');
    expect(ids).toContain('trig');
    expect(ids).toContain('via');
    // 固定条目（always / pov / present）排在前面
    expect(found.filter((item) => item.fixed).length).toBe(3);
    expect(found.slice(0, 3).every((item) => item.fixed)).toBe(true);
  });

  it('写作用户消息包含相关设定集内容', () => {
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
            scenes: [scene({ beats: 'Wren visits the Lighthouse.' })],
          },
        ],
      },
      texts: { s1: '' },
      state: [],
      guided: {
        step: 'settings',
        settings: { genre: '', premise: '', tone: '', pov: '', style: '' },
        planningChapterId: null,
        writingSceneId: null,
        updatedAt: 0,
      },
      style: '',
      bible: [
        entry({ id: 'wren', name: 'Wren', body: 'A young lamplighter.' }),
        entry({ id: 'sea', name: 'The Sea', always: true, body: 'Cold and grey.' }),
      ],
    };
    const bibleText = bibleTextForScene(state, 's1');
    expect(bibleText).toContain('Wren');
    expect(bibleText).toContain('The Sea');
    const message = writingUserMessage(state, 's1', 'draft');
    expect(message).toContain('Story bible');
    expect(message).toContain('A young lamplighter.');
  });
});
