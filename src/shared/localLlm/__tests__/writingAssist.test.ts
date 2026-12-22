/**
 * 设定条目辅助测试：提示词构造与回复解析。
 */
import {
  assistOptionsPrompt,
  assistSuggestPrompt,
  parseAssistOptions,
  parseAssistSuggest,
} from '../writingAssist';

const story = { title: '灯塔', genre: 'Fantasy', premise: 'A keeper returns.' };

describe('writingAssist', () => {
  it('备选提示带上背景与当前描述', () => {
    const prompt = assistOptionsPrompt({
      kind: 'character',
      name: 'Wren',
      aliases: ['keeper'],
      body: 'Old lighthouse keeper.',
      story,
    });
    expect(prompt).toContain('Fantasy');
    expect(prompt).toContain('Wren');
    expect(prompt).toContain('keeper');
    expect(prompt).toContain('Old lighthouse keeper.');
    expect(prompt).toContain('"options"');
  });

  it('建议提示带已有名字与模板名', () => {
    const prompt = assistSuggestPrompt({ kind: 'place', existingNames: ['Pier'], story });
    expect(prompt).toContain('place');
    expect(prompt).toContain('Pier');
    expect(prompt).toContain('"cards"');
  });

  it('解析备选与卡片', () => {
    expect(
      parseAssistOptions('```json\n{"options":["a"," ","b","c","d"]}\n```'),
    ).toEqual(['a', 'b', 'c']);
    expect(parseAssistOptions('nope')).toEqual([]);
    expect(
      parseAssistSuggest('{"cards":[{"name":"Harbormaster","line":"knows the tide"},{"name":""},{"name":"Cave","line":"x"}]}'),
    ).toEqual([
      { name: 'Harbormaster', line: 'knows the tide' },
      { name: 'Cave', line: 'x' },
    ]);
  });
});
