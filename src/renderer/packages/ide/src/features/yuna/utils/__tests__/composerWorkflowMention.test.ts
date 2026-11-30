/**
 * composerWorkflowMention 单元测试：`#` 词首触发、菜单过滤、chip 插入与解析、正文剥离。
 */
import {
  applyWorkflowMention,
  buildWorkflowMenuItems,
  getHashMentionRange,
  isWorkflowMentionInsertText,
  parseWorkflowMentionId,
  parseWorkflowMentions,
  stripWorkflowMentions,
  type WorkflowMenuSource,
} from '../composerWorkflowMention';

/** 菜单数据源 */
const SOURCES: WorkflowMenuSource[] = [
  { id: 'idea', name: 'Idea 工作流', description: '双星开发流程', trigger: 'idea', phases: ['open', 'design', 'build'] },
  { id: 'codegraph', name: 'Codegraph', description: null, trigger: 'codegraph', phases: ['init', 'query'] },
];

describe('getHashMentionRange', () => {
  it('行首与空白后触发', () => {
    expect(getHashMentionRange('#', 1)).toEqual({ start: 0, query: '' });
    expect(getHashMentionRange('#ide', 4)).toEqual({ start: 0, query: 'ide' });
    expect(getHashMentionRange('你好 #id', 6)).toEqual({ start: 3, query: 'id' });
  });

  it('全角 ＃ 同样触发', () => {
    expect(getHashMentionRange('＃idea', 5)).toEqual({ start: 0, query: 'idea' });
  });

  it('非词首不触发（避免 C# / issue#12 误判）', () => {
    expect(getHashMentionRange('C#', 2)).toBeNull();
    expect(getHashMentionRange('issue#12', 8)).toBeNull();
  });

  it('片段内出现空白时不再触发；第二个 # 需自身处于词首', () => {
    expect(getHashMentionRange('#a b', 4)).toBeNull();
    // info `#a#b`：第二个 # 前是字母，非词首 → 不触发
    expect(getHashMentionRange('#a#b', 4)).toBeNull();
    // info `#a #b`：第二个 # 前是空白 → 以第二个 # 为准
    expect(getHashMentionRange('#a #b', 5)).toEqual({ start: 3, query: 'b' });
  });

  it('光标为 0 时返回 null', () => {
    expect(getHashMentionRange('', 0)).toBeNull();
  });

  it('与 @ 提及互不干扰', () => {
    expect(getHashMentionRange('@files', 6)).toBeNull();
  });
});

describe('buildWorkflowMenuItems', () => {
  it('无查询返回全部，副标题为阶段串联', () => {
    const items = buildWorkflowMenuItems(SOURCES, '');
    expect(items.map((item) => item.id)).toEqual(['idea', 'codegraph']);
    expect(items[0].subtitle).toBe('open → design → build');
  });

  it('按名称/触发词/描述过滤（大小写不敏感）', () => {
    expect(buildWorkflowMenuItems(SOURCES, 'IDEA').map((item) => item.id)).toEqual(['idea']);
    expect(buildWorkflowMenuItems(SOURCES, '双星').map((item) => item.id)).toEqual(['idea']);
    expect(buildWorkflowMenuItems(SOURCES, 'codegraph').map((item) => item.id)).toEqual(['codegraph']);
  });

  it('无匹配返回空数组', () => {
    expect(buildWorkflowMenuItems(SOURCES, 'zzz')).toEqual([]);
  });

  it('插入文本为 chip 标记', () => {
    expect(buildWorkflowMenuItems(SOURCES, '')[0].insertText).toBe('@workflow:idea');
  });
});

describe('chip 标记解析', () => {
  it('识别与解出 id', () => {
    expect(isWorkflowMentionInsertText('@workflow:idea')).toBe(true);
    expect(isWorkflowMentionInsertText('@model:gpt')).toBe(false);
    expect(parseWorkflowMentionId('@workflow:idea')).toBe('idea');
    expect(parseWorkflowMentionId('@workflow:')).toBeNull();
    expect(parseWorkflowMentionId('@files')).toBeNull();
  });
});

describe('applyWorkflowMention', () => {
  it('替换 # 片段为 chip 并保留后文', () => {
    const value = '#ide 帮我实现功能';
    const range = getHashMentionRange(value, 4);
    expect(range).not.toBeNull();
    const result = applyWorkflowMention({ value, caret: 4, range: range!, workflowId: 'idea' });
    expect(result.value).toBe('@workflow:idea  帮我实现功能');
    expect(result.caret).toBe('@workflow:idea '.length);
  });

  it('行首替换不丢正文', () => {
    const result = applyWorkflowMention({
      value: '#a',
      caret: 2,
      range: { start: 0, query: 'a' },
      workflowId: 'idea',
    });
    expect(result.value).toBe('@workflow:idea ');
  });
});

describe('parseWorkflowMentions / stripWorkflowMentions', () => {
  it('解析全部 chip 并去重', () => {
    expect(parseWorkflowMentions('@workflow:idea 正文 @workflow:idea @workflow:other')).toEqual([
      'idea',
      'other',
    ]);
  });

  it('无 chip 时返回空数组', () => {
    expect(parseWorkflowMentions('普通消息')).toEqual([]);
  });

  it('剥离 chip 后保留正文并折叠多余空白', () => {
    expect(stripWorkflowMentions('@workflow:idea  帮我看看')).toBe('帮我看看');
    expect(stripWorkflowMentions('前文 @workflow:idea 后文')).toBe('前文 后文');
    expect(stripWorkflowMentions('@workflow:idea')).toBe('');
  });
});
