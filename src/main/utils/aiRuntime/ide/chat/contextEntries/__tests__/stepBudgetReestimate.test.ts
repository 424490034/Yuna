/**
 * step 预算增量重算单测
 *
 * 锁定区段级重估口径：仅对被替换区段估算差值，
 * 基线与投影同口径（prepareStep 基线估算的 role + 文本口径）。
 */
import type { ModelMessage } from 'ai';
import { estimateHistoryTokens } from '../../../chat/chatContextCore';
import {
  projectStepEstimateItem,
  reestimateAfterSegmentReplace,
  reestimateAfterTrimmedView,
} from '../stepBudgetReestimate';

describe('projectStepEstimateItem · 基线同源投影', () => {
  it('字符串正文直取角色与正文', () => {
    const message: ModelMessage = { role: 'user', content: '你好' };
    expect(projectStepEstimateItem(message)).toEqual({ role: 'user', content: '你好' });
  });

  it('结构化正文序列化为稳定文本', () => {
    const message: ModelMessage = {
      role: 'assistant',
      content: [{ type: 'text', text: '执行中' }],
    };
    const projected = projectStepEstimateItem(message);
    expect(projected.role).toBe('assistant');
    expect(projected.content).toBe(JSON.stringify(message.content));
  });
  it('结构化正文图片载荷剥离并按图片引用计数，不按 base64 字符虚增', () => {
    const message: ModelMessage = {
      role: 'tool',
      content: [
        {
          type: 'tool-result',
          toolCallId: 'call-1',
          toolName: 'read',
          output: {
            type: 'content',
            value: [
              { type: 'text', text: '图片已加载' },
              { type: 'file-data', data: 'QUJDREVGR0g='.repeat(20000), mediaType: 'image/jpeg' },
            ],
          },
        },
      ],
    } as unknown as ModelMessage;
    const projected = projectStepEstimateItem(message);
    expect(projected.content).toContain('图片已加载');
    expect(projected.content).not.toContain('QUJDREVGR0g=');
    expect(projected.parts).toEqual([{ kind: 'image_ref' }]);
    expect(estimateHistoryTokens([projected])).toBeLessThan(1000);
  });

  it('用户图片分片剥离内联 base64 并按图片引用计数', () => {
    const message: ModelMessage = {
      role: 'user',
      content: [
        { type: 'text', text: '看这张图' },
        { type: 'image', image: `data:image/png;base64,${'QUJD'.repeat(30000)}`, mediaType: 'image/png' },
      ],
    } as unknown as ModelMessage;
    const projected = projectStepEstimateItem(message);
    expect(projected.content).toContain('看这张图');
    expect(projected.content).not.toContain('QUJDQUJD');
    expect(projected.parts).toEqual([{ kind: 'image_ref' }]);
    expect(estimateHistoryTokens([projected])).toBeLessThan(1000);
  });
});

describe('reestimateAfterSegmentReplace · 区段替换增量', () => {
  it('结果为基线扣被弃区段加替换区段', () => {
    const removed = [
      { role: 'user', content: 'abcdefgh' },
      { role: 'assistant', content: 'ijkl' },
    ];
    const replacements = [{ role: 'user', content: 'ab' }];
    const removedTokens = estimateHistoryTokens(removed);
    const replacementTokens = estimateHistoryTokens(replacements);
    const result = reestimateAfterSegmentReplace({
      baselineTokens: 1000,
      removed,
      replacements,
    });
    expect(result).toBe(1000 - removedTokens + replacementTokens);
  });

  it('基线不足以扣减时下限为 0', () => {
    const result = reestimateAfterSegmentReplace({
      baselineTokens: 1,
      removed: [{ role: 'user', content: '很长很长的被弃区段正文' }],
      replacements: [],
    });
    expect(result).toBe(0);
  });

  it('空区段替换时等于基线', () => {
    const result = reestimateAfterSegmentReplace({
      baselineTokens: 500,
      removed: [],
      replacements: [],
    });
    expect(result).toBe(500);
  });
});

describe('reestimateAfterTrimmedView · 裁剪视图增量', () => {
  /** 构造大正文消息 */
  function bigMessage(text: string): ModelMessage {
    return { role: 'user', content: text };
  }

  it('仅身份变化的下标参与差值，未变消息共享引用不重估', () => {
    const untouched = bigMessage('保持不变的消息');
    const before = [untouched, bigMessage('原始工具结果正文很长很长很长')];
    const after = [untouched, bigMessage('[已裁剪]')];
    const delta = estimateHistoryTokens([projectStepEstimateItem(after[1] as ModelMessage)]) -
      estimateHistoryTokens([projectStepEstimateItem(before[1] as ModelMessage)]);
    const result = reestimateAfterTrimmedView({ before, after, baselineTokens: 2000 });
    expect(result).toBe(2000 + delta);
  });

  it('等长约束下未变消息即使内容相同也不重复计数', () => {
    const first = bigMessage('第一条');
    const before = [first, bigMessage('第二条')];
    // info 内容相同但身份更新的消息：差值为 0，基线原样返回
    const after = [first, bigMessage('第二条')];
    const result = reestimateAfterTrimmedView({ before, after, baselineTokens: 300 });
    expect(result).toBe(300);
  });

  it('裁剪释放 token 时结果低于基线', () => {
    const before = [bigMessage('这是一段非常长的原始工具结果正文'.repeat(20))];
    const after = [bigMessage('[工具结果已裁剪]')];
    const result = reestimateAfterTrimmedView({ before, after, baselineTokens: 900 });
    expect(result).toBeLessThan(900);
    expect(result).toBeGreaterThan(0);
  });
});
