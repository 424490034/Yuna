/**
 * 提示词库纯逻辑测试：字段、填充、斜杠查询、匹配与规范化。
 */
import {
  builtinValues,
  cleanPrompt,
  fillPrompt,
  matchPrompts,
  parsePromptFile,
  promptFields,
  slashQuery,
  type SavedPrompt,
} from '../prompts';

describe('prompts', () => {
  it('提取字段并填充默认值 / 值', () => {
    expect(promptFields('Hi {{name}} {{ name }} {{date}} {{x|fallback}}').map((f) => f.name)).toEqual([
      'name',
      'date',
      'x',
    ]);
    expect(promptFields('{{date}}')[0].builtin).toBe(true);
    expect(fillPrompt('Hi {{name}} {{x|fallback}}', { NAME: 'Wren' })).toBe('Hi Wren fallback');
    expect(builtinValues(new Date(2026, 0, 2), 'clip').clipboard).toBe('clip');
  });

  it('斜杠查询与匹配', () => {
    expect(slashQuery('/sum')).toBe('sum');
    expect(slashQuery('hello')).toBeNull();
    const list: SavedPrompt[] = [
      { id: 'a', title: 'Summarize', text: 'x', createdAt: 1, updatedAt: 1, uses: 1 },
      { id: 'b', title: 'Sum up', text: 'x', createdAt: 1, updatedAt: 1, uses: 5 },
      { id: 'c', title: 'Other', text: 'summarize this', createdAt: 1, updatedAt: 1, uses: 1 },
    ];
    expect(matchPrompts(list, 'sum').map((p) => p.id)).toEqual(['b', 'a', 'c']);
  });

  it('规范化与解析导入文件', () => {
    expect(cleanPrompt({ title: '  A   b ', text: 'x' }, 5)).toMatchObject({ title: 'A b', text: 'x', uses: 0 });
    expect(cleanPrompt({ title: '', text: 'x' }, 5)).toBeNull();
    expect(parsePromptFile({ prompts: [{ title: 't', text: 'x' }, { title: '', text: '' }] }, 1)).toHaveLength(1);
    expect(() => parsePromptFile({}, 1)).toThrow();
  });
});
