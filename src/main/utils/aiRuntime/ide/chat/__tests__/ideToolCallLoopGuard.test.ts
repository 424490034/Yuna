// info ideToolCallLoopGuard 单测：跨轮集合规范化 / 连续轮计数 / 达阈值检测 / 豁免 / 结果摘要 / 重定向渲染
import {
  IdeToolCallLoopGuard,
  renderLoopRedirect,
  summarizeToolResult,
} from '../ideToolCallLoopGuard';

const calls = (...items: Array<{ name: string; args: unknown; toolCallId?: string; result?: unknown }>) =>
  items;

/** 品牌词正则黑名单（开源脱敏断言；OMP 用词边界避免误伤 complete 等词） */
const BRAND_PATTERNS = [
  /\bOMP\b/i,
  /oh-my-pi/i,
  /Oh My Pi/i,
  /cherry/i,
  /clawx/i,
  /omp:\/\//i,
  /~\/\.omp/i,
] as const;

/** 溯源词黑名单（开源脱敏断言） */
const TRACE_TERMS = [
  '对齐',
  '参照',
  '同步自',
  '移植自',
  '照搬',
  '摘自',
  '对标',
  '基准',
  '原版',
  '参考实现',
] as const;

/** 断言输出文本不含品牌与溯源词 */
function expectNoBrandOrTrace(text: string): void {
  for (const pattern of BRAND_PATTERNS) {
    expect(text).not.toMatch(pattern);
  }
  for (const term of TRACE_TERMS) {
    expect(text).not.toContain(term);
  }
}

describe('IdeToolCallLoopGuard（跨轮）', () => {
  it('首轮记录不触发（allow）', () => {
    const guard = new IdeToolCallLoopGuard({ threshold: 3 });
    expect(guard.recordTurn(calls({ name: 'read', args: { path: 'a.ts' } }))).toBeNull();
  });

  it('默认阈值 5：连续 4 轮不触发，第 5 轮触发', () => {
    const guard = new IdeToolCallLoopGuard({ threshold: 5 });
    for (let i = 0; i < 4; i += 1) {
      expect(guard.recordTurn(calls({ name: 'grep', args: { pattern: 'foo' } }))).toBeNull();
    }
    const detection = guard.recordTurn(calls({ name: 'grep', args: { pattern: 'foo' } }));
    expect(detection).not.toBeNull();
    expect(detection?.count).toBe(5);
  });

  it('连续 3 轮相同集合达阈值触发检测', () => {
    const guard = new IdeToolCallLoopGuard({ threshold: 3 });
    guard.recordTurn(calls({ name: 'grep', args: { pattern: 'foo' } }));
    guard.recordTurn(calls({ name: 'grep', args: { pattern: 'foo' } }));
    const detection = guard.recordTurn(calls({ name: 'grep', args: { pattern: 'foo' } }));
    expect(detection).not.toBeNull();
    expect(detection?.toolName).toBe('grep');
    expect(detection?.count).toBe(3);
  });

  it('参数 key 顺序不同视为同一集合（规范化）', () => {
    const guard = new IdeToolCallLoopGuard({ threshold: 2 });
    guard.recordTurn(calls({ name: 'write', args: { path: 'a.ts', content: 'x' } }));
    const detection = guard.recordTurn(calls({ name: 'write', args: { content: 'x', path: 'a.ts' } }));
    expect(detection).not.toBeNull();
  });

  it('不同集合重置连续计数', () => {
    const guard = new IdeToolCallLoopGuard({ threshold: 3 });
    guard.recordTurn(calls({ name: 'grep', args: { pattern: 'foo' } }));
    guard.recordTurn(calls({ name: 'grep', args: { pattern: 'foo' } }));
    expect(guard.recordTurn(calls({ name: 'read', args: { path: 'a.ts' } }))).toBeNull();
    // info 换集合后再回到 grep：计数从 1 重新开始，未达阈值
    expect(guard.recordTurn(calls({ name: 'grep', args: { pattern: 'foo' } }))).toBeNull();
  });

  it('多工具轮：整轮集合相同才累计（集合比对，非单工具）', () => {
    const guard = new IdeToolCallLoopGuard({ threshold: 2 });
    guard.recordTurn(calls({ name: 'read', args: { path: 'a' } }, { name: 'grep', args: { q: 'x' } }));
    const detection = guard.recordTurn(
      calls({ name: 'grep', args: { q: 'x' } }, { name: 'read', args: { path: 'a' } }),
    );
    expect(detection).not.toBeNull();
  });

  it('空轮 / 全豁免轮不参与检测并重置序列', () => {
    const guard = new IdeToolCallLoopGuard({ threshold: 2, exemptTools: ['wait'] });
    guard.recordTurn(calls({ name: 'grep', args: { pattern: 'foo' } }));
    expect(guard.recordTurn(calls({ name: 'wait', args: { ms: 1 } }))).toBeNull();
    expect(guard.recordTurn(calls())).toBeNull();
    // info 重置后未达阈值
    expect(guard.recordTurn(calls({ name: 'grep', args: { pattern: 'foo' } }))).toBeNull();
  });

  it('阈值下限钳制：threshold=0 按 1 生效（首轮即检测）', () => {
    const guard = new IdeToolCallLoopGuard({ threshold: 0 });
    expect(guard.recordTurn(calls({ name: 'grep', args: { pattern: 'foo' } }))).not.toBeNull();
  });

  it('触发检测时按 toolCallId 取重复调用自身的结果摘要', () => {
    const guard = new IdeToolCallLoopGuard({ threshold: 2 });
    const first = calls({
      name: 'grep',
      args: { pattern: 'foo' },
      toolCallId: 'call-1',
      result: { output: 'first result' },
    });
    const second = calls({
      name: 'grep',
      args: { pattern: 'foo' },
      toolCallId: 'call-2',
      result: 'second   result',
    });
    guard.recordTurn(first);
    const detection = guard.recordTurn(second);
    expect(detection?.resultSummary).toBe('second result');
  });

  it('结果缺失或 toolCallId 不匹配时结果摘要为空字符串', () => {
    const guard = new IdeToolCallLoopGuard({ threshold: 2 });
    guard.recordTurn(calls({ name: 'grep', args: { pattern: 'foo' }, toolCallId: 'a' }));
    const detection = guard.recordTurn(calls({ name: 'grep', args: { pattern: 'foo' }, toolCallId: 'b' }));
    expect(detection?.resultSummary).toBe('');
  });
});

describe('summarizeToolResult', () => {
  it('字符串直接取用并压缩空白', () => {
    expect(summarizeToolResult('  hello   world\n\t!  ')).toBe('hello world !');
  });

  it('优先取 { output: string }', () => {
    expect(summarizeToolResult({ output: '  from   output ', other: 'ignored' })).toBe(
      'from output',
    );
  });

  it('{ output: object } 序列化为 JSON', () => {
    expect(summarizeToolResult({ output: { a: 1, b: 'x' } })).toBe('{"a":1,"b":"x"}');
  });

  it('数组 / 普通对象序列化为 JSON', () => {
    expect(summarizeToolResult([1, { a: 2 }])).toBe('[1,{"a":2}]');
    expect(summarizeToolResult({ a: 1, b: [2] })).toBe('{"a":1,"b":[2]}');
  });

  it('超长文本截断到 200 字符并追加省略号', () => {
    const summary = summarizeToolResult('a'.repeat(300));
    expect(summary).toBe(`${'a'.repeat(200)}…`);
  });

  it('无法提取时返回空字符串', () => {
    expect(summarizeToolResult(undefined)).toBe('');
    expect(summarizeToolResult(null)).toBe('');
    expect(summarizeToolResult(123)).toBe('');
    expect(summarizeToolResult({ output: 123 })).toBe('{"output":123}');
  });
});

describe('renderLoopRedirect', () => {
  it('输出 system-interrupt 重定向且含工具名与次数', () => {
    const text = renderLoopRedirect({
      toolName: 'grep',
      count: 3,
      argumentsSummary: '{"pattern":"foo"}',
      resultSummary: 'matched 0 files',
    });
    expect(text).toContain('<system-interrupt reason="tool_call_loop_detected">');
    expect(text).toContain('grep');
    expect(text).toContain('3');
    expect(text).toContain('Break the loop now');
    expect(text.toLowerCase()).toContain('stop repeating');
    expect(text.toLowerCase()).toContain('change your approach');
    expect(text.toLowerCase()).toContain('ask for clarification');
    expect(text.toLowerCase()).toContain('summarize findings and yield');
    expectNoBrandOrTrace(text);
  });

  it('包含结果摘要行；无摘要时回退占位文案', () => {
    const withResult = renderLoopRedirect({
      toolName: 'grep',
      count: 2,
      argumentsSummary: '{"pattern":"foo"}',
      resultSummary: 'matched 0 files',
    });
    expect(withResult).toContain('Last result (truncated): `matched 0 files`');

    const withoutResult = renderLoopRedirect({
      toolName: 'grep',
      count: 2,
      argumentsSummary: '{"pattern":"foo"}',
      resultSummary: '',
    });
    expect(withoutResult).toContain('Last result (truncated): `(no text result)`');
  });

  it('unresolved 检测使用专门文案（含不存在工具语义）', () => {
    const text = renderLoopRedirect({
      kind: 'unresolved_tool_call',
      toolName: 'wri',
      count: 3,
      argumentsSummary: '{"path":"a.txt"}',
      resultSummary: 'Tool wri not found',
    });
    expect(text).toContain('<system-interrupt reason="tool_call_loop_detected">');
    expect(text).toContain('tools that do not exist');
    expect(text).toContain('只调用已定义工具');
  });
});

describe('未解析工具连击（unresolved_tool_call）', () => {
  it('变名变参的三轮未解析调用触发 unresolved', () => {
    const guard = new IdeToolCallLoopGuard({ threshold: 3 });
    expect(
      guard.recordTurn([{ name: 'wri', args: { path: 'a.txt' }, toolCallId: 'c1', unresolved: true }]),
    ).toBeNull();
    expect(
      guard.recordTurn([{ name: 'wri', args: { path: 'b.txt' }, toolCallId: 'c2', unresolved: true }]),
    ).toBeNull();
    const detection = guard.recordTurn([
      { name: 'ed', args: { path: 'c.txt' }, toolCallId: 'c3', unresolved: true, result: 'Tool ed not found' },
    ]);
    expect(detection).toMatchObject({
      kind: 'unresolved_tool_call',
      toolName: 'ed',
      count: 3,
    });
  });

  it('相同未解析调用优先报 unresolved 而非 repeated', () => {
    const guard = new IdeToolCallLoopGuard({ threshold: 2 });
    guard.recordTurn([
      { name: 'wri', args: { path: 'a' }, toolCallId: 'c1', unresolved: true },
    ]);
    const detection = guard.recordTurn([
      { name: 'wri', args: { path: 'a' }, toolCallId: 'c2', unresolved: true },
    ]);
    expect(detection?.kind).toBe('unresolved_tool_call');
  });

  it('成功调用打断未解析连击', () => {
    const guard = new IdeToolCallLoopGuard({ threshold: 2 });
    expect(
      guard.recordTurn([{ name: 'wri', args: {}, toolCallId: 'c1', unresolved: true }]),
    ).toBeNull();
    expect(
      guard.recordTurn([{ name: 'write', args: { path: 'a' }, toolCallId: 'c2' }]),
    ).toBeNull();
    expect(
      guard.recordTurn([{ name: 'ed', args: {}, toolCallId: 'c3', unresolved: true }]),
    ).toBeNull();
    expect(
      guard.recordTurn([{ name: 'edit', args: { path: 'a' }, toolCallId: 'c4' }]),
    ).toBeNull();
  });

  it('混合轮（部分解析成功）打断连击', () => {
    const guard = new IdeToolCallLoopGuard({ threshold: 2 });
    expect(
      guard.recordTurn([{ name: 'wri', args: {}, toolCallId: 'c1', unresolved: true }]),
    ).toBeNull();
    expect(
      guard.recordTurn([
        { name: 'read', args: { path: 'a' }, toolCallId: 'c2' },
        { name: 'ed', args: {}, toolCallId: 'c3', unresolved: true },
      ]),
    ).toBeNull();
    expect(
      guard.recordTurn([{ name: 'ba', args: {}, toolCallId: 'c4', unresolved: true }]),
    ).toBeNull();
  });
});

describe('参数漂移指纹（数字折叠）', () => {
  it('数字漂移 + assistant 文本重复触发 repeated', () => {
    const guard = new IdeToolCallLoopGuard({ threshold: 5 });
    for (let i = 1; i <= 5; i += 1) {
      const detection = guard.recordTurn(
        [{ name: 'bash', args: { command: `echo merge-live-${i}` } }],
        { assistantText: '继续执行' },
      );
      if (i < 5) {
        expect(detection).toBeNull();
      } else {
        expect(detection).toMatchObject({ kind: 'repeated_tool_call', count: 5 });
      }
    }
  });

  it('路径参数变化不误判', () => {
    const guard = new IdeToolCallLoopGuard({ threshold: 5 });
    for (let i = 1; i <= 8; i += 1) {
      expect(
        guard.recordTurn([{ name: 'read', args: { path: `src/file-${i}.ts` } }], {
          assistantText: '继续读取',
        }),
      ).toBeNull();
    }
  });

  it('分页参数变化不误判', () => {
    const guard = new IdeToolCallLoopGuard({ threshold: 5 });
    for (let i = 1; i <= 8; i += 1) {
      expect(
        guard.recordTurn([{ name: 'grep', args: { pattern: 'x', skip: i * 100 } }], {
          assistantText: '继续检索',
        }),
      ).toBeNull();
    }
  });

  it('assistant 文本变化不误判', () => {
    const guard = new IdeToolCallLoopGuard({ threshold: 5 });
    for (let i = 1; i <= 8; i += 1) {
      expect(
        guard.recordTurn([{ name: 'bash', args: { command: `echo merge-live-${i}` } }], {
          assistantText: `Iteration ${i}.`,
        }),
      ).toBeNull();
    }
  });
});

describe('wait / vibe_wait 豁免与 idle/noop 轮', () => {
  it('wait 与 vibe_wait 默认不触发', () => {
    const guard = new IdeToolCallLoopGuard({
      threshold: 2,
      exemptTools: ['wait', 'vibe_wait'],
    });
    expect(guard.recordTurn([{ name: 'wait', args: { ms: 100 } }])).toBeNull();
    expect(guard.recordTurn([{ name: 'vibe_wait', args: { ms: 100 } }])).toBeNull();
  });

  it('idle 豁免轮不打断续序列', () => {
    const guard = new IdeToolCallLoopGuard({
      threshold: 2,
      exemptTools: ['wait'],
    });
    guard.recordTurn([{ name: 'pytest', args: { suite: 'unit' } }]);
    expect(
      guard.recordTurn([{ name: 'wait', args: { ms: 1 }, result: { useless: true } }]),
    ).toBeNull();
    const detection = guard.recordTurn([{ name: 'pytest', args: { suite: 'unit' } }]);
    expect(detection).toMatchObject({ kind: 'repeated_tool_call', count: 2 });
  });

  it('noop 豁免轮即便工具被豁免也计入', () => {
    const guard = new IdeToolCallLoopGuard({
      threshold: 2,
      exemptTools: ['vibe_wait'],
    });
    expect(
      guard.recordTurn([{ name: 'vibe_wait', args: { ms: 1 }, result: { noop: true } }]),
    ).toBeNull();
    const detection = guard.recordTurn([
      { name: 'vibe_wait', args: { ms: 1 }, result: { noop: true } },
    ]);
    expect(detection).toMatchObject({ kind: 'repeated_tool_call', count: 2 });
  });
});
