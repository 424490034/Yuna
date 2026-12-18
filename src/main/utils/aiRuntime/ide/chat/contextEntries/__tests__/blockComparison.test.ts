/**
 * 结构化消息块语义比较测试
 *
 * 覆盖对象键序、工具结果 output 包装与扩展字段差异，确保账本比较判等稳定。
 */
import { sameMessageBlocks, stableJson } from '../blockComparison';
import type { MessageContentBlock } from '../types';

describe('blockComparison · 块语义比较', () => {
  it('对象键顺序不影响稳定序列化与块比较', () => {
    expect(stableJson({ b: 1, a: 2 })).toBe(stableJson({ a: 2, b: 1 }));
    const left: MessageContentBlock[] = [
      { type: 'tool-call', toolCallId: 'call-1', toolName: 'lookup', input: { b: 1, a: 2 } },
    ];
    const right: MessageContentBlock[] = [
      { type: 'tool-call', toolCallId: 'call-1', toolName: 'lookup', input: { a: 2, b: 1 } },
    ];
    expect(sameMessageBlocks(left, right)).toBe(true);
  });

  it('工具结果 output 字符串与 text 包装等价', () => {
    const left: MessageContentBlock[] = [
      { type: 'tool-result', toolCallId: 'call-2', toolName: 'read', output: '正文' },
    ];
    const right: MessageContentBlock[] = [
      {
        type: 'tool-result',
        toolCallId: 'call-2',
        toolName: 'read',
        output: { type: 'text', value: '正文' },
      },
    ];
    expect(sameMessageBlocks(left, right)).toBe(true);
  });

  it('error-text 与 text 保持区分，内容不同判定不等', () => {
    const failed: MessageContentBlock[] = [
      {
        type: 'tool-result',
        toolCallId: 'call-3',
        toolName: 'bash',
        output: { type: 'error-text', value: '失败' },
      },
    ];
    const ok: MessageContentBlock[] = [
      {
        type: 'tool-result',
        toolCallId: 'call-3',
        toolName: 'bash',
        output: { type: 'text', value: '失败' },
      },
    ];
    expect(sameMessageBlocks(failed, ok)).toBe(false);
    expect(
      sameMessageBlocks(
        [{ type: 'text', text: '甲' }],
        [{ type: 'text', text: '乙' }],
      ),
    ).toBe(false);
  });
});
