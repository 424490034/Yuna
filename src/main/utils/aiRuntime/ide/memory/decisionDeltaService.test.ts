// info decisionDeltaService 接线单测：抽取条目 → 字面证据校验 → 无锁队列入队 → 合并进 decisions.md
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs/promises';
import { MEMORY_DIR, MEMORY_ENTRYPOINT_NAME } from './memdir';
import {
  consumeDecisionDeltas,
  decisionDocPath,
  decisionQueueDir,
  drainDecisionQueue,
  listDecisionDeltas,
} from './decisionDeltaQueue';
import {
  buildDecisionDeltaFromNote,
  enqueueDecisionDeltasFromNotes,
} from './decisionDeltaService';
import { DECISION_OUTBOX_QUARANTINE_DIR } from './decisionOutboxCore';

/** 当轮对话源（抽取条目的证据必须取自其中） */
const SOURCE_TEXT =
  '请把依赖管理统一到 pnpm，并且约定不使用 any 类型；测试框架继续用 jest。';

describe('decisionDeltaService 决策增量入队与落盘', () => {
  let root: string;
  let memoryDir: string;

  beforeEach(async () => {
    root = path.join(process.cwd(), '.tmp-decision-delta-test', randomUUID());
    memoryDir = path.join(root, MEMORY_DIR);
    await fs.mkdir(memoryDir, { recursive: true });
  });

  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true });
  });

  it('有字面证据的条目入队，drain 后合并进 decisions.md 并纳入记忆索引', async () => {
    const queued = await enqueueDecisionDeltasFromNotes({
      memoryDir,
      sourceText: SOURCE_TEXT,
      sessionId: 'thread-1',
      notes: [
        {
          title: '依赖管理统一到 pnpm',
          content: '依赖管理统一到 pnpm，禁止混用 npm 安装。',
          type: 'project',
        },
      ],
    });
    // info 证据命中：入队 1 条
    expect(queued).toBe(1);
    const groups = await listDecisionDeltas(memoryDir);
    expect(groups).toHaveLength(1);
    expect(groups[0].sessionId).toBe('thread-1');
    expect(groups[0].deltas).toHaveLength(1);
    expect(groups[0].deltas[0].delta.kind).toBe('architecture_decision');
    expect(groups[0].deltas[0].delta.source).toBe('contextual_resolution');
    expect(groups[0].deltas[0].delta.friction).toEqual({
      corrective: false,
      resolved: true,
      level: 'medium',
    });

    const drained = await drainDecisionQueue(memoryDir);
    // info 合并入库 1 条且非全空拒覆盖
    expect(drained.merged).toBe(1);
    const doc = await fs.readFile(decisionDocPath(memoryDir), 'utf-8');
    expect(doc).toContain('- [architecture_decision] 依赖管理统一到 pnpm');
    expect(doc).toContain('理由：依赖管理统一到 pnpm，禁止混用 npm 安装。');
    // info 队列文件已消费（同批增量不重复投递）
    expect(await listDecisionDeltas(memoryDir)).toEqual([]);
    // info decisions.md 纳入记忆入口索引后才可被相关性召回
    const entrypoint = await fs.readFile(
      path.join(memoryDir, MEMORY_ENTRYPOINT_NAME),
      'utf-8',
    );
    expect(entrypoint).toContain('(decisions.md)');
  });

  it('无字面证据的条目被丢弃（防臆造决策入库）', async () => {
    const delta = buildDecisionDeltaFromNote(
      { title: '改用 Rust 重写核心', content: '性能不足时改用 Rust 重写核心模块。', type: 'project' },
      SOURCE_TEXT,
      'thread-2',
      Date.now(),
    );
    expect(delta).toBeNull();
    const queued = await enqueueDecisionDeltasFromNotes({
      memoryDir,
      sourceText: SOURCE_TEXT,
      sessionId: 'thread-2',
      notes: [
        { title: '改用 Rust 重写核心', content: '性能不足时改用 Rust 重写核心模块。', type: 'project' },
      ],
    });
    expect(queued).toBe(0);
    expect(await listDecisionDeltas(memoryDir)).toEqual([]);
  });

  it('重复 statement 二次入队不重复写行（全空拒覆盖不误清空既有决策）', async () => {
    const note = {
      title: '测试框架继续用 jest',
      content: '测试框架继续用 jest，不引入其他测试框架。',
      type: 'project',
    };
    await enqueueDecisionDeltasFromNotes({
      memoryDir,
      sourceText: SOURCE_TEXT,
      sessionId: 'thread-3',
      notes: [note],
    });
    expect((await drainDecisionQueue(memoryDir)).merged).toBe(1);
    const firstDoc = await fs.readFile(decisionDocPath(memoryDir), 'utf-8');

    await enqueueDecisionDeltasFromNotes({
      memoryDir,
      sourceText: SOURCE_TEXT,
      sessionId: 'thread-3',
      notes: [note],
    });
    const second = await drainDecisionQueue(memoryDir);
    // info 去重后无新增：文档内容保持原样（未被清空）
    expect(second.merged).toBe(0);
    const secondDoc = await fs.readFile(decisionDocPath(memoryDir), 'utf-8');
    expect(secondDoc).toBe(firstDoc);
    expect(secondDoc.split('- [architecture_decision] 测试框架继续用 jest')).toHaveLength(2);
  });

  it('撕裂队列文件被隔离，且不阻塞同批有效增量落盘', async () => {
    const tornDir = path.join(decisionQueueDir(memoryDir), 'thread-4');
    await fs.mkdir(tornDir, { recursive: true });
    const tornFile = path.join(tornDir, '1-torn.json');
    await fs.writeFile(tornFile, '{"v":1,"statement":"半写', 'utf-8');
    await enqueueDecisionDeltasFromNotes({
      memoryDir,
      sourceText: SOURCE_TEXT,
      sessionId: 'thread-4',
      notes: [
        {
          title: '约定不使用 any 类型',
          content: '约定不使用 any 类型，类型必须显式声明。',
          type: 'reference',
        },
      ],
    });
    const groups = await listDecisionDeltas(memoryDir);
    // info 损坏文件跳过：仅有效增量入列
    expect(groups.flatMap((g) => g.deltas)).toHaveLength(1);

    const drained = await drainDecisionQueue(memoryDir);
    expect(drained.merged).toBe(1);
    // info 撕裂文件已在列举时移入隔离区（不参与合并，也不阻塞有效增量）
    await expect(fs.stat(tornFile)).rejects.toMatchObject({ code: 'ENOENT' });
    const quarantine = await fs.readdir(
      path.join(decisionQueueDir(memoryDir), DECISION_OUTBOX_QUARANTINE_DIR),
    );
    expect(quarantine.some((name) => name.includes('1-torn.json'))).toBe(true);
  });

  it('consumeDecisionDeltas 清理空会话目录（重复消费幂等）', async () => {
    const sessionDir = path.join(decisionQueueDir(memoryDir), 'thread-5');
    await fs.mkdir(sessionDir, { recursive: true });
    const file = path.join(sessionDir, '1.json');
    await fs.writeFile(file, JSON.stringify({ v: 1, statement: 'x' }), 'utf-8');
    await consumeDecisionDeltas([file]);
    expect(await fs.readdir(decisionQueueDir(memoryDir))).toEqual([]);
    // info 再次消费已被清理的路径不抛错（并发消费者语义）
    await expect(consumeDecisionDeltas([file])).resolves.toBeUndefined();
  });
});
