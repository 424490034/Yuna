/**
 * @jest-environment node
 */
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import { Aria2RpcClient } from '../core/aria2RpcClient';
import { Aria2DownloadCore } from '../core/downloadCore';
import type {
  HistoryPersistence,
  HistoryRecord,
  TerminalJournalPort,
} from '../core/history';
import type { Aria2TaskRaw } from '../core/taskMapper';
import { createTerminalJournal } from '../history/terminalJournal';
import { replayTerminalJournal } from '../history/terminalRecovery';

/** 内存历史存储 */
interface MemoryHistory extends HistoryPersistence {
  /** 当前记录 */
  records: HistoryRecord[];
  /** 调用事件 */
  events: string[];
}

/**
 * 创建内存历史存储
 * @param failWrite 是否在写入时抛错
 * @param events 调用事件记录
 * @returns 内存历史存储
 */
const createMemoryHistory = (
  failWrite = false,
  events: string[] = [],
): MemoryHistory => {
  let records: HistoryRecord[] = [];
  return {
    get records() {
      return records;
    },
    events,
    read: async () => records,
    write: async (next) => {
      events.push('write');
      if (failWrite) {
        throw new Error('disk unavailable');
      }
      records = next;
    },
    remove: async (gid) => {
      records = records.filter((record) => record.task.gid !== gid);
    },
    clear: async () => {
      records = [];
    },
  };
};

/** 记录调用顺序的终态 journal */
const createJournalSpy = (events: string[]): TerminalJournalPort => ({
  append: (entry) => {
    events.push(`append:${entry.gid}`);
  },
  markApplied: (gid) => {
    events.push(`applied:${gid}`);
  },
});

/** 假 RPC 客户端，仅返回预置的已停止任务 */
class FakeRpc extends Aria2RpcClient {
  /** 已停止任务 */
  private readonly stopped: Aria2TaskRaw[];

  constructor(stopped: Aria2TaskRaw[]) {
    super({ url: 'http://127.0.0.1:1/jsonrpc' });
    this.stopped = stopped;
  }

  override tellStopped(): Promise<Aria2TaskRaw[]> {
    return Promise.resolve(this.stopped);
  }
}

/**
 * 构造 aria2 已停止任务
 * @param gid 任务标识
 * @param status 任务状态
 * @returns 原始任务
 */
const createStoppedRaw = (gid: string, status: string): Aria2TaskRaw => ({
  gid,
  status,
  totalLength: '100',
  completedLength: status === 'complete' ? '100' : '0',
  downloadSpeed: '0',
  connections: '0',
  dir: '/downloads',
  files: [{ index: '1', path: '/downloads/a.zip', selected: 'true' }],
});

describe('download core terminal journal', () => {
  /** 临时目录 */
  let root = '';
  /** journal 路径 */
  let journalFile = '';

  /**
   * 创建核心实例
   * @param options 依赖注入
   * @returns 下载核心
   */
  const createCore = (options: {
    raw: Aria2TaskRaw;
    historyStore: HistoryPersistence;
    terminalJournal?: TerminalJournalPort;
  }): Aria2DownloadCore => {
    return new Aria2DownloadCore({
      rpc: new FakeRpc([options.raw]),
      policy: { defaultDir: root, allowedDirs: [root] },
      allowedSchemes: ['http', 'https', 'magnet'],
      maxTasksPerAdd: 5,
      historyStore: options.historyStore,
      terminalJournal: options.terminalJournal,
      maxHistory: 10,
    });
  };

  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-core-journal-'));
    journalFile = path.join(root, 'data', 'terminal-finalize-journal.jsonl');
  });

  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true });
  });

  it('终态先写 journal 再写历史并标记应用', async () => {
    const events: string[] = [];
    const history = createMemoryHistory(false, events);
    const core = createCore({
      raw: createStoppedRaw('aaaaaaaaaaaaaaaa', 'complete'),
      historyStore: history,
      terminalJournal: createJournalSpy(events),
    });

    await core.captureHistory();

    expect(history.records).toHaveLength(1);
    expect(history.records[0].task.gid).toBe('aaaaaaaaaaaaaaaa');
    expect(events).toEqual([
      'append:aaaaaaaaaaaaaaaa',
      'write',
      'applied:aaaaaaaaaaaaaaaa',
    ]);
  });

  it('历史写入失败时 journal 保留终态并可恢复', async () => {
    const journal = createTerminalJournal(journalFile);
    const failing = createCore({
      raw: createStoppedRaw('bbbbbbbbbbbbbbbb', 'complete'),
      historyStore: createMemoryHistory(true),
      terminalJournal: journal,
    });

    await expect(failing.captureHistory()).rejects.toThrow('disk unavailable');
    expect(journal.pendingCount()).toBe(1);

    const recovered = createMemoryHistory();
    const result = await replayTerminalJournal({
      journal: createTerminalJournal(journalFile),
      historyStore: recovered,
      maxHistory: 10,
    });

    expect(result.recovered).toBe(1);
    expect(recovered.records).toHaveLength(1);
    expect(recovered.records[0].task.gid).toBe('bbbbbbbbbbbbbbbb');
  });

  it('removed 终态同样写入 journal 与历史', async () => {
    const events: string[] = [];
    const history = createMemoryHistory(false, events);
    const core = createCore({
      raw: createStoppedRaw('cccccccccccccccc', 'removed'),
      historyStore: history,
      terminalJournal: createJournalSpy(events),
    });

    await core.captureHistory();

    expect(history.records.map((record) => record.task.gid)).toEqual([
      'cccccccccccccccc',
    ]);
    expect(events).toEqual([
      'append:cccccccccccccccc',
      'write',
      'applied:cccccccccccccccc',
    ]);
  });

  it('同一终态重复采集不重复追加 journal', async () => {
    const events: string[] = [];
    const history = createMemoryHistory(false, events);
    const core = createCore({
      raw: createStoppedRaw('dddddddddddddddd', 'complete'),
      historyStore: history,
      terminalJournal: createJournalSpy(events),
    });

    await core.captureHistory();
    events.length = 0;
    await core.captureHistory();

    expect(events).toEqual([]);
    expect(history.records).toHaveLength(1);
  });
});
