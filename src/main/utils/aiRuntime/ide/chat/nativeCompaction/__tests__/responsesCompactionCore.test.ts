/**
 * Responses 压缩协议测试（W4.5/W4.6）
 */
import {
  parseCompactionOutputItems,
  probeRemoteCompactionInputBudget,
  replayTailVerbatim,
  validateCompactionItems,
} from '../responsesCompactionParseCore';
import {
  appendCompactionTrigger,
  buildCompactionTriggerItem,
  isCompactionTriggerItem,
} from '../responsesCompactionRequestCore';

/** 构造 output_item.done 事件 */
function outputItemDone(item: Record<string, unknown>): Record<string, unknown> {
  return { type: 'response.output_item.done', item };
}

describe('Responses 压缩流解析', () => {
  it('从 output_item.done.item 提取唯一压缩项', () => {
    const parsed = parseCompactionOutputItems([
      { type: 'response.created' },
      outputItemDone({ type: 'compaction', summary: '摘要', signature: 'sig', kept_tokens: 10 }),
      { type: 'response.completed' },
    ]);
    expect(parsed.items).toHaveLength(1);
    expect(parsed.items[0]).toMatchObject({ summary: '摘要', signature: 'sig', keptTokens: 10 });
    expect(validateCompactionItems(parsed.items).ok).toBe(true);
  });

  it('零项/多项判失败', () => {
    expect(validateCompactionItems([]).reason).toBe('not-exactly-one');
    const parsed = parseCompactionOutputItems([
      outputItemDone({ type: 'compaction', summary: 'a', signature: 's' }),
      outputItemDone({ type: 'compaction', summary: 'b', signature: 's' }),
    ]);
    expect(validateCompactionItems(parsed.items).reason).toBe('not-exactly-one');
  });

  it('保留预算超限判失败', () => {
    const parsed = parseCompactionOutputItems([
      outputItemDone({ type: 'compaction', summary: 'a', signature: 's', kept_tokens: 50 }),
    ]);
    expect(validateCompactionItems(parsed.items, 20).reason).toBe('budget-exceeded');
  });

  it('尾段原样回放（字节不变）', () => {
    const tail = '  tail\n\tbytes  ';
    expect(replayTailVerbatim(tail)).toBe(tail);
  });

  it('预算探针区分文本超限与总超限', () => {
    expect(probeRemoteCompactionInputBudget({ fragments: ['abc'], contextWindow: 1000 }).textFits).toBe(
      true,
    );
    expect(
      probeRemoteCompactionInputBudget({ fragments: ['x'.repeat(5000)], contextWindow: 1000 }).fits,
    ).toBe(false);
  });
});

describe('Responses 压缩触发项', () => {
  it('构造与追加触发项', () => {
    const trigger = buildCompactionTriggerItem(1024);
    expect(isCompactionTriggerItem(trigger)).toBe(true);
    const body = appendCompactionTrigger({
      body: { input: [{ role: 'user' }] },
      enabled: true,
      keepRecentTokens: 1024,
    });
    expect(body.input?.[body.input.length - 1]).toMatchObject({ type: 'compaction_trigger' });
  });
});
