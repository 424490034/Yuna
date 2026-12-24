/**
 * 数据集纯逻辑测试：CSV / 输入解析、模板、条目规划、摘要与训练行。
 */
import {
  cleanRun,
  datasetProblems,
  datasetRows,
  fillTemplate,
  parseCsv,
  parseInputs,
  planItems,
  summarize,
  templateFields,
  type DatasetRun,
} from '../dataset';

describe('dataset', () => {
  it('解析 CSV（引号、转义与引号内换行）', () => {
    const rows = parseCsv('name,text\n"A","hello, ""world"""\nB,"line1\nline2"\n');
    expect(rows).toEqual([
      ['name', 'text'],
      ['A', 'hello, "world"'],
      ['B', 'line1\nline2'],
    ]);
  });

  it('解析 JSONL / CSV / 纯文本输入并提取模板字段', () => {
    expect(parseInputs('{"a":"x","n":2}\n"bare"\n', 'jsonl')).toEqual([
      { a: 'x', n: '2' },
      { input: 'bare' },
    ]);
    expect(parseInputs('one\ntwo\n', 'lines')).toEqual([{ input: 'one' }, { input: 'two' }]);
    expect(parseInputs('a,b\n1,2\n', 'csv')).toEqual([{ a: '1', b: '2' }]);
    expect(templateFields('Hi {{name}} and {{ name }} {{x}}')).toEqual(['name', 'x']);
    expect(fillTemplate('Hi {{name}} {{missing}}', { name: 'Wren' })).toBe('Hi Wren ');
  });

  it('校验新运行并规划条目', () => {
    const config = {
      template: 'Hi {{input}}',
      systemPrompt: '',
      models: [{ modelId: 'm1', temperature: 0.8, topP: null, maxTokens: 100 }],
      samples: 2,
      thinkingOff: true,
    };
    expect(datasetProblems({ title: 't', config, inputs: [{ input: 'a' }] })).toEqual([]);
    expect(datasetProblems({ title: '', config: { ...config, template: 'no field' }, inputs: [] })).toHaveLength(2);
    expect(
      datasetProblems({ title: 't', config: { ...config, template: 'no field' }, inputs: [{ input: 'a' }] }),
    ).toHaveLength(1);
    let n = 0;
    const items = planItems([{ input: 'a' }, { input: 'b' }], config, () => `i${(n += 1)}`, () => 0.5);
    expect(items).toHaveLength(4);
    expect(items.map((item) => item.input)).toEqual([0, 0, 1, 1]);
    expect(items.every((item) => item.seed === 1_000_000_000)).toBe(true);
  });

  it('摘要、训练行与规范化', () => {
    const run: DatasetRun = {
      id: 'r1',
      title: 'run',
      createdAt: 1,
      updatedAt: 2,
      config: {
        template: 'Hi {{input}}',
        systemPrompt: '',
        models: [{ modelId: 'm1', temperature: 0.8, topP: null, maxTokens: 100 }],
        samples: 1,
        thinkingOff: true,
      },
      inputs: [{ input: 'a' }],
      items: [
        {
          id: 'i1',
          input: 0,
          modelId: 'm1',
          sample: 0,
          seed: 1,
          state: 'done',
          output: 'out1',
          edited: 'edited1',
          verdict: 'keep',
          error: null,
          stopReason: null,
          tokens: 1,
          tokensPerSecond: 1,
        },
        {
          id: 'i2',
          input: 0,
          modelId: 'm1',
          sample: 0,
          seed: 2,
          state: 'done',
          output: 'out2',
          edited: null,
          verdict: 'reject',
          error: null,
          stopReason: null,
          tokens: 1,
          tokensPerSecond: 1,
        },
      ],
      status: 'done',
      note: null,
    };
    expect(summarize(run)).toMatchObject({ total: 2, done: 2, kept: 1, rejected: 1 });
    const rows = datasetRows(run, { undecided: false });
    expect(rows.train).toHaveLength(1);
    expect(rows.train[0].messages[1]).toEqual({ role: 'assistant', content: 'edited1' });
    expect(rows.pairs).toHaveLength(2);
    expect(cleanRun({ ...run, status: 'running' })?.status).toBe('idle');
    expect(cleanRun({ id: 'bad id' })).toBeNull();
  });
});
