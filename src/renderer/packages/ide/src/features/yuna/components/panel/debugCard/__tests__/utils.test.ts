// info 渲染层 debug 块解析测试：action 摘要、分组映射、推送事件提取（含非法形态）

import {
  actionGroupOf,
  buildDebugViewBlockFromToolCall,
  extractDebugViewFromEvent,
  summarizeDebugAction,
} from '../../../../../../../../agent-chat/src/components/panel/debugCard/utils';

describe('summarizeDebugAction', () => {
  /** 断点 action：file:line 摘要 */
  it('set_breakpoint 摘要含 file:line', () => {
    const summary = summarizeDebugAction('set_breakpoint', { file: 'main.go', line: 42 });
    expect(summary).toBe('set_breakpoint main.go:42');
  });

  /** launch action：program 优先 */
  it('launch 摘要含 program', () => {
    const summary = summarizeDebugAction('launch', { program: 'app.py', adapter: 'debugpy' });
    expect(summary).toBe('launch app.py (debugpy)');
  });

  /** evaluate action：表达式 */
  it('evaluate 摘要含表达式', () => {
    const summary = summarizeDebugAction('evaluate', { expression: 'user.count > 3' });
    expect(summary).toBe('evaluate user.count > 3');
  });

  /** attach action：pid */
  it('attach 摘要含 pid', () => {
    const summary = summarizeDebugAction('attach', { pid: 1234 });
    expect(summary).toBe('attach pid:1234');
  });

  /** 无关键参数：仅 action 名 */
  it('无关键参数时仅 action 名', () => {
    expect(summarizeDebugAction('threads', {})).toBe('threads');
  });

  /** 超长截断：悬停可见全文由 title 承担，摘要行截断 */
  it('超长摘要截断到 120 字符', () => {
    const summary = summarizeDebugAction('launch', { program: 'x'.repeat(200) });
    expect(summary.length).toBeLessThanOrEqual(120);
    expect(summary.endsWith('…')).toBe(true);
  });
});

describe('actionGroupOf', () => {
  /** 会话类 */
  it('launch/attach/terminate/sessions → session', () => {
    for (const action of ['launch', 'attach', 'terminate', 'sessions']) {
      expect(actionGroupOf(action)).toBe('session');
    }
  });

  /** 断点类 */
  it('set_breakpoint → breakpoint', () => {
    expect(actionGroupOf('set_breakpoint')).toBe('breakpoint');
  });

  /** 检查类 */
  it('variables/stack_trace/threads → inspect', () => {
    expect(actionGroupOf('variables')).toBe('inspect');
    expect(actionGroupOf('stack_trace')).toBe('inspect');
  });

  /** 求值/内存/文本/流控 */
  it('evaluate → eval / read_memory → memory / output → text / continue → flow', () => {
    expect(actionGroupOf('evaluate')).toBe('eval');
    expect(actionGroupOf('read_memory')).toBe('memory');
    expect(actionGroupOf('output')).toBe('text');
    expect(actionGroupOf('continue')).toBe('flow');
  });

  /** 未知 action → text 兜底 */
  it('未知 action → text', () => {
    expect(actionGroupOf('mystery')).toBe('text');
  });
});

describe('extractDebugViewFromEvent', () => {
  /** 合法推送事件 → 块 */
  it('合法事件提取为块', () => {
    const block = extractDebugViewFromEvent({
      type: 'ide_debug_result',
      action: 'variables',
      view: {
        group: 'inspect',
        action: 'variables',
        ok: true,
        payload: { variables: [{ name: 'x', value: '1' }] },
        fallbackText: '',
      },
    });
    expect(block).not.toBeNull();
    expect(block?.kind).toBe('inspect');
    expect(block?.action).toBe('variables');
    expect(block?.payload).toEqual({ variables: [{ name: 'x', value: '1' }] });
  });

  /** 非法形态：type 不符 / 缺 view / view.group 非法 → null */
  it('非法事件返回 null', () => {
    expect(extractDebugViewFromEvent({ type: 'other' })).toBeNull();
    expect(extractDebugViewFromEvent({ type: 'ide_debug_result', action: 'threads' })).toBeNull();
    expect(
      extractDebugViewFromEvent({
        type: 'ide_debug_result',
        action: 'threads',
        view: { group: 'bogus', action: 'threads', ok: true, payload: null, fallbackText: '' },
      }),
    ).toBeNull();
    expect(extractDebugViewFromEvent(null)).toBeNull();
  });
});

describe('buildDebugViewBlockFromToolCall', () => {
  /** 从 tool_call 段构造块（结果含 details JSON 文本） */
  it('结果含 details JSON 时解析为块', () => {
    const details = {
      action: 'threads',
      threads: [{ id: 1, name: 'main' }],
    };
    const block = buildDebugViewBlockFromToolCall({
      type: 'tool_call',
      name: 'debug',
      args: { action: 'threads' },
      result: JSON.stringify({ content: [{ type: 'text', text: 'Threads:\n- main' }], details }),
      success: true,
    });
    expect(block).not.toBeNull();
    expect(block?.kind).toBe('inspect');
    expect(block?.action).toBe('threads');
    expect(block?.payload).toEqual({ threads: [{ id: 1, name: 'main' }] });
    expect(block?.fallbackText).toBe('');
  });

  /** 结果非 JSON 文本：fallbackText 兜底块 */
  it('结果非 JSON 时构造 fallback 块', () => {
    const block = buildDebugViewBlockFromToolCall({
      type: 'tool_call',
      name: 'debug',
      args: { action: 'stack_trace' },
      result: 'Stack trace:\n- #0 main',
      success: true,
    });
    expect(block).not.toBeNull();
    expect(block?.kind).toBe('inspect');
    expect(block?.payload).toBeNull();
    expect(block?.fallbackText).toContain('Stack trace:');
  });

  /** 非 debug 工具名 → null */
  it('非 debug 工具返回 null', () => {
    expect(
      buildDebugViewBlockFromToolCall({
        type: 'tool_call',
        name: 'read',
        args: {},
        result: 'x',
      }),
    ).toBeNull();
  });
});
