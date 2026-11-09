/**
 * subagentOutputCore.test — 子代理结构化输出解析
 */

import { parseSubagentStructuredOutput } from '../subagentOutputCore';

describe('parseSubagentStructuredOutput', () => {
  it('解析纯 JSON 对象', () => {
    expect(parseSubagentStructuredOutput('{"overall_correctness":"correct"}')).toEqual({
      overall_correctness: 'correct',
    });
  });

  it('剥离 ```json 围栏并容忍前后解释', () => {
    const text = '结论如下：\n```json\n{"confidence":0.9}\n```\n以上。';
    expect(parseSubagentStructuredOutput(text)).toEqual({ confidence: 0.9 });
  });

  it('解析数组', () => {
    expect(parseSubagentStructuredOutput('[{"title":"x"}]')).toEqual([{ title: 'x' }]);
  });

  it('非 JSON 返回 null', () => {
    expect(parseSubagentStructuredOutput('没有结构化输出')).toBeNull();
    expect(parseSubagentStructuredOutput('')).toBeNull();
  });
});
