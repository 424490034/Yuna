/**
 * decisionDeltaQueue outbox — 身份去重 / 未提交批次不消费 / 损坏隔离 / 过期清理 / 退避上限 / 并发与重启恢复
 */
import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { MEMORY_DIR } from './memdir';
import {
  appendDecisionDeltas,
  decisionDocPath,
  decisionQueueDir,
  drainDecisionQueue,
  drainPendingDecisionDeltas,
  listDecisionDeltas,
} from './decisionDeltaQueue';
import type { DecisionDelta } from './decisionDeltaCore';
import {
  DECISION_OUTBOX_MAX_ATTEMPTS,
  DECISION_OUTBOX_QUARANTINE_DIR,
  DECISION_OUTBOX_STATE_NAME,
} from './decisionOutboxCore';

/** 构造决策 delta 测试数据 */
function createDelta(statement: string, sessionId = 'thread-1', ts = Date.now()): DecisionDelta {
  return {
    v: 1,
    kind: 'architecture_decision',
    statement,
    source: 'contextual_resolution',
    evidence: statement,
    friction: { corrective: false, resolved: true, level: 'low' },
    sessionId,
    ts,
  };
}

/** 读取 outbox 状态文件 */
async function readOutboxState(memoryDir: string): Promise<{
  entries: Record<string, { attempts: number; nextAttemptAt: number }>;
}> {
  const raw = await fs.readFile(
    path.join(decisionQueueDir(memoryDir), DECISION_OUTBOX_STATE_NAME),
    'utf-8',
  );
  return JSON.parse(raw) as { entries: Record<string, { attempts: number; nextAttemptAt: number }> };
}

describe('decisionDeltaQueue outbox', () => {
  let root: string;
  let memoryDir: string;

  beforeEach(async () => {
    root = path.join(process.cwd(), '.tmp-decision-outbox-test', randomUUID());
    memoryDir = path.join(root, MEMORY_DIR);
    await fs.mkdir(memoryDir, { recursive: true });
  });

  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true });
  });

  it('身份去重：同一批次重复入队只落一个文件，一次 drain 只合并一次', async () => {
    const delta = createDelta('统一使用 pnpm 安装依赖');
    const first = await appendDecisionDeltas(memoryDir, [delta]);
    const second = await appendDecisionDeltas(memoryDir, [delta]);
    expect(first).toHaveLength(1);
    expect(second).toHaveLength(0);

    const groups = await listDecisionDeltas(memoryDir);
    expect(groups.flatMap((group) => group.deltas)).toHaveLength(1);

    expect((await drainDecisionQueue(memoryDir)).merged).toBe(1);
    expect((await drainDecisionQueue(memoryDir)).merged).toBe(0);
    const doc = await fs.readFile(decisionDocPath(memoryDir), 'utf-8');
    expect(doc.split('统一使用 pnpm 安装依赖')).toHaveLength(2);
  });

  it('未提交批次不被消费：临时文件与半写文件不进入列举', async () => {
    const sessionDir = path.join(decisionQueueDir(memoryDir), 'thread-1');
    await fs.mkdir(sessionDir, { recursive: true });
    await fs.writeFile(path.join(sessionDir, 'ob-pending.json.tmp'), '{"v":2,"deltas":[', 'utf-8');

    expect(await listDecisionDeltas(memoryDir)).toEqual([]);
    expect((await drainDecisionQueue(memoryDir)).merged).toBe(0);

    await appendDecisionDeltas(memoryDir, [createDelta('提交后的决策')]);
    expect((await drainDecisionQueue(memoryDir)).merged).toBe(1);
  });

  it('损坏文件可恢复：撕裂文件移入隔离区，正常文件继续合并', async () => {
    const sessionDir = path.join(decisionQueueDir(memoryDir), 'thread-1');
    await fs.mkdir(sessionDir, { recursive: true });
    const tornFile = path.join(sessionDir, '1-torn.json');
    await fs.writeFile(tornFile, '{"v":1,"statement":"半写', 'utf-8');
    await fs.writeFile(
      path.join(sessionDir, '2-ok.json'),
      JSON.stringify(createDelta('正常决策继续合并')),
      'utf-8',
    );

    const drained = await drainDecisionQueue(memoryDir);
    expect(drained.merged).toBe(1);
    expect(drained.quarantined).toBe(1);
    await expect(fs.stat(tornFile)).rejects.toMatchObject({ code: 'ENOENT' });
    const quarantined = await fs.readdir(
      path.join(decisionQueueDir(memoryDir), DECISION_OUTBOX_QUARANTINE_DIR),
    );
    expect(quarantined.some((name) => name.includes('1-torn.json'))).toBe(true);
  });

  it('过期清理：超过 TTL 的未提交文件被隔离且不参与合并', async () => {
    const sessionDir = path.join(decisionQueueDir(memoryDir), 'thread-1');
    await fs.mkdir(sessionDir, { recursive: true });
    const staleFile = path.join(sessionDir, '1-stale.json');
    await fs.writeFile(staleFile, JSON.stringify(createDelta('过期决策')), 'utf-8');
    const old = new Date(Date.now() - 8 * 24 * 60 * 60 * 1000);
    await fs.utimes(staleFile, old, old);

    const drained = await drainDecisionQueue(memoryDir);
    expect(drained.merged).toBe(0);
    expect(drained.quarantined).toBe(1);
    await expect(fs.stat(staleFile)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('重试退避与上限：合并失败写入状态，退避窗口内跳过，达到上限后隔离', async () => {
    await appendDecisionDeltas(memoryDir, [createDelta('需要重试的决策')]);
    // info 让 decisions.md 路径成为目录，迫使原子替换写入失败
    await fs.mkdir(decisionDocPath(memoryDir));
    let nowMs = Date.now();
    const first = await drainDecisionQueue(memoryDir, { nowMs });
    expect(first.merged).toBe(0);
    expect(first.deferred).toBe(1);
    const state = await readOutboxState(memoryDir);
    expect(Object.values(state.entries)[0]?.attempts).toBe(1);

    const second = await drainDecisionQueue(memoryDir, { nowMs });
    expect(second.skipped).toBe(1);
    expect(second.merged).toBe(0);

    // info 逐次越过退避窗口重试，达到上限后文件不再保留
    for (let attempt = 2; attempt <= DECISION_OUTBOX_MAX_ATTEMPTS; attempt += 1) {
      nowMs += 10 * 60 * 1000;
      await drainDecisionQueue(memoryDir, { nowMs });
    }
    const files = await listDecisionDeltas(memoryDir);
    expect(files).toEqual([]);
    const quarantine = await fs.readdir(
      path.join(decisionQueueDir(memoryDir), DECISION_OUTBOX_QUARANTINE_DIR),
    );
    expect(quarantine.length).toBeGreaterThan(0);
  });

  it('并发安全：并发入队同一决策只落一个文件且不产生损坏', async () => {
    const delta = createDelta('并发写入保持幂等');
    await Promise.all(Array.from({ length: 6 }, () => appendDecisionDeltas(memoryDir, [delta])));
    const groups = await listDecisionDeltas(memoryDir);
    expect(groups.flatMap((group) => group.deltas)).toHaveLength(1);
    expect((await drainDecisionQueue(memoryDir)).merged).toBe(1);
  });

  it('重启恢复：崩溃遗留过期锁可被回收，落盘队列继续消费', async () => {
    await appendDecisionDeltas(memoryDir, [createDelta('重启后恢复消费')]);
    const lockFile = path.join(decisionQueueDir(memoryDir), '.outbox.lock');
    await fs.writeFile(lockFile, '{"pid":999999,"at":0}', 'utf-8');
    const old = new Date(Date.now() - 60 * 1000);
    await fs.utimes(lockFile, old, old);

    expect((await drainDecisionQueue(memoryDir)).merged).toBe(1);
  });

  it('轮首清账：空队列零消费直接返回 null', async () => {
    expect(await drainPendingDecisionDeltas(memoryDir)).toBeNull();
  });

  it('轮首清账：崩溃遗留未提交批次可在下次轮首 drain', async () => {
    await appendDecisionDeltas(memoryDir, [createDelta('轮首清账恢复')]);
    const drained = await drainPendingDecisionDeltas(memoryDir);
    expect(drained?.merged).toBe(1);
    expect(await listDecisionDeltas(memoryDir)).toEqual([]);
    expect(await drainPendingDecisionDeltas(memoryDir)).toBeNull();
  });
});
