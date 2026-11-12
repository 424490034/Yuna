/**
 * 富表单提问语义测试：fields 归一化、必填校验与超时按默认值提交。
 */
import {
  listPendingInteractionsForThread,
  normalizeInteractionInput,
  resolveUserInput,
  waitUserInput,
} from '../agentInteractionCore';

describe('normalizeInteractionInput 富表单', () => {
  it('fields 映射文本/多行/下拉/布尔/数字与默认值', () => {
    const result = normalizeInteractionInput({
      fields: [
        { name: 'title', label: '标题', type: 'text', required: true },
        { name: 'desc', label: '说明', type: 'textarea', defaultValue: '默认说明' },
        {
          name: 'level',
          label: '级别',
          type: 'select',
          options: [{ label: '低' }, { label: '高' }],
          defaultValue: '高',
        },
        { name: 'agree', label: '同意', type: 'boolean', defaultValue: true },
        { name: 'count', label: '数量', type: 'number', defaultValue: 2 },
      ],
    });
    expect(result.ok).toBe(true);
    expect(result.questions.map((question) => question.kind)).toEqual([
      'input',
      'textarea',
      'select',
      'boolean',
      'number',
    ]);
    expect(result.questions[1]?.defaultValue).toBe('默认说明');
    expect(result.questions[2]?.options).toHaveLength(2);
    expect(result.questions[3]?.defaultValue).toBe(true);
    expect(result.questions[4]?.defaultValue).toBe(2);
  });

  it('fields 为空时回落到旧 questions[]', () => {
    const result = normalizeInteractionInput({
      fields: [],
      questions: [
        {
          question: '选哪个',
          options: [{ label: 'A' }, { label: 'B' }],
        },
      ],
    });
    expect(result.ok).toBe(true);
    expect(result.questions[0]?.kind).toBe('single');
    expect(result.questions[0]?.options).toHaveLength(2);
  });

  it('下拉字段缺少选项时降级为单行文本', () => {
    const result = normalizeInteractionInput({
      fields: [{ name: 'empty', label: '空下拉', type: 'select' }],
    });
    expect(result.ok).toBe(true);
    expect(result.questions[0]?.kind).toBe('input');
  });
});

describe('waitUserInput 超时默认值', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('超时按字段默认值提交', async () => {
    const promise = waitUserInput({
      threadId: 'ui-rich-timeout',
      signal: new AbortController().signal,
      emit: () => {},
      questions: [
        {
          id: 'name',
          header: '',
          question: '名称',
          kind: 'input',
          options: [],
          defaultValue: '默认名',
        },
        {
          id: 'flag',
          header: '',
          question: '开关',
          kind: 'boolean',
          options: [],
          defaultValue: true,
        },
      ],
      decisionTimeoutMs: 1000,
    });
    jest.advanceTimersByTime(1000);
    await expect(promise).resolves.toBe(
      JSON.stringify(
        { answers: { name: '默认名', flag: true } },
        null,
        2,
      ),
    );
  });
});

describe('resolveUserInput 富表单校验', () => {
  it('必填缺失被拒绝，补齐后接受布尔与数字', async () => {
    const promise = waitUserInput({
      threadId: 'ui-rich-validate',
      signal: new AbortController().signal,
      emit: () => {},
      questions: [
        {
          id: 'title',
          header: '',
          question: '标题',
          kind: 'input',
          options: [],
          validation: { required: true },
        },
        {
          id: 'flag',
          header: '',
          question: '开关',
          kind: 'boolean',
          options: [],
        },
      ],
    });
    const requestId = listPendingInteractionsForThread('ui-rich-validate')[0]?.id ?? '';
    expect(resolveUserInput(requestId, { flag: true })).toBe(false);
    expect(resolveUserInput(requestId, { title: '完成', flag: false })).toBe(true);
    await expect(promise).resolves.toBe(
      JSON.stringify({ answers: { title: '完成', flag: false } }, null, 2),
    );
  });
});
