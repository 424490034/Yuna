/**
 * @jest-environment node
 */
// info YuanMessagePart 联合类型测试
// info 验证 DataTranslationPart 等自定义 part 已纳入联合类型，消除类型逃逸
// info 兼容守卫测试覆盖旧格式字符串与新 data-* 格式字符串

import type {
  YuanMessagePart,
  DataTranslationPart,
  CitationPart,
  SubagentPart,
  DataAgentTaskEventPart,
  KnowledgeRefPart,
} from '../parts';
import {
  isSubagentPart,
  isAgentTaskPart,
  isErrorPart,
  isCitationPart,
  isTranslationPart,
  isKnowledgeRefPart,
  getPartTimestamp,
  getPartId,
  toAgentTaskEventPart,
  fromAgentTaskEventPart,
} from '../parts';

// info 构造旧格式 part（用于兼容守卫测试，旧字符串不在新联合类型中）
function legacyPart(type: string): YuanMessagePart {
  return { type } as { type: string } as YuanMessagePart;
}

// info AC-01: DataTranslationPart 可赋值给 YuanMessagePart
describe('YuanMessagePart 联合类型', () => {
  // info 测试用例: DataTranslationPart 可赋值给 YuanMessagePart
  it('DataTranslationPart 应可赋值给 YuanMessagePart', () => {
    // info 构造合法的 DataTranslationPart 对象（载荷嵌套在 data 字段）
    const part: DataTranslationPart = {
      id: 'test-dt-1',
      type: 'data-translation',
      timestamp: Date.now(),
      data: {
        sourceText: 'Hello',
        translatedText: '你好',
        targetLanguage: 'zh',
        sourceLanguage: 'en',
      },
    };

    // info 赋值给联合类型变量（类型检查通过即证明已纳入联合）
    const unionPart: YuanMessagePart = part;

    // info 运行时验证判别属性
    expect(unionPart.type).toBe('data-translation');
  });

  // info 测试用例: data-translation type 可在 switch 中被窄化
  it('data-translation type 可被 switch 窄化', () => {
    const part: YuanMessagePart = {
      id: 'test-dt-2',
      type: 'data-translation',
      timestamp: Date.now(),
      data: {
        sourceText: 'source',
        translatedText: 'translated',
        targetLanguage: 'ja',
      },
    };

    // info switch 窄化验证
    let result = '';
    switch (part.type) {
      case 'data-translation':
        result = part.data.translatedText;
        break;
      default:
        result = 'unknown';
    }

    expect(result).toBe('translated');
  });

  // info 测试用例: CitationPart 新形状（data 嵌套）
  it('CitationPart 应可赋值给 YuanMessagePart', () => {
    const part: CitationPart = {
      id: 'test-cite-1',
      type: 'data-citation',
      timestamp: Date.now(),
      data: { title: '来源', url: 'https://example.com', content: '摘要' },
    };

    const unionPart: YuanMessagePart = part;

    expect(unionPart.type).toBe('data-citation');
  });

  // info 测试用例: KnowledgeRefPart 新形状（data 嵌套）
  it('KnowledgeRefPart 应可赋值给 YuanMessagePart', () => {
    const part: KnowledgeRefPart = {
      id: 'test-kr-1',
      type: 'data-knowledge-ref',
      timestamp: Date.now(),
      data: {
        references: [
          {
            source: '知识库A',
            title: '文档1',
            chunkContent: '片段内容',
            score: 0.9,
            baseId: 'base-1',
            itemId: 'item-1',
          },
        ],
      },
    };

    const unionPart: YuanMessagePart = part;

    expect(unionPart.type).toBe('data-knowledge-ref');
  });
});

// info 兼容守卫测试
describe('兼容守卫', () => {
  it('isSubagentPart 应检测旧格式 subagent part', () => {
    expect(isSubagentPart(legacyPart('subagent'))).toBe(true);
  });

  it('isSubagentPart 应检测新格式 data-subagent part', () => {
    const part: SubagentPart = {
      type: 'data-subagent',
      data: { agentId: '1', agentName: 'test', task: 'analyze', status: 'running', parts: [] },
    };
    expect(isSubagentPart(part)).toBe(true);
  });

  it('isSubagentPart 对 text part 应返回 false', () => {
    expect(isSubagentPart({ type: 'text', text: 'hello' })).toBe(false);
  });

  it('isAgentTaskPart 应检测旧格式 agent-task-event part', () => {
    expect(isAgentTaskPart(legacyPart('agent-task-event'))).toBe(true);
  });

  it('isAgentTaskPart 应检测新格式 data-agent-task-event part', () => {
    const part: DataAgentTaskEventPart = {
      type: 'data-agent-task-event',
      data: { agentId: '1', agentName: 'test', task: 'analyze', status: 'running', parts: [] },
    };
    expect(isAgentTaskPart(part)).toBe(true);
  });

  it('isErrorPart 应同时匹配旧格式 error 与新格式 data-error', () => {
    expect(isErrorPart(legacyPart('error'))).toBe(true);
    expect(isErrorPart({ type: 'data-error', data: { message: 'boom' } })).toBe(true);
  });

  it('isCitationPart 应同时匹配旧格式 citation 与新格式 data-citation', () => {
    expect(isCitationPart(legacyPart('citation'))).toBe(true);
    expect(isCitationPart({ type: 'data-citation', data: { title: 'x' } })).toBe(true);
  });

  it('isTranslationPart 应匹配新格式 data-translation', () => {
    expect(
      isTranslationPart({
        type: 'data-translation',
        data: { sourceText: 'a', translatedText: 'b', targetLanguage: 'zh' },
      }),
    ).toBe(true);
  });

  it('isKnowledgeRefPart 应同时匹配旧格式 knowledge-ref 与新格式 data-knowledge-ref', () => {
    expect(isKnowledgeRefPart(legacyPart('knowledge-ref'))).toBe(true);
    expect(isKnowledgeRefPart({ type: 'data-knowledge-ref', data: { references: [] } })).toBe(true);
  });
});

// info 统一时间戳 / id 读取测试
describe('getPartTimestamp / getPartId', () => {
  it('getPartTimestamp 应读取顶层 timestamp（旧格式）', () => {
    expect(getPartTimestamp({ type: 'text', text: 'hi', timestamp: 123 })).toBe(123);
  });

  it('getPartTimestamp 应读取 data.timestamp（新格式）', () => {
    expect(
      getPartTimestamp({
        type: 'data-translation',
        data: { sourceText: 'a', translatedText: 'b', targetLanguage: 'zh', timestamp: 456 },
      }),
    ).toBe(456);
  });

  it('getPartTimestamp 无时间戳时返回 undefined', () => {
    expect(getPartTimestamp({ type: 'text', text: 'hi' })).toBeUndefined();
  });

  it('getPartId 应读取顶层 id', () => {
    expect(getPartId({ type: 'text', text: 'hi', id: 'part-1' })).toBe('part-1');
  });
});

describe('toAgentTaskEventPart', () => {
  it('应将旧格式转换为新格式', () => {
    const old = {
      id: '1',
      timestamp: 0,
      agentId: '1',
      agentName: 'test',
      task: 'analyze',
      status: 'running' as const,
      parts: [] as Record<string, unknown>[],
    };
    const result = toAgentTaskEventPart(old);
    expect(result.type).toBe('data-agent-task-event');
    expect(result.data.agentId).toBe('1');
    expect(result.data.agentName).toBe('test');
  });
});

describe('fromAgentTaskEventPart', () => {
  it('应将新格式转换为旧格式', () => {
    const newPart: DataAgentTaskEventPart = {
      type: 'data-agent-task-event',
      id: '1',
      timestamp: 0,
      data: { agentId: '1', agentName: 'test', task: 'analyze', status: 'running', parts: [] },
    };
    const result = fromAgentTaskEventPart(newPart);
    expect(result.type).toBe('data-subagent');
    expect(result.data.agentId).toBe('1');
  });
});
