/**
 * @jest-environment node
 */
// info M8 验收：advisor 隔离、记忆 global 开关、PR 审查目标与无凭证泄露
import { resolveScopedAdvisorEntries } from '../advisors/advisorScopeCore';
import { resolveMemoryWriteScope } from '../memory/memoryGlobalScopeCore';
import {
  formatRecallErrorText,
  RecallFailureNoticeGate,
  sanitizeRecallErrorText,
} from '../memory/recallFailureNoticeCore';
import {
  buildRepositoryInstruction,
  parseReviewTargetArgs,
} from '../review/reviewTargetCore';

describe('M8 advisor 主轮/子代理隔离', () => {
  /** 名册条目 */
  const entries = [
    { name: 'main-only', sessionScope: 'main' as const },
    { name: 'sub-only', sessionScope: 'subagent' as const },
    { name: 'both' },
  ];

  it('主轮只取 main 与通用条目', () => {
    expect(
      resolveScopedAdvisorEntries(entries, { sessionKind: 'main' }).map((entry) => entry.name),
    ).toEqual(['main-only', 'both']);
  });

  it('子代理只取 subagent 与通用条目，不串主轮', () => {
    expect(
      resolveScopedAdvisorEntries(entries, { sessionKind: 'subagent' }).map((entry) => entry.name),
    ).toEqual(['sub-only', 'both']);
  });

  it('作用域优先级从具体到宽泛，同名只留最高优先级', () => {
    const scoped = [
      { name: 'reviewer', scope: 'global' as const },
      { name: 'reviewer', scope: 'workspace' as const, scopeKeys: ['D:/repo'] },
      { name: 'session-only', scope: 'session' as const },
    ];
    const resolved = resolveScopedAdvisorEntries(scoped, {
      workspaceRoot: 'D:/repo',
      threadId: 'thread-1',
      sessionKind: 'main',
    });
    expect(resolved).toHaveLength(2);
    expect(resolved[0]).toMatchObject({ name: 'session-only' });
    expect(resolved[1]).toMatchObject({ name: 'reviewer', scope: 'workspace' });
  });
});

describe('M8 记忆 global 写入开关', () => {
  it('默认只允许 project 作用域', () => {
    expect(resolveMemoryWriteScope({ settings: {} })).toEqual({ ok: true, scope: 'project' });
  });

  it('缺少全局落点时拒收 global', () => {
    expect(
      resolveMemoryWriteScope({
        settings: { memory: { backend: 'mnemopi', mnemopiScoping: 'per-project' } },
        requested: 'global',
      }),
    ).toEqual({ ok: false, error: 'global-scope-unavailable' });
  });

  it('具备全局落点但开关关闭时拒收', () => {
    expect(
      resolveMemoryWriteScope({
        settings: { memory: { backend: 'mnemopi', mnemopiScoping: 'global' } },
        requested: 'global',
      }),
    ).toEqual({ ok: false, error: 'global-scope-disabled' });
  });

  it('显式打开开关后才允许 global', () => {
    expect(
      resolveMemoryWriteScope({
        settings: {
          memory: { backend: 'mnemopi', mnemopiScoping: 'global', globalScope: true },
        },
        requested: 'global',
      }),
    ).toEqual({ ok: true, scope: 'global' });
  });
});

describe('M8 PR 审查目标', () => {
  it('解析 PR 地址与补充重点', () => {
    const target = parseReviewTargetArgs(['https://github.com/acme/repo/pull/42', '关注并发']);
    expect(target.pr).toMatchObject({ repo: 'acme/repo', number: 42 });
    expect(target.focus).toBe('关注并发');
  });

  it('PR 指令声明只读临时 checkout 与路径基准', () => {
    const target = parseReviewTargetArgs(['acme/repo#7']);
    const instruction = buildRepositoryInstruction({
      root: '/tmp/review-acme-7',
      ...(target.pr ? { pr: target.pr } : {}),
    });
    expect(instruction).toContain('PR acme/repo#7');
    expect(instruction).toContain('/tmp/review-acme-7');
    expect(instruction).toContain('禁止修改');
  });
});

describe('M8 记忆召回告警无凭证泄露', () => {
  /** 含凭据的失败文本 */
  const raw =
    'request failed Authorization: Bearer sk-abcdefghijklmnopqrstuvwxyz password=hunter2 ' +
    'x'.repeat(400);

  it('脱敏并截断，提示中不出现原始凭据', () => {
    const text = formatRecallErrorText(new Error(raw));
    expect(text).not.toContain('sk-abcdefghijklmnopqrstuvwxyz');
    expect(text).not.toContain('hunter2');
    expect(text.length).toBeLessThanOrEqual(200);
    expect(sanitizeRecallErrorText('a\u0000b\nc')).toBe('a b c');
  });

  it('连续相同失败在冷却窗口内只提示一次', () => {
    const gate = new RecallFailureNoticeGate({ cooldownMs: 60_000 });
    const message = formatRecallErrorText(new Error(raw));
    expect(gate.shouldNotify(message, 1_000)).toBe(true);
    expect(gate.shouldNotify(message, 2_000)).toBe(false);
    expect(gate.shouldNotify('另一条失败', 3_000)).toBe(true);
  });
});
