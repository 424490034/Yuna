/**
 * 工具会话状态隔离与子代理复活竞态单测。
 *
 * 覆盖：主轮/子代理/advisor 作用域解析与执行期作用域覆盖；已读登记、原生读结果缓存、
 * 重读计数、hashline 快照、冲突登记的作用域隔离与回收；子代理复活并发去重。
 */

import type { ToolSet } from 'ai';

import { getConflictHistory } from '../ideConflictHistoryCore';
import {
  getCachedNativeReadResult,
  hasSeenCurrentVersion,
  markFileSeen,
  nativeReadResultKey,
  setCachedNativeReadResult,
} from '../ideReadFileCache';
import { READ_LOOP_NOTICE, READ_LOOP_THRESHOLD, getReadLoopTrackerForScope } from '../readLoopGuardCore';
import type { SubagentInitRecord } from '../subagentInitCore';
import { reviveSubagentWithDeps } from '../subagentReviveService';
import {
  ambientToolConversationScopeKey,
  bindToolSetConversationScope,
  createAdvisorSessionId,
  resolveToolConversationScopeKey,
  runInToolConversationScope,
  toolConversationScopeThreadId,
} from '../toolConversationScopeCore';
import { disposeToolConversationScope } from '../toolConversationStateCore';
import { editStoreBucket, editStoreFor, registerEditSnapshot } from '../tools/editIntegration';

/** 主轮作用域键 */
const MAIN_SCOPE = resolveToolConversationScopeKey({ threadId: 'thread-iso' });
/** 子代理作用域键（同线程不同代理） */
const SUBAGENT_SCOPE = resolveToolConversationScopeKey({ threadId: 'thread-iso', agentId: 'ta-iso' });
/** advisor 作用域键（同线程独立会话） */
const ADVISOR_SCOPE = resolveToolConversationScopeKey({
  threadId: 'thread-iso',
  agentId: 'advisor:thread-iso:1',
});
/** 文件指纹 */
const STAT = { mtimeMs: 100, size: 42 };

/** 可执行工具最小形状 */
interface ExecutableTool {
  execute: (input: unknown, options: unknown) => Promise<unknown>;
}

/** 构造单工具集（捕获执行期环境作用域） */
function createScopeProbeToolSet(): ToolSet {
  const probe = {
    execute: async (): Promise<{ scope: string | undefined }> => ({
      scope: ambientToolConversationScopeKey(),
    }),
  };
  return { probe } as unknown as ToolSet;
}

/** 构造初始记录 */
function makeRecord(overrides: Partial<SubagentInitRecord> = {}): SubagentInitRecord {
  return {
    version: 1,
    threadId: 'thread-revive',
    agentId: 'ta-revive',
    createdAt: 1,
    updatedAt: 1,
    status: 'running',
    task: '继续整理仓库',
    workspaceRoot: '/ws',
    ...overrides,
  };
}

/** 在指定作用域内执行同步断言 */
function inScope<T>(scopeKey: string, fn: () => T): Promise<T> {
  return runInToolConversationScope(scopeKey, async () => fn());
}

describe('工具会话作用域解析', () => {
  it('主轮/子代理/advisor 作用域互不相同且归属同一线程', () => {
    expect(MAIN_SCOPE).not.toBe(SUBAGENT_SCOPE);
    expect(SUBAGENT_SCOPE).not.toBe(ADVISOR_SCOPE);
    expect(toolConversationScopeThreadId(MAIN_SCOPE)).toBe('thread-iso');
    expect(toolConversationScopeThreadId(ADVISOR_SCOPE)).toBe('thread-iso');
  });

  it('同一毫秒创建多次 advisor 会话仍保持唯一，避免状态串扰', () => {
    const now = 1700000000000;
    const first = createAdvisorSessionId('thread-iso', now);
    const second = createAdvisorSessionId('thread-iso', now);
    expect(first).not.toBe(second);
    expect(first.startsWith('advisor:thread-iso:')).toBe(true);
    expect(
      toolConversationScopeThreadId(
        resolveToolConversationScopeKey({ threadId: 'thread-iso', agentId: first }),
      ),
    ).toBe('thread-iso');
  });

  it('主轮工具集允许外层 advisor 作用域覆盖', async () => {
    const scoped = bindToolSetConversationScope(createScopeProbeToolSet(), MAIN_SCOPE);
    const probe = scoped.probe as unknown as ExecutableTool;
    expect(await probe.execute({}, {})).toEqual({ scope: MAIN_SCOPE });
    expect(await runInToolConversationScope(ADVISOR_SCOPE, async () => await probe.execute({}, {}))).toEqual({
      scope: ADVISOR_SCOPE,
    });
    expect(ambientToolConversationScopeKey()).toBeUndefined();
  });

  it('子代理工具集固定自身作用域，不被父级执行链作用域污染', async () => {
    const scoped = bindToolSetConversationScope(createScopeProbeToolSet(), SUBAGENT_SCOPE);
    const probe = scoped.probe as unknown as ExecutableTool;
    expect(await runInToolConversationScope(MAIN_SCOPE, async () => await probe.execute({}, {}))).toEqual({
      scope: SUBAGENT_SCOPE,
    });
  });
});

describe('工具会话状态隔离', () => {
  it('已读版本登记按作用域隔离', async () => {
    const abs = '/iso/seen.ts';
    await inScope(MAIN_SCOPE, () => {
      markFileSeen(abs, STAT);
      expect(hasSeenCurrentVersion(abs, STAT)).toBe(true);
    });
    await inScope(SUBAGENT_SCOPE, () => expect(hasSeenCurrentVersion(abs, STAT)).toBe(false));
  });

  it('原生读结果缓存按作用域隔离', async () => {
    const abs = '/iso/native.ts';
    const mainKey = await inScope(MAIN_SCOPE, () =>
      nativeReadResultKey('thread-iso', abs, 'native.ts', STAT),
    );
    const subKey = await inScope(SUBAGENT_SCOPE, () =>
      nativeReadResultKey('thread-iso', abs, 'native.ts', STAT),
    );
    expect(mainKey).not.toBe(subKey);
    await inScope(MAIN_SCOPE, () => setCachedNativeReadResult(mainKey, 'thread-iso', abs, 'native.ts', STAT, 'main-text'));
    await inScope(SUBAGENT_SCOPE, () => expect(getCachedNativeReadResult(subKey)).toBeUndefined());
    await inScope(MAIN_SCOPE, () => expect(getCachedNativeReadResult(mainKey)).toBe('main-text'));
  });

  it('重读计数按作用域隔离（advisor 不会继承主轮已读次数）', () => {
    const mainTracker = getReadLoopTrackerForScope(MAIN_SCOPE);
    const subTracker = getReadLoopTrackerForScope(SUBAGENT_SCOPE);
    let mainNotice: string | null = null;
    for (let index = 0; index < READ_LOOP_THRESHOLD; index += 1) {
      mainNotice = mainTracker.record('thread-iso', 'src/a.ts', 'same-output');
    }
    expect(mainNotice).toBe(READ_LOOP_NOTICE);
    expect(subTracker.record('thread-iso', 'src/a.ts', 'same-output')).toBeNull();
  });

  it('hashline 快照分桶按作用域隔离', async () => {
    const root = '/iso/ws';
    const mainHash = await inScope(MAIN_SCOPE, () =>
      registerEditSnapshot(editStoreFor(editStoreBucket('thread-iso', root)), 'src/a.ts', 'main-body'),
    );
    await inScope(SUBAGENT_SCOPE, () =>
      expect(editStoreFor(editStoreBucket('thread-iso', root)).head('src/a.ts')).toBeNull(),
    );
    await inScope(MAIN_SCOPE, () =>
      expect(editStoreFor(editStoreBucket('thread-iso', root)).headHash('src/a.ts')).toBe(mainHash),
    );
  });

  it('冲突登记按作用域隔离，回收后清空', async () => {
    const block = { startLine: 3, separatorLine: 5, endLine: 7, oursLines: ['ours'], theirsLines: ['theirs'] };
    await inScope(ADVISOR_SCOPE, () =>
      expect(getConflictHistory('thread-iso').register('/iso/conflict.ts', [block])).toHaveLength(1),
    );
    await inScope(MAIN_SCOPE, () => expect(getConflictHistory('thread-iso').entries()).toHaveLength(0));
    await inScope(ADVISOR_SCOPE, () => expect(getConflictHistory('thread-iso').entries()).toHaveLength(1));
    disposeToolConversationScope({ scopeKey: ADVISOR_SCOPE });
    await inScope(ADVISOR_SCOPE, () => expect(getConflictHistory('thread-iso').entries()).toHaveLength(0));
  });

  it('作用域回收清空已读登记、读缓存与重读计数', async () => {
    const abs = '/iso/dispose.ts';
    const cacheKey = await inScope(SUBAGENT_SCOPE, () => {
      markFileSeen(abs, STAT);
      const key = nativeReadResultKey('thread-iso', abs, 'dispose.ts', STAT);
      setCachedNativeReadResult(key, 'thread-iso', abs, 'dispose.ts', STAT, 'cached');
      getReadLoopTrackerForScope(SUBAGENT_SCOPE).record('thread-iso', 'dispose.ts', 'x');
      return key;
    });
    disposeToolConversationScope({ scopeKey: SUBAGENT_SCOPE });
    await inScope(SUBAGENT_SCOPE, () => {
      expect(hasSeenCurrentVersion(abs, STAT)).toBe(false);
      expect(getCachedNativeReadResult(cacheKey)).toBeUndefined();
    });
    // info 重读计数已重置：首次记录不触发提示
    expect(getReadLoopTrackerForScope(SUBAGENT_SCOPE).record('thread-iso', 'dispose.ts', 'x')).toBeNull();
  });
});

describe('子代理复活并发去重', () => {
  it('并发唤醒共享同一次复活，结束后可再次复活', async () => {
    const tasks = ['ta-revive'];
    let calls = 0;
    let releaseFirst: (() => void) | undefined;
    const deps = {
      tools: {
        TaskCreate: {
          execute: async (): Promise<string> => {
            calls += 1;
            if (calls === 1) {
              await new Promise<void>((resolve) => {
                releaseFirst = resolve;
              });
            }
            tasks.push(`ta-new-${calls}`);
            return `task created: ta-new-${calls}`;
          },
        },
      },
      listTaskIds: (): string[] => [...tasks],
      markResumed: async (): Promise<void> => undefined,
    };
    const record = makeRecord();
    const first = reviveSubagentWithDeps({ record, deps });
    const second = reviveSubagentWithDeps({ record, deps });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(calls).toBe(1);
    releaseFirst?.();
    const [firstResult, secondResult] = await Promise.all([first, second]);
    expect(firstResult).toEqual({ ok: true, taskId: 'ta-new-1' });
    expect(secondResult).toEqual(firstResult);
    expect(await reviveSubagentWithDeps({ record, deps })).toEqual({ ok: true, taskId: 'ta-new-2' });
    expect(calls).toBe(2);
  });
});
