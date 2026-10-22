/**
 * 协议健壮性子集单测（T4.6 / T4.7 / T4.8）
 *
 * 覆盖：压缩触发项追加、压缩输出项解析与唯一性校验、
 * 一次性重试幂等、历史变换去重、思考内容回放。
 */
import {
  appendCompactionTrigger,
  buildCompactionTriggerItem,
  isCompactionTriggerItem,
} from '../nativeCompaction/responsesCompactionRequestCore';
import {
  parseCompactionOutputItems,
  validateCompactionItems,
  replayTailVerbatim,
} from '../nativeCompaction/responsesCompactionParseCore';
import { decideOneshotRetry, runOneshotRetry } from '../../../core/oneshotRetryCore';
import { transformMessages } from '../../../core/transformMessagesCore';
import { planThinkingReplay } from '../../../core/thinkingReplayCore';

describe('Responses 压缩触发项（T4.6）', () => {
  it('未启用时请求体保持原引用（常规轮次字节不变）', () => {
    const body = { model: 'gpt-5', input: [{ role: 'user', content: 'hi' }] };
    expect(appendCompactionTrigger({ body, enabled: false })).toBe(body);
  });

  it('启用时追加重压触发项', () => {
    const body = { input: [{ role: 'user', content: 'hi' }] };
    const next = appendCompactionTrigger({ body, enabled: true, keepRecentTokens: 2048 });
    expect(next.input).toHaveLength(2);
    expect(isCompactionTriggerItem(next.input?.[1])).toBe(true);
    expect(next.input?.[1]).toMatchObject({ keep_recent_tokens: 2048 });
  });

  it('预算是非法值时只带类型字段', () => {
    expect(buildCompactionTriggerItem(Number.NaN)).toEqual({ type: 'compaction_trigger' });
  });
});

describe('压缩输出项解析与校验（T4.6 / T4.7）', () => {
  it('解析压缩项并忽略已知常规事件', () => {
    const result = parseCompactionOutputItems([
      { type: 'response.created' },
      { type: 'compaction', summary: '摘要', signature: 'sig', kept_tokens: 100 },
      { type: 'response.completed' },
    ]);
    expect(result.ok).toBe(true);
    expect(result.items).toHaveLength(1);
    expect(result.unknownEvents).toEqual([]);
  });

  it('未知事件被记录且不破坏解析', () => {
    const result = parseCompactionOutputItems([
      { type: 'some.future.event' },
      { type: 'compaction', summary: '摘要', signature: 'sig' },
    ]);
    expect(result.unknownEvents).toEqual(['some.future.event']);
    expect(result.items).toHaveLength(1);
  });

  it('压缩项为 0 个时判失败', () => {
    const result = parseCompactionOutputItems([{ type: 'response.completed' }]);
    expect(result.ok).toBe(false);
    expect(validateCompactionItems(result.items).reason).toBe('not-exactly-one');
  });

  it('压缩项多于 1 个时判失败', () => {
    const items = parseCompactionOutputItems([
      { type: 'compaction', summary: 'a', signature: 's1' },
      { type: 'compaction', summary: 'b', signature: 's2' },
    ]).items;
    const validation = validateCompactionItems(items);
    expect(validation.ok).toBe(false);
    expect(validation.reason).toBe('not-exactly-one');
  });

  it('签名缺失判失败（无法原样回放）', () => {
    const items = parseCompactionOutputItems([{ type: 'compaction', summary: 'a' }]).items;
    expect(validateCompactionItems(items).reason).toBe('missing-signature');
  });

  it('保留集超预算判失败', () => {
    const items = parseCompactionOutputItems([
      { type: 'compaction', summary: 'a', signature: 's', kept_tokens: 5000 },
    ]).items;
    expect(validateCompactionItems(items, 1000).reason).toBe('budget-exceeded');
  });

  it('唯一且合规时通过', () => {
    const items = parseCompactionOutputItems([
      { type: 'compaction', summary: 'a', signature: 's', kept_tokens: 500 },
    ]).items;
    expect(validateCompactionItems(items, 1000).ok).toBe(true);
  });

  it('尾段原样回放不做归一化', () => {
    const tail = '  tail\n\tcontent  ';
    expect(replayTailVerbatim(tail)).toBe(tail);
  });
});

describe('一次性重试（T4.8）', () => {
  it('可重试错误重试一次后成功', async () => {
    let calls = 0;
    const result = await runOneshotRetry({
      run: async () => {
        calls += 1;
        if (calls === 1) {
          throw new Error('transient');
        }
        return 'ok';
      },
      isRetryable: () => true,
    });
    expect(result.value).toBe('ok');
    expect(result.attempts).toBe(2);
    expect(result.retried).toBe(true);
  });

  it('不可重试错误直接抛出', async () => {
    await expect(
      runOneshotRetry({
        run: async () => {
          throw new Error('fatal');
        },
        isRetryable: () => false,
      }),
    ).rejects.toThrow('fatal');
  });

  it('最多重试一次（第三次尝试不被允许）', () => {
    expect(decideOneshotRetry(new Error('x'), 2, () => true).reason).toBe('already-retried');
  });
});

describe('历史变换（T4.8）', () => {
  it('相同 id 只保留最后一条', () => {
    const result = transformMessages([
      { id: 'a', role: 'user', content: '1' },
      { id: 'b', role: 'assistant', content: '2' },
      { id: 'a', role: 'user', content: '3' },
    ]);
    expect(result.messages).toHaveLength(2);
    expect(result.dedupedCount).toBe(1);
    expect(result.messages[0].content).toBe('3');
  });

  it('缺失 id 自动补齐且稳定', () => {
    const first = transformMessages([{ role: 'user', content: 'hello' }]);
    const second = transformMessages([{ role: 'user', content: 'hello' }]);
    expect(first.assignedIdCount).toBe(1);
    expect(first.messages[0].id).toBe(second.messages[0].id);
  });

  it('顺序保持不变', () => {
    const result = transformMessages([
      { id: 'x', role: 'user', content: '1' },
      { id: 'y', role: 'user', content: '2' },
    ]);
    expect(result.messages.map((message) => message.id)).toEqual(['x', 'y']);
  });
});

describe('思考内容回放（T4.8）', () => {
  it('截断思考被丢弃且原因可见', () => {
    const result = planThinkingReplay([
      { text: '完整思考', signature: 'sig' },
      { text: '半截思考', signature: 'sig', truncated: true },
    ]);
    expect(result.replayable).toHaveLength(1);
    expect(result.droppedCount).toBe(1);
    expect(result.reasons).toContain('truncated');
  });

  it('缺签名思考被丢弃', () => {
    const result = planThinkingReplay([{ text: '无签名' }]);
    expect(result.droppedCount).toBe(1);
    expect(result.reasons).toContain('missing-signature');
  });

  it('不要求签名时无签名思考可回放', () => {
    const result = planThinkingReplay([{ text: '无签名' }], { requireSignature: false });
    expect(result.replayable).toHaveLength(1);
  });

  it('空思考被丢弃', () => {
    const result = planThinkingReplay([{ text: '   ', signature: 'sig' }]);
    expect(result.reasons).toContain('empty');
  });
});
