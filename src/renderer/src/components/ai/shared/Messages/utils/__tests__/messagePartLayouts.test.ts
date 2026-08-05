// Part 投影系统分类规则单元测试 — 覆盖所有 YuanMessagePart 类型的分区逻辑
import {
  classifyPart,
  projectParts,
  extractReasoningParts,
  extractToolCallParts,
  extractSubagentParts,
  isSubstantiveAnswerPart,
  projectCompletedMessageParts
} from '../messagePartLayouts';
import type { YuanMessagePart } from '../../../types/parts';

// 构造文本 part — Result 区
const makeTextPart = (): YuanMessagePart => ({
  id: 'text-1',
  type: 'text',
  timestamp: 0,
  text: '最终文本'
});

// 构造推理 part — Process 区
const makeReasoningPart = (): YuanMessagePart => ({
  id: 'reasoning-1',
  type: 'reasoning',
  timestamp: 0,
  text: '思考中...'
});

// 构造普通工具调用 part — Process 区（新格式：载荷嵌套在 data 字段）
const makeToolCallPart = (): YuanMessagePart => ({
  id: 'tool-call-1',
  type: 'data-tool-call',
  timestamp: 0,
  data: {
    toolCallId: 'tc-1',
    toolName: 'bash',
    args: { command: 'ls' }
  }
});

// 构造 AskUserQuestion 工具调用 part — Result 区（特殊）
const makeAskUserQuestionPart = (): YuanMessagePart => ({
  id: 'tool-call-ask',
  type: 'data-tool-call',
  timestamp: 0,
  data: {
    toolCallId: 'tc-ask',
    toolName: 'askUserQuestion',
    args: { question: '请选择' }
  }
});

// 构造工具结果 part — Process 区
const makeToolResultPart = (): YuanMessagePart => ({
  id: 'tool-result-1',
  type: 'data-tool-result',
  timestamp: 0,
  data: {
    toolCallId: 'tc-1',
    toolName: 'bash',
    result: 'file.txt'
  }
});

// 构造错误 part — Result 区
const makeErrorPart = (): YuanMessagePart => ({
  id: 'error-1',
  type: 'data-error',
  timestamp: 0,
  data: { message: '出错了' }
});

// 构造文件 part — Result 区
const makeFilePart = (): YuanMessagePart => ({
  id: 'file-1',
  type: 'file',
  timestamp: 0,
  url: 'file:///tmp/a.png',
  mediaType: 'image/png'
});

// 构造引用 part — Result 区
const makeCitationPart = (): YuanMessagePart => ({
  id: 'citation-1',
  type: 'data-citation',
  timestamp: 0,
  data: { title: '来源' }
});

// 构造子智能体 part — Process 区
const makeSubagentPart = (): YuanMessagePart => ({
  id: 'subagent-1',
  type: 'data-subagent',
  timestamp: 0,
  data: {
    agentId: 'builtin:coder',
    agentName: '编码助手',
    task: '写代码',
    status: 'completed',
    parts: []
  }
});

// 构造数据翻译 part — Result 区
const makeTranslationPart = (): YuanMessagePart => ({
  id: 'translation-1',
  type: 'data-translation',
  timestamp: 0,
  data: {
    sourceText: 'hello',
    translatedText: '你好',
    targetLanguage: 'zh'
  }
});

describe('classifyPart', () => {
  it('reasoning 归入 Process 区', () => {
    expect(classifyPart(makeReasoningPart())).toBe('process');
  });

  it('普通 tool-call 归入 Process 区', () => {
    expect(classifyPart(makeToolCallPart())).toBe('process');
  });

  it('tool-result 归入 Process 区', () => {
    expect(classifyPart(makeToolResultPart())).toBe('process');
  });

  it('subagent 归入 Process 区', () => {
    expect(classifyPart(makeSubagentPart())).toBe('process');
  });

  it('text 归入 Result 区', () => {
    expect(classifyPart(makeTextPart())).toBe('result');
  });

  it('data-translation 归入 Result 区', () => {
    expect(classifyPart(makeTranslationPart())).toBe('result');
  });

  it('file 归入 Result 区', () => {
    expect(classifyPart(makeFilePart())).toBe('result');
  });

  it('error 归入 Result 区', () => {
    expect(classifyPart(makeErrorPart())).toBe('result');
  });

  it('citation 归入 Result 区', () => {
    expect(classifyPart(makeCitationPart())).toBe('result');
  });

  it('AskUserQuestion 工具调用归入 Result 区', () => {
    expect(classifyPart(makeAskUserQuestionPart())).toBe('result');
  });
});

describe('projectParts', () => {
  it('空数组返回空结果', () => {
    const result = projectParts([], false);
    expect(result.processEntries).toEqual([]);
    expect(result.resultEntries).toEqual([]);
  });

  it('混合 parts 正确分区', () => {
    const reasoning = makeReasoningPart();
    const toolCall = makeToolCallPart();
    const toolResult = makeToolResultPart();
    const subagent = makeSubagentPart();
    const text = makeTextPart();
    const error = makeErrorPart();
    const file = makeFilePart();
    const citation = makeCitationPart();
    const translation = makeTranslationPart();

    const parts: YuanMessagePart[] = [
      reasoning,
      text,
      toolCall,
      toolResult,
      error,
      subagent,
      file,
      citation,
      translation
    ];

    const result = projectParts(parts, true);

    expect(result.processEntries).toEqual([
      reasoning,
      toolCall,
      toolResult,
      subagent
    ]);
    expect(result.resultEntries).toEqual([
      text,
      error,
      file,
      citation,
      translation
    ]);
  });

  it('AskUserQuestion tool-call 归入 resultEntries', () => {
    const ask = makeAskUserQuestionPart();
    const normalToolCall = makeToolCallPart();

    const result = projectParts([ask, normalToolCall], false);

    expect(result.processEntries).toEqual([normalToolCall]);
    expect(result.resultEntries).toEqual([ask]);
  });

  it('保持 parts 原始顺序', () => {
    const first = makeTextPart();
    const second = makeReasoningPart();
    const third = makeTextPart();
    third.id = 'text-3';

    const result = projectParts([first, second, third], false);

    expect(result.resultEntries).toEqual([first, third]);
    expect(result.processEntries).toEqual([second]);
  });

  it('isActive 参数为 true 和 false 结果一致（当前未使用）', () => {
    const parts: YuanMessagePart[] = [makeReasoningPart(), makeTextPart()];

    const activeResult = projectParts(parts, true);
    const inactiveResult = projectParts(parts, false);

    expect(activeResult).toEqual(inactiveResult);
  });
});

describe('extractReasoningParts', () => {
  it('仅提取 reasoning parts', () => {
    const reasoning = makeReasoningPart();
    const toolCall = makeToolCallPart();
    const subagent = makeSubagentPart();

    const result = extractReasoningParts([toolCall, reasoning, subagent]);

    expect(result).toEqual([reasoning]);
  });

  it('无 reasoning 时返回空数组', () => {
    const result = extractReasoningParts([makeToolCallPart(), makeSubagentPart()]);

    expect(result).toEqual([]);
  });

  it('空数组返回空数组', () => {
    expect(extractReasoningParts([])).toEqual([]);
  });
});

describe('extractToolCallParts', () => {
  it('仅提取 tool-call parts', () => {
    const toolCall = makeToolCallPart();
    const reasoning = makeReasoningPart();

    const result = extractToolCallParts([reasoning, toolCall]);

    expect(result).toEqual([toolCall]);
  });

  it('无 tool-call 时返回空数组', () => {
    const result = extractToolCallParts([makeReasoningPart(), makeSubagentPart()]);

    expect(result).toEqual([]);
  });

  it('空数组返回空数组', () => {
    expect(extractToolCallParts([])).toEqual([]);
  });
});

describe('extractSubagentParts', () => {
  it('仅提取 subagent parts', () => {
    const subagent = makeSubagentPart();
    const toolCall = makeToolCallPart();

    const result = extractSubagentParts([toolCall, subagent]);

    expect(result).toEqual([subagent]);
  });

  it('无 subagent 时返回空数组', () => {
    const result = extractSubagentParts([makeReasoningPart(), makeToolCallPart()]);

    expect(result).toEqual([]);
  });

  it('空数组返回空数组', () => {
    expect(extractSubagentParts([])).toEqual([]);
  });
});

describe('isSubstantiveAnswerPart', () => {
  it('非空 text part 应返回 true', () => {
    expect(isSubstantiveAnswerPart({ type: 'text', text: 'hello' })).toBe(true);
  });

  it('空 text part 应返回 false', () => {
    expect(isSubstantiveAnswerPart({ type: 'text', text: '' })).toBe(false);
  });

  it('tool-call part 应返回 false', () => {
    expect(
      isSubstantiveAnswerPart({
        type: 'data-tool-call',
        data: { toolCallId: 'tc-1', toolName: 'bash', args: {} },
      }),
    ).toBe(false);
  });

  it('reasoning part 应返回 false', () => {
    expect(isSubstantiveAnswerPart({ type: 'reasoning', text: 'thinking' })).toBe(false);
  });
});

describe('projectCompletedMessageParts', () => {
  it('应找到锚点并正确分区', () => {
    const parts: YuanMessagePart[] = [
      { type: 'reasoning', text: 'thinking' },
      { type: 'text', text: 'answer' },
    ];
    const result = projectCompletedMessageParts(parts);
    expect(result.processEntries).toHaveLength(1);
    expect(result.resultEntries).toHaveLength(1);
  });

  it('无锚点时回退到 projectParts', () => {
    const parts: YuanMessagePart[] = [
      { type: 'data-tool-call', data: { toolCallId: 'tc-1', toolName: 'bash', args: {} } },
      { type: 'reasoning', text: 'thinking' },
    ];
    const result = projectCompletedMessageParts(parts);
    expect(result.processEntries.length).toBeGreaterThan(0);
  });

  it('应处理空数组', () => {
    const result = projectCompletedMessageParts([]);
    expect(result.processEntries).toEqual([]);
    expect(result.resultEntries).toEqual([]);
  });
});
