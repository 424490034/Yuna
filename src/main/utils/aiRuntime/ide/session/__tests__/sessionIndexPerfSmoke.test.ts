/**
 * @jest-environment node
 */
/**
 * 会话索引同步与查询性能冒烟（1k / 10k 消息）
 *
 * 覆盖：真实写盘会话文件的增量索引、无变更快速跳过、FTS 会话/消息查询，
 * 以及规模放大后的每消息索引成本退化。
 */

import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import {
  assertPerfBudget,
  assertPerfScaling,
  bestPerfSync,
  evaluatePerfBudget,
  evaluatePerfScaling,
  measurePerfAsync,
} from '../../../perf/perfBudgetCore';
import { writeSessionFile } from '../sessionJsonlCore';
import { closeTranscriptIndex } from '../sessionTranscriptIndexDb';
import {
  defaultTranscriptIndexDbPath,
  listIndexedSessions,
  queryTranscriptMessages,
  queryTranscriptSessionIds,
  syncTranscriptIndex,
} from '../sessionTranscriptIndexCore';
import { wordQuery } from '../sessionSearchQueryCore';

/** 单用例超时上限（真实写盘 + 索引构建） */
jest.setTimeout(180_000);

/** 小规模会话数 */
const SMALL_SESSIONS = 100;

/** 大规模会话数 */
const LARGE_SESSIONS = 1_000;

/** 每会话消息数 */
const MESSAGES_PER_SESSION = 10;

/** 1k 消息全量索引预算（毫秒） */
const SMALL_SYNC_BUDGET_MS = 5_000;

/** 10k 消息全量索引预算（毫秒） */
const LARGE_SYNC_BUDGET_MS = 30_000;

/** 无变更增量同步预算（毫秒） */
const NOOP_SYNC_BUDGET_MS = 5_000;

/** 会话命中查询预算（毫秒） */
const SESSION_QUERY_BUDGET_MS = 2_000;

/** 消息命中查询预算（毫秒） */
const MESSAGE_QUERY_BUDGET_MS = 2_000;

/** 规模放大后每消息索引成本允许倍数 */
const MAX_PER_UNIT_RATIO = 4;

/** 测试夹具 */
interface SessionFixture {
  /** 会话根目录 */
  root: string;
  /** 索引库路径 */
  dbPath: string;
  /** 会话数 */
  sessions: number;
  /** 每会话消息数 */
  messagesPerSession: number;
}

/** 构造一条消息 entry */
function messageEntry(id: string, timestamp: number, content: string): object {
  return { id, parentId: null, timestamp, kind: 'message', role: 'user', content };
}

/**
 * 写入会话文件夹具
 *
 * @param fixture 测试夹具
 * @returns 夹具本身
 */
async function seedFixture(fixture: SessionFixture): Promise<SessionFixture> {
  for (let index = 0; index < fixture.sessions; index += 1) {
    const workspaceKey = `ws-${index % 10}`;
    const threadId = `t-${index}`;
    const dir = path.join(fixture.root, workspaceKey);
    fs.mkdirSync(dir, { recursive: true });
    const entries = Array.from({ length: fixture.messagesPerSession }, (_, offset) =>
      messageEntry(
        `m-${index}-${offset}`,
        index * 1_000 + offset,
        `commonsmoke uniq${index}x note ${offset}`,
      ),
    );
    await writeSessionFile(path.join(dir, `${threadId}.jsonl`), {
      threadId,
      workspaceKey,
      title: `Session ${index}`,
      createdAt: index,
    }, entries);
  }
  return fixture;
}

/** 创建并写入一个夹具 */
async function createFixture(sessions: number): Promise<SessionFixture> {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'session-index-perf-'));
  const fixture: SessionFixture = {
    root,
    dbPath: defaultTranscriptIndexDbPath(root),
    sessions,
    messagesPerSession: MESSAGES_PER_SESSION,
  };
  return seedFixture(fixture);
}

/** 关闭并清理夹具 */
function disposeFixture(fixture: SessionFixture): void {
  closeTranscriptIndex(fixture.dbPath);
  fs.rmSync(fixture.root, { recursive: true, force: true });
}

/** 全量索引一次并断言结果 */
async function syncFixture(fixture: SessionFixture, budgetMs: number, label: string): Promise<number> {
  const measured = await measurePerfAsync(() =>
    syncTranscriptIndex({ sessionsRoot: fixture.root, dbPath: fixture.dbPath }),
  );
  expect(measured.result).toEqual({
    outcome: 'synced',
    files: fixture.sessions,
    messages: fixture.sessions * fixture.messagesPerSession,
  });
  assertPerfBudget(
    evaluatePerfBudget({ label, durationMs: measured.durationMs, budgetMs }),
  );
  return measured.durationMs;
}

describe('会话索引性能冒烟', () => {
  let small: SessionFixture;
  let large: SessionFixture;
  let smallSyncMs = 0;

  beforeAll(async () => {
    small = await createFixture(SMALL_SESSIONS);
    large = await createFixture(LARGE_SESSIONS);
  });

  afterAll(() => {
    disposeFixture(small);
    disposeFixture(large);
  });

  it('1k 消息全量索引与查询在预算内', async () => {
    smallSyncMs = await syncFixture(small, SMALL_SYNC_BUDGET_MS, `1k 消息索引 ${SMALL_SESSIONS} 会话`);
    expect(listIndexedSessions(small.dbPath)).toHaveLength(SMALL_SESSIONS);

    const unique = wordQuery('uniq7x');
    expect(unique).toBeDefined();
    const ids = bestPerfSync(
      () => queryTranscriptSessionIds(unique!.match, small.dbPath),
      3,
    );
    expect(ids.result).toEqual(['t-7']);
    assertPerfBudget(
      evaluatePerfBudget({
        label: '1k 消息会话命中查询',
        durationMs: ids.durationMs,
        budgetMs: SESSION_QUERY_BUDGET_MS,
      }),
    );

    const hits = bestPerfSync(
      () => queryTranscriptMessages({ match: unique!.match, sessionIds: ['t-7'], perSession: 5, dbPath: small.dbPath }),
      3,
    );
    expect(hits.result.length).toBeGreaterThan(0);
    assertPerfBudget(
      evaluatePerfBudget({
        label: '1k 消息命中消息查询',
        durationMs: hits.durationMs,
        budgetMs: MESSAGE_QUERY_BUDGET_MS,
      }),
    );
  });

  it('10k 消息全量索引、无变更跳过与查询在预算内且规模不退化', async () => {
    const largeSyncMs = await syncFixture(large, LARGE_SYNC_BUDGET_MS, `10k 消息索引 ${LARGE_SESSIONS} 会话`);
    expect(listIndexedSessions(large.dbPath)).toHaveLength(LARGE_SESSIONS);

    const noop = await measurePerfAsync(() =>
      syncTranscriptIndex({ sessionsRoot: large.root, dbPath: large.dbPath }),
    );
    expect(noop.result).toEqual({ outcome: 'synced', files: 0, messages: 0 });
    assertPerfBudget(
      evaluatePerfBudget({
        label: '10k 消息无变更增量同步',
        durationMs: noop.durationMs,
        budgetMs: NOOP_SYNC_BUDGET_MS,
      }),
    );

    const common = wordQuery('commonsmoke');
    expect(common).toBeDefined();
    const sessions = bestPerfSync(
      () => queryTranscriptSessionIds(common!.match, large.dbPath),
      3,
    );
    expect(sessions.result).toHaveLength(LARGE_SESSIONS);
    assertPerfBudget(
      evaluatePerfBudget({
        label: '10k 消息全量会话命中查询',
        durationMs: sessions.durationMs,
        budgetMs: SESSION_QUERY_BUDGET_MS,
      }),
    );

    // info 规模退化：按每消息成本比较 10k 与 1k 两档
    assertPerfScaling(
      evaluatePerfScaling({
        label: '会话索引每消息成本',
        smallDurationMs: smallSyncMs,
        smallUnits: SMALL_SESSIONS * MESSAGES_PER_SESSION,
        largeDurationMs: largeSyncMs,
        largeUnits: LARGE_SESSIONS * MESSAGES_PER_SESSION,
        maxPerUnitRatio: MAX_PER_UNIT_RATIO,
      }),
    );
  });
});
