/**
 * 子代理持久化核心与存储单测。
 */

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  isSubagentResumable,
  parseSubagentInit,
  planSubagentRestore,
  subagentPersistKey,
  type SubagentInitRecord,
} from '../subagentInitCore';
import {
  listSubagentInits,
  listSubagentTombstoneKeys,
  readSubagentTranscript,
  resolveSubagentInitPath,
  updateSubagentInit,
  writeSubagentInit,
} from '../subagentInitStore';

/** 构造记录 */
function makeRecord(overrides: Partial<SubagentInitRecord> = {}): SubagentInitRecord {
  return {
    version: 1,
    threadId: 'thread-1',
    agentId: 'ta-1',
    createdAt: 100,
    updatedAt: 100,
    status: 'running',
    task: '整理仓库结构',
    ...overrides,
  };
}

describe('parseSubagentInit', () => {
  it('归一化合法记录并丢弃非法可选字段', () => {
    const record = parseSubagentInit({
      threadId: ' thread-1 ',
      agentId: 'ta-2',
      task: 'x',
      status: 'completed',
      createdAt: 5,
      subagentType: ' explore ',
      model: ' provider/model-1 ',
      keepAlive: true,
      workspaceRoot: '/ws',
      modelId: 'm1',
      providerPin: { providerKey: ' provider-a ', vendorId: 'vendor-x', modelId: ' model-a ' },
    });
    expect(record?.threadId).toBe('thread-1');
    expect(record?.status).toBe('completed');
    expect(record?.subagentType).toBe('explore');
    expect(record?.model).toBe('provider/model-1');
    expect(record?.keepAlive).toBe(true);
    expect(record?.providerPin).toEqual({
      providerKey: 'provider-a',
      vendorId: 'vendor-x',
      modelId: 'model-a',
    });
  });

  it('损坏的 provider 钉住记录按未钉住处理', () => {
    const record = parseSubagentInit({
      threadId: 't',
      agentId: 'a',
      task: 'x',
      providerPin: { providerKey: '   ' },
    });
    expect(record?.providerPin).toBeUndefined();
  });

  it('缺少线程或代理 id 返回 null，未知状态回落 running', () => {
    expect(parseSubagentInit({ agentId: 'a', task: 'x' })).toBeNull();
    expect(parseSubagentInit({ threadId: 't', agentId: 'a', task: 'x', status: 'weird' })?.status).toBe('running');
  });
});

describe('planSubagentRestore', () => {
  it('resume 策略恢复未完成且无墓碑的记录', () => {
    const plan = planSubagentRestore({
      records: [makeRecord(), makeRecord({ agentId: 'ta-2', status: 'completed' })],
      policy: 'resume',
      tombstonedKeys: new Set<string>(),
    });
    expect(plan.resume.map((record) => record.agentId)).toEqual(['ta-1']);
    expect(plan.discard).toEqual([]);
  });

  it('墓碑与空任务正文不恢复', () => {
    const plan = planSubagentRestore({
      records: [
        makeRecord({ agentId: 'ta-1' }),
        makeRecord({ agentId: 'ta-2', task: '  ' }),
      ],
      policy: 'resume',
      tombstonedKeys: new Set([subagentPersistKey('thread-1', 'ta-1')]),
    });
    expect(plan.resume).toEqual([]);
    expect(plan.discard.map((item) => item.record.agentId)).toEqual(['ta-1', 'ta-2']);
  });

  it('discard 策略全部丢弃', () => {
    const plan = planSubagentRestore({
      records: [makeRecord()],
      policy: 'discard',
      tombstonedKeys: new Set<string>(),
    });
    expect(plan.resume).toEqual([]);
    expect(plan.discard).toHaveLength(1);
  });

  it('可恢复判定要求 running + 非空任务 + 无墓碑', () => {
    expect(isSubagentResumable(makeRecord(), false)).toBe(true);
    expect(isSubagentResumable(makeRecord(), true)).toBe(false);
    expect(isSubagentResumable(makeRecord({ status: 'failed' }), false)).toBe(false);
  });
});

describe('subagentInitStore', () => {
  let root = '';

  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-subagent-init-'));
  });

  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
  });

  it('写入后可列出并更新状态', async () => {
    await writeSubagentInit(root, makeRecord());
    const listed = await listSubagentInits(root);
    expect(listed).toHaveLength(1);
    expect(listed[0].agentId).toBe('ta-1');

    const updated = await updateSubagentInit(root, { threadId: 'thread-1', agentId: 'ta-1' }, {
      status: 'resumed',
      resumedTaskId: 'ta-9',
      now: 200,
    });
    expect(updated?.status).toBe('resumed');
    expect(updated?.resumedTaskId).toBe('ta-9');
    expect(updated?.updatedAt).toBe(200);
    expect(await updateSubagentInit(root, { threadId: 't', agentId: 'missing' }, { status: 'failed' })).toBeNull();
  });

  it('损坏记录被跳过，墓碑键按线程归集', async () => {
    const initPath = resolveSubagentInitPath(root, 'thread-1', 'ta-1');
    await fs.mkdir(path.dirname(initPath), { recursive: true });
    await fs.writeFile(initPath, '{ broken', 'utf8');
    await fs.writeFile(`${initPath}`.replace(/\.init\.json$/, '.md.tombstone'), '{}', 'utf8');
    expect(await listSubagentInits(root)).toEqual([]);
    const keys = await listSubagentTombstoneKeys(root);
    expect([...keys]).toEqual([subagentPersistKey('thread-1', 'ta-1')]);
  });

  it('新 transcript 后缀墓碑仍归属 agent', async () => {
    await fs.mkdir(path.join(root, 'thread-1'), { recursive: true });
    await fs.writeFile(
      path.join(root, 'thread-1', 'ta-2.transcript.md.tombstone'),
      '{}',
      'utf8',
    );
    const keys = await listSubagentTombstoneKeys(root);
    expect(keys.has(subagentPersistKey('thread-1', 'ta-2'))).toBe(true);
  });

  it('转录缺失返回 null', async () => {
    expect(await readSubagentTranscript(root, 'thread-1', 'ta-1')).toBeNull();
    await fs.mkdir(path.join(root, 'thread-1'), { recursive: true });
    await fs.writeFile(path.join(root, 'thread-1', 'ta-1.transcript.md'), '# transcript', 'utf8');
    expect(await readSubagentTranscript(root, 'thread-1', 'ta-1')).toBe('# transcript');
  });
});
