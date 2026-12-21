/**
 * 写作状态追踪纯逻辑测试：场景位置、生效事实与提示词行。
 */
import type { WritingBibleEntry, WritingOutline, WritingStateFact } from '../writing';
import {
  activeStateFacts,
  parseUpdateStateReply,
  scenePositions,
  stateLinesForScene,
} from '../writingState';

// 构造大纲：三场景
const outline: WritingOutline = {
  format: 1,
  chapters: [
    {
      id: 'c1',
      title: '一',
      act: '',
      summary: '',
      scenes: [
        { id: 's1', title: '1', beats: '', summary: '', status: 'idea', targetWords: null },
        { id: 's2', title: '2', beats: '', summary: '', status: 'idea', targetWords: null },
      ],
    },
    {
      id: 'c2',
      title: '二',
      act: '',
      summary: '',
      scenes: [{ id: 's3', title: '3', beats: '', summary: '', status: 'idea', targetWords: null }],
    },
  ],
};

// 构造设定条目
function entry(id: string, name: string): WritingBibleEntry {
  return {
    id,
    name,
    kind: 'character',
    aliases: [],
    triggers: [],
    priority: 50,
    always: false,
    body: '',
    problems: [],
  };
}

describe('writingState', () => {
  it('计算场景位置与某场景生效的状态事实', () => {
    expect([...scenePositions(outline).entries()]).toEqual([
      ['s1', 0],
      ['s2', 1],
      ['s3', 2],
    ]);
    const facts: WritingStateFact[] = [
      { id: 'f1', entity: 'wren', kind: 'location', value: 'Lighthouse', about: null, from: 's1', until: null },
      { id: 'f2', entity: 'wren', kind: 'carries', value: 'Map', about: null, from: 's2', until: 's3' },
      { id: 'f3', entity: 'wren', kind: 'knows', value: 'Secret', about: null, from: 's3', until: null },
    ];
    expect(activeStateFacts(facts, outline, 's1').map((f) => f.id)).toEqual(['f1']);
    expect(activeStateFacts(facts, outline, 's2').map((f) => f.id)).toEqual(['f1', 'f2']);
    expect(activeStateFacts(facts, outline, 's3').map((f) => f.id)).toEqual(['f1', 'f3']);
    const lines = stateLinesForScene(facts, outline, 's2', [entry('wren', 'Wren')]);
    expect(lines).toEqual(['- Wren 位置: Lighthouse', '- Wren 携带: Map']);
  });

  it('解析状态更新建议并过滤无效项', () => {
    const raw = JSON.stringify({
      changes: [
        { op: 'add', entity: 'Wren', kind: 'location', value: 'Lighthouse', about: null },
        { op: 'add', entity: '', kind: 'location', value: 'drop', about: null },
        { op: 'end', factId: 'f1', reason: 'left' },
        { op: 'end', factId: '', reason: 'drop' },
        { op: 'weird' },
      ],
    });
    expect(parseUpdateStateReply(raw)).toEqual([
      { op: 'add', entity: 'Wren', kind: 'location', value: 'Lighthouse', about: null },
      { op: 'end', factId: 'f1', reason: 'left' },
    ]);
    expect(parseUpdateStateReply('not json')).toEqual([]);
    expect(parseUpdateStateReply('```json\n{"changes":[]}\n```')).toEqual([]);
  });
});
