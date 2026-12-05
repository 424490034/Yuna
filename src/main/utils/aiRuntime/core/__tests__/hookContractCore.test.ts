/**
 * @jest-environment node
 */
// info 钩子稳定结果契约测试：ok/block/override/error/timeout 与执行顺序、短路、注入语义
import {
  classifyHookResult,
  DEFAULT_HOOK_TIMEOUT_MS,
  dropMalformedContextMessages,
  formatHookFailureReason,
  mergeToolResultPatches,
  runHooks,
  type HookDefinition,
  type HookHandler,
  type HookKind,
} from '../hookContractCore';

/** 构造钩子定义 */
function hook(
  name: string,
  kind: HookKind,
  handler: HookHandler,
  timeoutMs?: number,
): HookDefinition {
  return { name, kind, handler, ...(timeoutMs === undefined ? {} : { timeoutMs }) };
}

describe('钩子稳定结果契约', () => {
  it('ok：无返回值视为继续，不阻断也不替换', async () => {
    const result = await runHooks('pre-tool', [hook('noop', 'pre-tool', () => undefined)], {
      toolName: 'write',
      input: { path: 'a' },
    });
    expect(result.status).toBe('ok');
    expect(result.allowed).toBe(true);
    expect(result.input).toEqual({ path: 'a' });
    expect(result.outcomes[0].status).toBe('ok');
  });

  it('block：短路后续钩子并记录阻断原因', async () => {
    let afterCalled = false;
    const deny = hook('deny', 'pre-tool', () => ({ block: true, reason: '禁止写生产配置' }));
    const after = hook('after', 'pre-tool', () => {
      afterCalled = true;
    });
    const result = await runHooks('pre-tool', [deny, after], { toolName: 'write' });
    expect(result.status).toBe('block');
    expect(result.allowed).toBe(false);
    expect(result.blockedBy).toBe('deny');
    expect(result.reason).toBe('禁止写生产配置');
    expect(afterCalled).toBe(false);
    expect(result.outcomes).toHaveLength(1);
  });

  it('override：前置钩子替换入参，后置替换生效者胜出', async () => {
    const first = hook('first', 'pre-tool', () => ({ input: { path: 'b' } }));
    const second = hook('second', 'pre-tool', () => ({ input: { path: 'c' } }));
    const result = await runHooks('pre-tool', [first, second], { input: { path: 'a' } });
    expect(result.status).toBe('override');
    expect(result.allowed).toBe(true);
    expect(result.input).toEqual({ path: 'c' });
  });

  it('override：后置钩子替换工具结果内容', async () => {
    const replace = hook('replace', 'post-tool', () => ({ content: '替换后的结果' }));
    const result = await runHooks('post-tool', [replace], { result: '原始结果' });
    expect(result.status).toBe('override');
    expect(result.content).toBe('替换后的结果');
  });

  it('override：替换结果时保留原始内容引用', async () => {
    const original = { content: '原始结果', details: { lines: 3 } };
    const replace = hook('replace', 'post-tool', () => ({ content: '替换后的结果' }));
    const result = await runHooks('post-tool', [replace], { result: original });
    expect(result.content).toBe('替换后的结果');
    expect(result.originalContent).toBe(original);
  });

  it('显式 ok：即使携带 input/content 也不升级为替换', async () => {
    const pre = hook('declared-ok', 'pre-tool', () => ({
      status: 'ok',
      input: { path: '被忽略' },
    }));
    const preResult = await runHooks('pre-tool', [pre], { input: { path: 'a' } });
    expect(preResult.status).toBe('ok');
    expect(preResult.input).toEqual({ path: 'a' });
    expect(preResult.outcomes[0].status).toBe('ok');

    const post = hook('declared-ok', 'post-tool', () => ({
      status: 'ok',
      content: '被忽略',
    }));
    const postResult = await runHooks('post-tool', [post], { result: '原始结果' });
    expect(postResult.status).toBe('ok');
    expect(postResult.content).toBe('原始结果');
    expect(postResult.outcomes[0].status).toBe('ok');
  });

  it('显式 override 与字段推导分别维持替换语义', async () => {
    expect(classifyHookResult({ status: 'ok', input: { path: 'b' } })).toBe('ok');
    expect(classifyHookResult({ status: 'ok', content: 'x' })).toBe('ok');
    expect(classifyHookResult({ status: 'override', input: { path: 'b' } })).toBe('override');
    expect(classifyHookResult({ input: { path: 'b' } })).toBe('override');
    expect(classifyHookResult({ content: 'x' })).toBe('override');
    expect(classifyHookResult({ status: 'block' })).toBe('block');
  });

  it('注入：附加上下文按注册顺序去重累积', async () => {
    const first = hook('first', 'pre-tool', () => ({ additionalContext: '规则一' }));
    const second = hook('second', 'pre-tool', () => ({ additionalContext: '规则一' }));
    const third = hook('third', 'pre-tool', () => ({ additionalContext: '规则二' }));
    const result = await runHooks('pre-tool', [first, second, third], {});
    expect(result.status).toBe('ok');
    expect(result.additionalContext).toEqual(['规则一', '规则二']);
  });

  it('阻断时丢弃已收集的附加上下文', async () => {
    const inject = hook('inject', 'pre-tool', () => ({ additionalContext: '不应下发' }));
    const deny = hook('deny', 'pre-tool', () => ({ status: 'block', reason: '拒绝' }));
    const result = await runHooks('pre-tool', [inject, deny], {});
    expect(result.status).toBe('block');
    expect(result.additionalContext).toEqual([]);
  });

  it('异常：记录 error 且不阻断主流程', async () => {
    const boom = hook('boom', 'pre-tool', () => {
      throw new Error('钩子炸了');
    });
    const after = hook('after', 'pre-tool', () => ({ input: { path: 'b' } }));
    const result = await runHooks('pre-tool', [boom, after], { input: { path: 'a' } });
    expect(result.status).toBe('error');
    expect(result.allowed).toBe(true);
    expect(result.errors[0]).toMatchObject({ name: 'boom', kind: 'error' });
    expect(result.input).toEqual({ path: 'b' });
  });

  it('超时：记录 timeout 且不阻断主流程，后续钩子继续执行', async () => {
    const slow = hook('slow', 'pre-tool', () => new Promise(() => undefined), 10);
    const after = hook('after', 'pre-tool', () => ({ input: { path: 'b' } }));
    const result = await runHooks('pre-tool', [slow, after], { input: { path: 'a' } });
    expect(result.status).toBe('timeout');
    expect(result.allowed).toBe(true);
    expect(result.errors[0]).toMatchObject({ name: 'slow', kind: 'timeout' });
    expect(result.input).toEqual({ path: 'b' });
  });

  it('按注册顺序执行且跳过非目标类型', async () => {
    const calls: string[] = [];
    const pre = hook('pre', 'pre-tool', () => {
      calls.push('pre');
    });
    const post = hook('post', 'post-tool', () => {
      calls.push('post');
    });
    const result = await runHooks('pre-tool', [pre, post], {});
    expect(calls).toEqual(['pre']);
    expect(result.outcomes.map((item) => item.name)).toEqual(['pre']);
  });

  it('默认超时为正数，超时与异常都不把 allowed 置为 false', async () => {
    expect(DEFAULT_HOOK_TIMEOUT_MS).toBeGreaterThan(0);
    const result = await runHooks('post-tool', [hook('boom', 'post-tool', () => {
      throw new Error('失败');
    })], {});
    expect(result.allowed).toBe(true);
  });

  it('details/isError 单独出现也归类为替换', () => {
    expect(classifyHookResult({ details: { lines: 1 } })).toBe('override');
    expect(classifyHookResult({ isError: true })).toBe('override');
    expect(classifyHookResult({ status: 'ok', details: { lines: 1 } })).toBe('ok');
  });
});

describe('前置钩子失败原因', () => {
  it('区分异常与超时并保留钩子名与说明', () => {
    expect(
      formatHookFailureReason([
        { name: 'guard', message: 'boom', kind: 'error' },
        { name: 'slow', message: '执行超时（10ms）', kind: 'timeout' },
      ]),
    ).toBe('前置钩子执行失败：guard（异常：boom）；slow（超时：执行超时（10ms））');
  });

  it('说明为空时回落到未知错误', () => {
    expect(formatHookFailureReason([{ name: 'guard', message: '', kind: 'error' }])).toBe(
      '前置钩子执行失败：guard（异常：未知错误）',
    );
  });
});

describe('上下文消息清洗', () => {
  it('丢弃非法消息并逐条告警，合法消息顺序不变', () => {
    const first = { role: 'system', content: '规则' };
    const second = { role: 'user', content: [{ type: 'text', text: '你好' }] };
    const dropped: Array<{ index: number; reason: string }> = [];
    const kept = dropMalformedContextMessages(
      [
        first,
        null,
        { role: 'unknown', content: '非法角色' },
        { role: 'assistant', content: '   ' },
        second,
        '非对象',
      ],
      (_message, data) => {
        dropped.push({
          index: Number(data?.index),
          reason: String(data?.reason),
        });
      },
    );
    expect(kept).toEqual([first, second]);
    expect(dropped).toEqual([
      { index: 1, reason: '消息不是对象' },
      { index: 2, reason: '角色非法' },
      { index: 3, reason: '内容为空' },
      { index: 5, reason: '消息不是对象' },
    ]);
  });

  it('全部合法时原样返回且不告警', () => {
    const warn = jest.fn();
    const messages = [
      { role: 'system', content: '规则' },
      { role: 'tool', content: [{ type: 'text', text: '结果' }] },
    ];
    expect(dropMalformedContextMessages(messages, warn)).toEqual(messages);
    expect(warn).not.toHaveBeenCalled();
  });
});

describe('工具结果补丁合并', () => {
  it('content 覆盖、details 对象浅合并', () => {
    const original = { content: '旧内容', details: { lines: 3 } };
    const merged = mergeToolResultPatches(original, [
      { content: '新内容', details: { added: true } },
    ]);
    expect(merged).toEqual({ content: '新内容', details: { lines: 3, added: true } });
  });

  it('失败态粘滞：false 不得覆盖 true', () => {
    const original = { content: '失败', details: { code: 1 }, isError: true };
    expect(mergeToolResultPatches(original, { isError: false })).toEqual({
      content: '失败',
      details: { code: 1 },
      isError: true,
    });
    expect(
      mergeToolResultPatches(original, [{ isError: false }, { content: '仍失败' }]),
    ).toEqual({ content: '仍失败', details: { code: 1 }, isError: true });
  });

  it('成功结果可被补丁标记为失败', () => {
    expect(
      mergeToolResultPatches({ content: 'ok', isError: false }, { isError: true }),
    ).toEqual({ content: 'ok', isError: true });
  });

  it('无有效补丁时保持原始结果引用', () => {
    const original = { content: 'ok' };
    expect(mergeToolResultPatches(original, [{}])).toBe(original);
    expect(mergeToolResultPatches('原始结果', {})).toBe('原始结果');
  });

  it('字符串结果按 content 替换', () => {
    expect(mergeToolResultPatches('旧结果', { content: '新结果' })).toBe('新结果');
  });
});
