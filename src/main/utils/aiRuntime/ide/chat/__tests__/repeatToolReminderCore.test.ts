import {
  buildDetailedRepeatToolReminder,
  canonicalizeToolArguments,
  createRepeatToolReminderDetector,
  DEFAULT_REPEAT_TOOL_REMINDER_CONFIG,
  GENTLE_REPEAT_TOOL_REMINDER,
  previewToolArguments,
  resolveRepeatToolReminderConfig,
  validateRepeatToolReminderThresholds,
  wildcardToAnchoredRegExp,
} from '../repeatToolReminderCore';

/** 构造重复调用观察入参 */
const call = (toolName: string, args: unknown, success = true) => ({
  toolName,
  args,
  success,
});

describe('repeatToolReminderCore 配置校验与规范化', () => {
  it('默认配置：阈值 3/5/8，排除待办/任务/目标工具，等待类调用清链，预览 500', () => {
    const resolved = resolveRepeatToolReminderConfig();
    expect(resolved.thresholds).toEqual([3, 5, 8]);
    expect(resolved.argumentsPreviewChars).toBe(500);
    expect(DEFAULT_REPEAT_TOOL_REMINDER_CONFIG.exclude).toEqual([
      'todo_write',
      'team_task_update',
      'update_goal',
    ]);
    expect(DEFAULT_REPEAT_TOOL_REMINDER_CONFIG.restartCountAfter).toEqual([
      'wait_agent',
      'job_output',
      'ask_user_question',
    ]);
  });

  it('thresholds 校验：空/非整数/小于2/重复均抛错，乱序自动升序', () => {
    expect(() => validateRepeatToolReminderThresholds([])).toThrow(/must not be empty/);
    expect(() => validateRepeatToolReminderThresholds([3, 1])).toThrow(/integer >= 2/);
    expect(() => validateRepeatToolReminderThresholds([3, 2.5])).toThrow(/integer >= 2/);
    expect(() => validateRepeatToolReminderThresholds([3, 3])).toThrow(/duplicates/);
    expect(validateRepeatToolReminderThresholds([8, 3, 5])).toEqual([3, 5, 8]);
  });

  it('argumentsPreviewChars 校验：非正整数抛错', () => {
    expect(() => resolveRepeatToolReminderConfig({ argumentsPreviewChars: 0 })).toThrow(
      /argumentsPreviewChars/,
    );
    expect(() => resolveRepeatToolReminderConfig({ argumentsPreviewChars: 1.5 })).toThrow(
      /argumentsPreviewChars/,
    );
  });

  it('通配模式转锚定正则：* 匹配任意串，其余元字符按字面量', () => {
    const pattern = wildcardToAnchoredRegExp('mcp__a*');
    expect(pattern.test('mcp__a')).toBe(true);
    expect(pattern.test('mcp__a__tool')).toBe(true);
    expect(pattern.test('x_mcp__a__tool')).toBe(false);
    const literal = wildcardToAnchoredRegExp('read.file');
    expect(literal.test('read.file')).toBe(true);
    expect(literal.test('readXfile')).toBe(false);
  });

  it('参数规范化：对象键顺序无关、嵌套数组/对象深排序', () => {
    const a = canonicalizeToolArguments({ b: 1, a: { y: 2, x: [{ d: 4, c: 3 }] } });
    const b = canonicalizeToolArguments({ a: { x: [{ c: 3, d: 4 }], y: 2 }, b: 1 });
    expect(a).toBe(b);
    expect(a).toBe('{"a":{"x":[{"c":3,"d":4}],"y":2},"b":1}');
  });

  it('参数预览：超上限头截断并标注省略字符数', () => {
    const canonical = 'x'.repeat(600);
    const preview = previewToolArguments(canonical, 500);
    expect(preview).toBe(`${'x'.repeat(500)}… (+100 more chars)`);
    expect(previewToolArguments('short', 500)).toBe('short');
  });

  it('参数预览按 Unicode code point 截断，不拆散代理对', () => {
    const canonical = '😀'.repeat(5);
    expect(previewToolArguments(canonical, 2)).toBe('😀😀… (+3 more chars)');
  });

  it('详细提醒包含约定字段与参数预览', () => {
    const text = buildDetailedRepeatToolReminder('read', 5, '{"path":"a.ts"}');
    expect(text).toContain('Repeated tool call detected:');
    expect(text).toContain('- tool: read');
    expect(text).toContain('- consecutive_calls: 5');
    expect(text).toContain('- arguments: {"path":"a.ts"}');
  });
});

describe('repeatToolReminderCore 链状态机', () => {
  it('同一调用达到 3 次触发温和提醒，5/8 次触发详细提醒（仅命中阈值时产出）', () => {
    const detector = createRepeatToolReminderDetector();
    expect(detector.observe(call('read', { path: 'a.ts' }))).toBeNull();
    expect(detector.observe(call('read', { path: 'a.ts' }))).toBeNull();
    const third = detector.observe(call('read', { path: 'a.ts' }));
    expect(third).toMatchObject({ count: 3, kind: 'gentle', text: GENTLE_REPEAT_TOOL_REMINDER });
    expect(detector.observe(call('read', { path: 'a.ts' }))).toBeNull();
    const fifth = detector.observe(call('read', { path: 'a.ts' }));
    expect(fifth).toMatchObject({ count: 5, kind: 'detailed' });
    expect(fifth!.text).toContain('- tool: read');
    expect(fifth!.text).toContain('- consecutive_calls: 5');
    expect(fifth!.text).toContain('- arguments: {"path":"a.ts"}');
    expect(detector.observe(call('read', { path: 'a.ts' }))).toBeNull();
    expect(detector.observe(call('read', { path: 'a.ts' }))).toBeNull();
    const eighth = detector.observe(call('read', { path: 'a.ts' }));
    expect(eighth).toMatchObject({ count: 8, kind: 'detailed' });
  });

  it('参数键序不同视为同一调用（canonical 键序无关）', () => {
    const detector = createRepeatToolReminderDetector({ thresholds: [2] });
    expect(detector.observe(call('edit', { a: 1, b: 2 }))).toBeNull();
    expect(detector.observe(call('edit', { b: 2, a: 1 }))).toMatchObject({ count: 2 });
  });

  it('参数或工具名变化时重置链为 1', () => {
    const detector = createRepeatToolReminderDetector({ thresholds: [3] });
    detector.observe(call('read', { path: 'a.ts' }));
    detector.observe(call('read', { path: 'a.ts' }));
    expect(detector.observe(call('read', { path: 'b.ts' }))).toBeNull();
    expect(detector.snapshot()).toEqual({
      key: JSON.stringify(['read', '{"path":"b.ts"}']),
      count: 1,
    });
    expect(detector.observe(call('grep', { path: 'b.ts' }))).toBeNull();
    expect(detector.observe(call('grep', { path: 'b.ts' }))).toBeNull();
    expect(detector.observe(call('grep', { path: 'b.ts' }))).toMatchObject({ count: 3 });
  });

  it('默认排除 todo_write/team_task_update/update_goal：透明跳过且不打断现有链', () => {
    const detector = createRepeatToolReminderDetector({ thresholds: [2] });
    expect(detector.observe(call('read', { path: 'a.ts' }))).toBeNull();
    expect(detector.observe(call('todo_write', { todos: [] }))).toBeNull();
    expect(detector.observe(call('team_task_update', { id: '1' }))).toBeNull();
    expect(detector.observe(call('update_goal', { status: 'done' }))).toBeNull();
    expect(detector.observe(call('read', { path: 'a.ts' }))).toMatchObject({ count: 2 });
  });

  it('等待类工具成功调用清空链，不参与计数', () => {
    const detector = createRepeatToolReminderDetector({ thresholds: [2] });
    detector.observe(call('read', { path: 'a.ts' }));
    expect(detector.observe(call('wait_agent', { id: 'job-1' }, true))).toBeNull();
    expect(detector.snapshot()).toBeNull();
    expect(detector.observe(call('read', { path: 'a.ts' }))).toBeNull();
    detector.observe(call('job_output', { jobId: '1' }, true));
    expect(detector.snapshot()).toBeNull();
    detector.observe(call('read', { path: 'a.ts' }));
    detector.observe(call('ask_user_question', { question: 'x' }, true));
    expect(detector.snapshot()).toBeNull();
  });

  it('等待类工具失败调用照常计数（即使被排除也按 tracked 规则处理）', () => {
    const detector = createRepeatToolReminderDetector({ thresholds: [2] });
    expect(detector.observe(call('wait_agent', { id: 'j' }, false))).toBeNull();
    expect(detector.observe(call('wait_agent', { id: 'j' }, false))).toMatchObject({ count: 2 });
  });

  it('普通失败调用照常计数（同参数连续失败同样触发提醒）', () => {
    const detector = createRepeatToolReminderDetector({ thresholds: [2, 3] });
    expect(detector.observe(call('run_command', { command: 'pnpm test' }, false))).toBeNull();
    expect(detector.observe(call('run_command', { command: 'pnpm test' }, false))).toMatchObject({
      count: 2,
      kind: 'gentle',
    });
    expect(detector.observe(call('run_command', { command: 'pnpm test' }, false))).toMatchObject({
      count: 3,
      kind: 'detailed',
    });
  });

  it('include/exclude 支持通配模式：include 非空时仅跟踪命中工具', () => {
    const detector = createRepeatToolReminderDetector({
      thresholds: [2],
      include: ['mcp__*'],
      exclude: ['mcp__safe__*'],
    });
    expect(detector.observe(call('read', { path: 'a' }))).toBeNull();
    expect(detector.snapshot()).toBeNull();
    expect(detector.observe(call('mcp__a__x', { q: 1 }))).toBeNull();
    expect(detector.observe(call('mcp__a__x', { q: 1 }))).toMatchObject({ count: 2 });
    // exclude 透明：不计数也不重置
    detector.reset();
    detector.observe(call('mcp__a__x', { q: 1 }));
    expect(detector.observe(call('mcp__safe__y', { q: 1 }))).toBeNull();
    expect(detector.snapshot()?.count).toBe(1);
  });

  it('详细提醒参数预览受 argumentsPreviewChars 限制，但检测仍按完整参数比较', () => {
    const detector = createRepeatToolReminderDetector({
      thresholds: [2, 3],
      argumentsPreviewChars: 10,
    });
    const big = { payload: 'z'.repeat(100) };
    detector.observe(call('write', big));
    detector.observe(call('write', big));
    const hit = detector.observe(call('write', big));
    expect(hit).toMatchObject({ count: 3, kind: 'detailed' });
    const canonical = canonicalizeToolArguments(big);
    expect(hit!.text).toContain(`- arguments: ${canonical.slice(0, 10)}… (+${canonical.length - 10} more chars)`);
  });

  it('reset 清空调用链（用户输入后重新计数）', () => {
    const detector = createRepeatToolReminderDetector({ thresholds: [2] });
    detector.observe(call('read', { path: 'a' }));
    detector.reset();
    expect(detector.snapshot()).toBeNull();
    expect(detector.observe(call('read', { path: 'a' }))).toBeNull();
    expect(detector.observe(call('read', { path: 'a' }))).toMatchObject({ count: 2 });
  });
});
