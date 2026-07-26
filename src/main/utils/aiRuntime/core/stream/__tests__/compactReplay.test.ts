/**
 * @jest-environment node
 */
// info buildCompactReplay 单元测试
// info 验证 text-delta/think/tool-input-delta 合并、tool-input-start 保留、partId 匹配

import { buildCompactReplay } from '../compactReplay';
import type { StreamChunkPayload } from '../types';

// info 构造 text-delta payload
function textDelta(topicId: string, executionId: string, content: string): StreamChunkPayload {
  return { topicId, executionId, chunk: { type: 'text-delta', content } };
}

// info 构造 think payload
function think(topicId: string, executionId: string, content: string): StreamChunkPayload {
  return { topicId, executionId, chunk: { type: 'think', content } };
}

// info 构造 tool-input-start payload（带 partId）
function toolInputStart(
  topicId: string,
  executionId: string,
  toolCallId: string,
  partId?: string,
): StreamChunkPayload {
  const chunk =
    partId !== undefined
      ? { type: 'tool-input-start' as const, toolCallId, partId }
      : { type: 'tool-input-start' as const, toolCallId };
  return { topicId, executionId, chunk };
}

// info 构造 tool-input-delta payload（带 partId）
function toolInputDelta(
  topicId: string,
  executionId: string,
  toolCallId: string,
  inputTextDelta: string,
  partId?: string,
): StreamChunkPayload {
  const chunk =
    partId !== undefined
      ? { type: 'tool-input-delta' as const, toolCallId, inputTextDelta, partId }
      : { type: 'tool-input-delta' as const, toolCallId, inputTextDelta };
  return { topicId, executionId, chunk };
}

// info 构造 tool-call payload（用于验证非合并类型）
function toolCall(topicId: string, executionId: string, toolName: string): StreamChunkPayload {
  return {
    topicId,
    executionId,
    chunk: { type: 'tool-call', toolName, args: {} },
  };
}

describe('buildCompactReplay', () => {
  describe('空输入与单元素', () => {
    it('空数组返回空数组', () => {
      expect(buildCompactReplay([])).toEqual([]);
    });

    it('单元素数组原样返回', () => {
      const input = [textDelta('t1', 'e1', 'hello')];
      expect(buildCompactReplay(input)).toEqual(input);
    });
  });

  describe('text-delta 合并', () => {
    it('连续 text-delta 合并 content', () => {
      const result = buildCompactReplay([
        textDelta('t1', 'e1', 'hello'),
        textDelta('t1', 'e1', ' '),
        textDelta('t1', 'e1', 'world'),
      ]);
      expect(result).toHaveLength(1);
      expect(result[0].chunk).toEqual({ type: 'text-delta', content: 'hello world' });
    });

    it('不同 executionId 的 text-delta 不合并', () => {
      const result = buildCompactReplay([
        textDelta('t1', 'e1', 'a'),
        textDelta('t1', 'e2', 'b'),
      ]);
      expect(result).toHaveLength(2);
    });

    it('text-delta 后跟其他类型再跟 text-delta 不合并', () => {
      const result = buildCompactReplay([
        textDelta('t1', 'e1', 'a'),
        toolCall('t1', 'e1', 'search'),
        textDelta('t1', 'e1', 'b'),
      ]);
      expect(result).toHaveLength(3);
    });
  });

  describe('think 合并', () => {
    it('连续 think 合并 content', () => {
      const result = buildCompactReplay([
        think('t1', 'e1', '思考'),
        think('t1', 'e1', '继续'),
      ]);
      expect(result).toHaveLength(1);
      expect(result[0].chunk).toEqual({ type: 'think', content: '思考继续' });
    });

    it('think 后跟 text-delta 不合并（类型不同）', () => {
      const result = buildCompactReplay([
        think('t1', 'e1', '思考'),
        textDelta('t1', 'e1', '回复'),
      ]);
      expect(result).toHaveLength(2);
    });
  });

  describe('tool-input-delta 合并', () => {
    it('连续 tool-input-delta 合并 inputTextDelta', () => {
      const result = buildCompactReplay([
        toolInputDelta('t1', 'e1', 'tc-1', '{"key":"'),
        toolInputDelta('t1', 'e1', 'tc-1', 'value"}'),
      ]);
      expect(result).toHaveLength(1);
      expect(result[0].chunk).toEqual({
        type: 'tool-input-delta',
        toolCallId: 'tc-1',
        inputTextDelta: '{"key":"value"}',
      });
    });

    it('不同 toolCallId 的 tool-input-delta 不合并', () => {
      const result = buildCompactReplay([
        toolInputDelta('t1', 'e1', 'tc-1', 'a'),
        toolInputDelta('t1', 'e1', 'tc-2', 'b'),
      ]);
      expect(result).toHaveLength(2);
    });

    it('不同 partId 的 tool-input-delta 不合并', () => {
      const result = buildCompactReplay([
        toolInputDelta('t1', 'e1', 'tc-1', 'a', 'part-1'),
        toolInputDelta('t1', 'e1', 'tc-1', 'b', 'part-2'),
      ]);
      expect(result).toHaveLength(2);
    });

    it('相同 partId 的 tool-input-delta 合并', () => {
      const result = buildCompactReplay([
        toolInputDelta('t1', 'e1', 'tc-1', 'a', 'part-1'),
        toolInputDelta('t1', 'e1', 'tc-1', 'b', 'part-1'),
      ]);
      expect(result).toHaveLength(1);
      expect((result[0].chunk as { inputTextDelta: string }).inputTextDelta).toBe('ab');
    });

    it('partId 缺失时按 toolCallId 合并（向后兼容）', () => {
      const result = buildCompactReplay([
        toolInputDelta('t1', 'e1', 'tc-1', 'a'),
        toolInputDelta('t1', 'e1', 'tc-1', 'b'),
      ]);
      expect(result).toHaveLength(1);
    });

    it('合并后保留 partId', () => {
      const result = buildCompactReplay([
        toolInputDelta('t1', 'e1', 'tc-1', 'a', 'part-1'),
        toolInputDelta('t1', 'e1', 'tc-1', 'b', 'part-1'),
      ]);
      expect((result[0].chunk as { partId?: string }).partId).toBe('part-1');
    });

    it('不同 executionId 的 tool-input-delta 不合并', () => {
      const result = buildCompactReplay([
        toolInputDelta('t1', 'e1', 'tc-1', 'a'),
        toolInputDelta('t1', 'e2', 'tc-1', 'b'),
      ]);
      expect(result).toHaveLength(2);
    });
  });

  describe('tool-input-start 保留', () => {
    it('tool-input-start 原样保留不合并', () => {
      const result = buildCompactReplay([
        toolInputStart('t1', 'e1', 'tc-1', 'part-1'),
        toolInputStart('t1', 'e1', 'tc-2', 'part-2'),
      ]);
      expect(result).toHaveLength(2);
    });

    it('tool-input-start 后跟 tool-input-delta 不合并（类型不同）', () => {
      const result = buildCompactReplay([
        toolInputStart('t1', 'e1', 'tc-1', 'part-1'),
        toolInputDelta('t1', 'e1', 'tc-1', 'data', 'part-1'),
      ]);
      expect(result).toHaveLength(2);
      expect(result[0].chunk.type).toBe('tool-input-start');
      expect(result[1].chunk.type).toBe('tool-input-delta');
    });

    it('tool-input-start 保留 partId 字段', () => {
      const result = buildCompactReplay([
        toolInputStart('t1', 'e1', 'tc-1', 'part-1'),
      ]);
      expect((result[0].chunk as { partId?: string }).partId).toBe('part-1');
    });

    it('tool-input-start 无 partId 时正确保留', () => {
      const result = buildCompactReplay([
        toolInputStart('t1', 'e1', 'tc-1'),
      ]);
      expect(result[0].chunk).toEqual({
        type: 'tool-input-start',
        toolCallId: 'tc-1',
      });
    });
  });

  describe('混合序列', () => {
    it('text-delta + tool-input-start + tool-input-delta 正确处理', () => {
      const result = buildCompactReplay([
        textDelta('t1', 'e1', '调用工具'),
        toolInputStart('t1', 'e1', 'tc-1', 'p1'),
        toolInputDelta('t1', 'e1', 'tc-1', '{"a":1}', 'p1'),
        toolInputDelta('t1', 'e1', 'tc-1', '}', 'p1'),
      ]);
      // info text-delta 合并为 1，tool-input-start 保留 1，tool-input-delta 合并为 1
      expect(result).toHaveLength(3);
      expect(result[0].chunk.type).toBe('text-delta');
      expect(result[1].chunk.type).toBe('tool-input-start');
      expect(result[2].chunk.type).toBe('tool-input-delta');
    });

    it('完整工具调用序列保持顺序', () => {
      const result = buildCompactReplay([
        textDelta('t1', 'e1', '开始'),
        toolInputStart('t1', 'e1', 'tc-1'),
        toolInputDelta('t1', 'e1', 'tc-1', '{"arg":'),
        toolInputDelta('t1', 'e1', 'tc-1', '"value"}'),
        toolCall('t1', 'e1', 'search'),
        textDelta('t1', 'e1', '结束'),
      ]);
      // info text-delta(1) + tool-input-start(1) + tool-input-delta(1) + tool-call(1) + text-delta(1)
      expect(result).toHaveLength(5);
      expect(result[0].chunk.type).toBe('text-delta');
      expect(result[1].chunk.type).toBe('tool-input-start');
      expect(result[2].chunk.type).toBe('tool-input-delta');
      expect(result[3].chunk.type).toBe('tool-call');
      expect(result[4].chunk.type).toBe('text-delta');
    });
  });

  describe('其他类型', () => {
    it('tool-call 不合并', () => {
      const result = buildCompactReplay([
        toolCall('t1', 'e1', 'search'),
        toolCall('t1', 'e1', 'write'),
      ]);
      expect(result).toHaveLength(2);
    });

    it('done chunk 原样保留', () => {
      const result = buildCompactReplay([
        textDelta('t1', 'e1', 'done'),
        { topicId: 't1', executionId: 'e1', chunk: { type: 'done', finishReason: 'stop' } },
      ]);
      expect(result).toHaveLength(2);
    });
  });
});
