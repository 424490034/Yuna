/**
 * advisorScopeCore 单测 — 作用域匹配、跨工作区隔离、无作用域回退与优先级。
 */

import {
  buildAdvisorScopeKey,
  isAdvisorScopeApplicable,
  isAdvisorSessionScopeApplicable,
  normalizeAdvisorScopeKeys,
  normalizeAdvisorSessionScope,
  resolveScopedAdvisorEntries,
  resolveScopedAdvisorEntry,
  type AdvisorScopedEntry,
} from '../advisorScopeCore';
import {
  parseAdvisorRoster,
  resolveRosterAdvisorEntries,
  resolveRosterAdvisorEntry,
} from '../advisorRosterCore';

/** 工作区 A */
const workspaceA = 'D:\\code\\proj-a';
/** 工作区 B */
const workspaceB = 'D:\\code\\proj-b';

describe('作用域匹配', () => {
  it('未声明作用域按全局回退，任意上下文均适用', () => {
    const entry: AdvisorScopedEntry = { name: 'base' };
    expect(isAdvisorScopeApplicable(entry, {})).toBe(true);
    expect(isAdvisorScopeApplicable(entry, { workspaceRoot: workspaceA })).toBe(true);
    expect(isAdvisorScopeApplicable(entry, { workspaceRoot: workspaceA, threadId: 't1' })).toBe(true);
  });

  it('工作区层级只匹配对应工作区', () => {
    const entry: AdvisorScopedEntry = { name: 'a', scope: 'workspace', scopeKeys: [workspaceA] };
    expect(isAdvisorScopeApplicable(entry, { workspaceRoot: workspaceA })).toBe(true);
    expect(isAdvisorScopeApplicable(entry, { workspaceRoot: workspaceB })).toBe(false);
  });

  it('会话与任务层级缺少对应上下文时不匹配', () => {
    const sessionEntry: AdvisorScopedEntry = { name: 's', scope: 'session', scopeKeys: ['t1'] };
    const taskEntry: AdvisorScopedEntry = { name: 'k', scope: 'task', scopeKeys: ['k1'] };
    expect(isAdvisorScopeApplicable(sessionEntry, { threadId: 't1' })).toBe(true);
    expect(isAdvisorScopeApplicable(sessionEntry, { threadId: 't2' })).toBe(false);
    expect(isAdvisorScopeApplicable(sessionEntry, {})).toBe(false);
    expect(isAdvisorScopeApplicable(taskEntry, { taskId: 'k1' })).toBe(true);
    expect(isAdvisorScopeApplicable(taskEntry, {})).toBe(false);
  });

  it('工作区键忽略分隔符与盘符大小写', () => {
    const entry: AdvisorScopedEntry = {
      name: 'a',
      scope: 'workspace',
      scopeKeys: ['d:/CODE/PROJ-A/'],
    };
    expect(isAdvisorScopeApplicable(entry, { workspaceRoot: workspaceA })).toBe(true);
    expect(normalizeAdvisorScopeKeys([' d:/Code/proj-a ', 'd:/code/proj-a'])).toEqual([
      'd:/code/proj-a',
    ]);
  });
});

describe('跨工作区隔离', () => {
  it('工作区 A 的条目不会进入工作区 B 的解析结果', () => {
    const entries: AdvisorScopedEntry[] = [
      { name: 'a', scope: 'workspace', scopeKeys: [workspaceA] },
      { name: 'b' },
    ];
    expect(resolveScopedAdvisorEntries(entries, { workspaceRoot: workspaceA }).map((item) => item.name)).toEqual([
      'a',
      'b',
    ]);
    expect(resolveScopedAdvisorEntries(entries, { workspaceRoot: workspaceB }).map((item) => item.name)).toEqual([
      'b',
    ]);
  });

  it('守卫键按工作区、会话、任务分别隔离', () => {
    const keyA = buildAdvisorScopeKey({ workspaceRoot: workspaceA, threadId: 't1' });
    const keyB = buildAdvisorScopeKey({ workspaceRoot: workspaceB, threadId: 't1' });
    const keyTask = buildAdvisorScopeKey({ workspaceRoot: workspaceA, threadId: 't1', taskId: 'k1' });
    expect(keyA).not.toBe(keyB);
    expect(keyTask).not.toBe(keyA);
    expect(buildAdvisorScopeKey({})).toBe('');
  });
});

describe('无作用域回退', () => {
  it('仅有全局条目时任意上下文均命中', () => {
    const entries: AdvisorScopedEntry[] = [{ name: 'global' }];
    expect(resolveScopedAdvisorEntries(entries, { workspaceRoot: workspaceB })).toHaveLength(1);
    expect(resolveScopedAdvisorEntry(entries, 'global', { workspaceRoot: workspaceB })?.name).toBe(
      'global',
    );
  });

  it('同名全局条目在无更具体作用域时生效', () => {
    const entries: AdvisorScopedEntry[] = [
      { name: 'reviewer' },
      { name: 'reviewer', scope: 'workspace', scopeKeys: [workspaceA] },
    ];
    expect(resolveScopedAdvisorEntry(entries, 'reviewer', { workspaceRoot: workspaceB })?.scope).toBeUndefined();
  });
});

describe('作用域优先级', () => {
  it('任务 > 会话 > 工作区 > 全局', () => {
    const entries: AdvisorScopedEntry[] = [
      { name: 'reviewer' },
      { name: 'reviewer', scope: 'workspace', scopeKeys: [workspaceA] },
      { name: 'reviewer', scope: 'session', scopeKeys: ['t1'] },
      { name: 'reviewer', scope: 'task', scopeKeys: ['k1'] },
    ];
    const fullContext = { workspaceRoot: workspaceA, threadId: 't1', taskId: 'k1' };
    expect(resolveScopedAdvisorEntries(entries, fullContext)).toHaveLength(1);
    expect(resolveScopedAdvisorEntry(entries, 'reviewer', fullContext)?.scope).toBe('task');
    expect(
      resolveScopedAdvisorEntry(entries, 'reviewer', { workspaceRoot: workspaceA, threadId: 't1' })?.scope,
    ).toBe('session');
    expect(resolveScopedAdvisorEntry(entries, 'reviewer', { workspaceRoot: workspaceA })?.scope).toBe(
      'workspace',
    );
    expect(resolveScopedAdvisorEntry(entries, 'reviewer', { workspaceRoot: workspaceB })?.scope).toBeUndefined();
  });

  it('同优先级同名条目保留先出现者', () => {
    type Marked = AdvisorScopedEntry & { marker: string };
    const entries: Marked[] = [
      { name: 'reviewer', scope: 'workspace', scopeKeys: [workspaceA], marker: 'first' },
      { name: 'reviewer', scope: 'workspace', scopeKeys: [workspaceA], marker: 'second' },
    ];
    const [resolved] = resolveScopedAdvisorEntries(entries, { workspaceRoot: workspaceA });
    expect(resolved.marker).toBe('first');
  });
});

describe('名册作用域解析', () => {
  it('解析 scope 与 scopeKeys 字段', () => {
    const roster = parseAdvisorRoster(`
advisors:
  - name: reviewer
    scope: workspace
    scopeKeys: [d:/code/proj-a]
  - name: loose
`);
    expect(roster.advisors[0]).toMatchObject({
      name: 'reviewer',
      scope: 'workspace',
      scopeKeys: ['d:/code/proj-a'],
    });
    expect(roster.advisors[1].scope).toBeUndefined();
  });

  it('同名不同作用域条目并存并按上下文收敛', () => {
    const roster = parseAdvisorRoster(`
advisors:
  - name: reviewer
    model: base
  - name: reviewer
    model: scoped
    scope: workspace
    scopeKeys: [d:/code/proj-a]
`);
    expect(roster.advisors).toHaveLength(2);
    expect(resolveRosterAdvisorEntry(roster, 'reviewer', { workspaceRoot: workspaceA })?.model).toBe(
      'scoped',
    );
    expect(resolveRosterAdvisorEntry(roster, 'reviewer', { workspaceRoot: workspaceB })?.model).toBe(
      'base',
    );
    expect(resolveRosterAdvisorEntries(roster, { workspaceRoot: workspaceB })).toHaveLength(1);
  });

  it('未声明作用域条目保持既有字段形状', () => {
    const roster = parseAdvisorRoster('advisors:\n  - name: plain\n');
    expect(roster.advisors[0]).toEqual({
      name: 'plain',
      model: '',
      tools: [],
      reviewMode: '',
      reviewInterval: null,
      instructions: '',
    });
  });

  it('非法作用域层级按未声明处理', () => {
    const roster = parseAdvisorRoster('advisors:\n  - name: odd\n    scope: everywhere\n');
    expect(roster.advisors[0].scope).toBeUndefined();
  });
});

describe('会话类型作用域', () => {
  it('归一 main/subagent/all，非法值返回 null', () => {
    expect(normalizeAdvisorSessionScope('main')).toBe('main');
    expect(normalizeAdvisorSessionScope(' SUBAGENT ')).toBe('subagent');
    expect(normalizeAdvisorSessionScope('all')).toBe('all');
    expect(normalizeAdvisorSessionScope('workspace')).toBeNull();
    expect(normalizeAdvisorSessionScope(undefined)).toBeNull();
  });

  it('缺省或 all 对主轮与子代理均生效', () => {
    expect(isAdvisorSessionScopeApplicable(undefined, 'main')).toBe(true);
    expect(isAdvisorSessionScopeApplicable(undefined, 'subagent')).toBe(true);
    expect(isAdvisorSessionScopeApplicable('all', 'main')).toBe(true);
    expect(isAdvisorSessionScopeApplicable('all', 'subagent')).toBe(true);
  });

  it('main/subagent 只匹配对应会话类型', () => {
    expect(isAdvisorSessionScopeApplicable('main', 'main')).toBe(true);
    expect(isAdvisorSessionScopeApplicable('main', 'subagent')).toBe(false);
    expect(isAdvisorSessionScopeApplicable('subagent', 'subagent')).toBe(true);
    expect(isAdvisorSessionScopeApplicable('subagent', 'main')).toBe(false);
  });

  it('作用域收敛时按会话类型过滤条目', () => {
    const entries: AdvisorScopedEntry[] = [
      { name: 'main-only', sessionScope: 'main' },
      { name: 'sub-only', sessionScope: 'subagent' },
      { name: 'everywhere', sessionScope: 'all' },
      { name: 'default' },
    ];
    expect(
      resolveScopedAdvisorEntries(entries, { sessionKind: 'main' }).map((entry) => entry.name),
    ).toEqual(['main-only', 'everywhere', 'default']);
    expect(
      resolveScopedAdvisorEntries(entries, { sessionKind: 'subagent' }).map((entry) => entry.name),
    ).toEqual(['sub-only', 'everywhere', 'default']);
  });

  it('名册 scope 字段兼容 main/subagent，sessionScope 显式优先', () => {
    const roster = parseAdvisorRoster(`
advisors:
  - name: main-only
    scope: main
  - name: sub-only
    sessionScope: subagent
  - name: both
    scope: main
    sessionScope: all
`);
    expect(roster.advisors[0].sessionScope).toBe('main');
    expect(roster.advisors[0].scope).toBeUndefined();
    expect(roster.advisors[1].sessionScope).toBe('subagent');
    expect(roster.advisors[2].sessionScope).toBe('all');
    expect(roster.advisors[2].scope).toBeUndefined();
  });

  it('会话作用域仍可与工作区作用域叠加', () => {
    const roster = parseAdvisorRoster(`
advisors:
  - name: reviewer
    sessionScope: subagent
    scope: workspace
    scopeKeys: [d:/code/proj-a]
`);
    const entry = roster.advisors[0];
    expect(entry.sessionScope).toBe('subagent');
    expect(entry.scope).toBe('workspace');
    expect(
      resolveRosterAdvisorEntry(roster, 'reviewer', {
        workspaceRoot: workspaceA,
        sessionKind: 'main',
      }),
    ).toBeNull();
    expect(
      resolveRosterAdvisorEntry(roster, 'reviewer', {
        workspaceRoot: workspaceA,
        sessionKind: 'subagent',
      })?.name,
    ).toBe('reviewer');
  });
});
