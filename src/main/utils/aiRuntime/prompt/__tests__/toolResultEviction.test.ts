/**
 * @jest-environment node
 */
// info toolResultEviction 单测：可再推导工具结果驱逐（边际最优裁切 + 保护窗 + 占位改写）
import { evictStaleToolResults, MIN_PRUNE_TOKENS, EVICTABLE_TOOL_NAMES } from '../toolResultEviction';

/** 驱逐面消息最小形状（与 CompactHistoryItem 兼容的工具结果载体） */
interface EvictionMessage {
  role: 'user' | 'assistant' | 'toolResult';
  content: string;
  /** 工具结果消息的工具名 */
  toolName?: string;
  /** 改写时间戳（驱逐标记） */
  prunedAt?: number;
}

/** 构造工具结果消息 */
function toolResult(toolName: string, content: string): EvictionMessage {
  return { role: 'toolResult', content, toolName };
}

/** 构造用户消息 */
function user(content: string): EvictionMessage {
  return { role: 'user', content };
}

/** 生成指定 token 量级的填充文本（chars/4 口径） */
function pad(tokens: number): string {
  return 'a'.repeat(tokens * 4);
}

describe('toolResultEviction 驱逐语义', () => {
  it('常量锚定：可驱逐白名单为 read/grep/glob；最小驱逐门槛为 512 token', () => {
    expect(EVICTABLE_TOOL_NAMES).toEqual({ read: true, grep: true, glob: true });
    expect(MIN_PRUNE_TOKENS).toBe(512);
  });

  it('早于最新评审窗的 read/grep/glob 结果被改写为占位并打 prunedAt', () => {
    const messages = [
      toolResult('read', pad(2000)),
      toolResult('grep', pad(2000)),
      user('评审一下'),
      user('最新评审'),
    ];
    const out = evictStaleToolResults(messages, {
      countTokens: (m) => Math.ceil(m.content.length / 4),
      countStubTokens: () => 12,
    });
    expect(out.evicted).toBe(2);
    expect(out.tokensSaved).toBe(2 * (2000 - 12));
    expect(messages[0].content).toContain('Stale result elided');
    expect(messages[0].prunedAt).toBeGreaterThan(0);
    expect(messages[1].prunedAt).toBeGreaterThan(0);
    // info 评审窗内消息不动
    expect(messages[2].content).toBe('评审一下');
    expect(messages[3].prunedAt).toBeUndefined();
  });

  it('白名单外工具（如 recall）永不驱逐', () => {
    const messages = [toolResult('recall', pad(5000)), user('评审')];
    const out = evictStaleToolResults(messages, {
      countTokens: (m) => Math.ceil(m.content.length / 4),
      countStubTokens: () => 12,
    });
    expect(out.evicted).toBe(0);
    expect(messages[0].prunedAt).toBeUndefined();
  });

  it('已驱逐过（带 prunedAt）与低于门槛的结果不重复驱逐', () => {
    const messages = [
      { role: 'toolResult' as const, content: pad(2000), toolName: 'read', prunedAt: 123 },
      toolResult('read', pad(100)),
      user('评审'),
    ];
    const out = evictStaleToolResults(messages, {
      countTokens: (m) => Math.ceil(m.content.length / 4),
      countStubTokens: () => 12,
    });
    expect(out.evicted).toBe(0);
  });

  it('边际最优裁切：深处大结果收益不足以覆盖改写成本时不驱逐', () => {
    // info 结构：[大结果 1200tok] [近期小结果 x100 每条 16tok=1600tok] [评审窗]
    // info 驱逐大结果净省 1200-12=1188 < 改写成本 1600+12=1612 → margin<0 不驱逐
    const messages: EvictionMessage[] = [toolResult('read', pad(1200))];
    for (let i = 0; i < 100; i += 1) {
      messages.push(toolResult('read', pad(16)));
    }
    messages.push(user('评审'));
    const out = evictStaleToolResults(messages, {
      countTokens: (m) => Math.ceil(m.content.length / 4),
      countStubTokens: () => 12,
    });
    expect(out.evicted).toBe(0);
  });

  it('边际最优裁切取 f(i)=saved(i)-rewrite(i) 最大处：多评审轮场景只回收最优段', () => {
    // info 两轮评审：第一轮读大文件（深度大结果），第二轮又读大文件；旧段收益 > 改写成本
    const messages: EvictionMessage[] = [
      toolResult('glob', pad(100)),
      toolResult('read', pad(3000)),
      user('第一轮评审'),
      toolResult('read', pad(3000)),
      user('第二轮评审'),
    ];
    const out = evictStaleToolResults(messages, {
      countTokens: (m) => Math.ceil(m.content.length / 4),
      countStubTokens: () => 12,
    });
    // info 最优裁切覆盖两个候选（改写成本为评审窗前 100tok glob + 两个占位 12*2）
    expect(out.evicted).toBe(2);
    expect(out.tokensSaved).toBe(2 * (3000 - 12));
  });

  it('无 user 消息时保护窗从 0 起（蓝本语义：全历史受保护不驱逐）', () => {
    const messages = [toolResult('read', pad(2000)), toolResult('read', pad(2000))];
    const out = evictStaleToolResults(messages, {
      countTokens: (m) => Math.ceil(m.content.length / 4),
      countStubTokens: () => 12,
    });
    // info latestReviewStart 回退 0：保护窗覆盖全部历史，无切点可取
    expect(out.evicted).toBe(0);
  });

  it('synthetic 用户消息不算评审起点（跳过）', () => {
    const messages = [
      toolResult('read', pad(2000)),
      { role: 'user' as const, content: '合成消息', synthetic: true },
      toolResult('read', pad(2000)),
      user('真实评审'),
    ];
    const out = evictStaleToolResults(
      messages,
      {
        countTokens: (m) => Math.ceil(m.content.length / 4),
        countStubTokens: () => 12,
      },
      { isSyntheticUser: (m) => (m as { synthetic?: boolean }).synthetic === true },
    );
    // info 评审起点为真实评审（index 3），合成消息前的两个候选均在驱逐范围
    expect(out.evicted).toBe(2);
  });
});
