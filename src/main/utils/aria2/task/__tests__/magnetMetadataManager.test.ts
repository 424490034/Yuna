import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { buildSyntheticTorrent } from '../../utils/__tests__/helpers/torrentFactory';
import type { BtDuplicateCandidate } from '../btDuplicatePolicy';
import { TorrentDuplicateConflictError } from '../btDuplicatePolicy';
import { clearBtOutputReservations, getBtOutputReservations } from '../btOutputReservation';
import { MagnetMetadataManager } from '../magnetMetadataManager';
import type {
  MagnetMetadataDeps,
  MagnetMetadataEngine,
  MagnetMetadataEventType,
  MagnetMetadataSettings,
} from '../magnetMetadataTypes';

/** 多文件种子 */
const multiTorrent = buildSyntheticTorrent({
  name: 'root',
  pieceLength: 4,
  multiFile: true,
  files: [
    { path: ['root', 'a.txt'], data: Buffer.from('abc') },
    { path: ['root', 'b.txt'], data: Buffer.from('hello') },
  ],
});
/** 单文件种子 */
const singleTorrent = buildSyntheticTorrent({
  name: 'single.bin',
  pieceLength: 4,
  multiFile: false,
  files: [{ path: ['single.bin'], data: Buffer.alloc(5) }],
});

/** 事件记录 */
interface EmittedEvent {
  /** 事件类型 */
  type: MagnetMetadataEventType;
  /** 事件数据 */
  data: unknown;
}

/** 定时器记录 */
interface TimerRecord {
  /** 回调 */
  callback: () => void;
  /** 延迟 */
  delay: number;
  /** 是否已取消 */
  cleared: boolean;
}

/** 假引擎 */
interface FakeEngine extends MagnetMetadataEngine {
  /** addUri 调用次数 */
  addUriCalls: Array<{
    uris: string[];
    options?: Record<string, unknown>;
  }>;
  /** addTorrent 调用次数 */
  addTorrentCalls: Array<{
    torrent: string;
    options?: Record<string, unknown>;
  }>;
  /** 强制移除次数 */
  forceRemoveCalls: number;
  /** 移除结果次数 */
  removeResultCalls: number;
  /** 移除结果调用参数 */
  removeResultArgs: unknown[];
  /** 添加种子是否失败 */
  failAddTorrent: boolean;
  /** 移除是否失败 */
  failRemove: boolean;
}

/**
 * 创建假引擎
 * @returns 假引擎
 */
const createEngine = (): FakeEngine => {
  const engine: FakeEngine = {
    addUriCalls: [],
    addTorrentCalls: [],
    forceRemoveCalls: 0,
    removeResultCalls: 0,
    removeResultArgs: [],
    failAddTorrent: false,
    failRemove: false,
    addUri: async (params) => {
      engine.addUriCalls.push(params);
      return ['meta-gid'];
    },
    addTorrent: async (params) => {
      engine.addTorrentCalls.push(params);
      if (engine.failAddTorrent) {
        throw new Error('engine add torrent failed');
      }
      return 'new-gid';
    },
    forceRemoveTask: async () => {
      engine.forceRemoveCalls += 1;
      if (engine.failRemove) {
        throw new Error('force remove failed');
      }
      return 'OK';
    },
    removeTaskResult: async (gid) => {
      engine.removeResultCalls += 1;
      engine.removeResultArgs.push(gid);
      if (engine.failRemove) {
        throw new Error('remove result failed');
      }
      return 'OK';
    },
  };
  return engine;
};

/**
 * 刷新微任务
 */
const flush = async (): Promise<void> => {
  for (let round = 0; round < 4; round += 1) {
    for (let index = 0; index < 12; index += 1) {
      await Promise.resolve();
    }
    await new Promise<void>((resolve) => setTimeout(resolve, 10));
  }
};

/**
 * 创建测试上下文
 * @param options 覆盖项
 * @returns 上下文
 */
const createContext = async (options: {
  torrent?: Buffer;
  settings?: Partial<MagnetMetadataSettings>;
} = {}) => {
  const engine = createEngine();
  const metadataDir = await mkdtemp(path.join(tmpdir(), 'yuna-magnet-test-'));
  const saveDir = await mkdtemp(path.join(tmpdir(), 'yuna-magnet-save-'));
  const events: EmittedEvent[] = [];
  const timers: TimerRecord[] = [];
  const persisted: Array<{ infoHash: string; base64: string }> = [];
  let candidates: BtDuplicateCandidate[] = [];
  const settings: MagnetMetadataSettings = {
    enabled: true,
    autoDownload: true,
    timeoutSeconds: 30,
    ...options.settings,
  };
  const deps: MagnetMetadataDeps = {
    getEngine: () => engine,
    getCandidates: () => candidates,
    getSettings: () => settings,
    makeMetadataDir: async () => metadataDir,
    readTorrentFile: async (_dir, _infoHash) => {
      return options.torrent ?? multiTorrent.torrent;
    },
    removeMetadataDir: async () => undefined,
    persistTorrent: (infoHash, base64) => {
      persisted.push({ infoHash, base64 });
    },
    emit: (type, data) => {
      events.push({ type, data });
    },
    schedule: (callback, delay) => {
      const record: TimerRecord = { callback, delay, cleared: false };
      timers.push(record);
      return record as unknown as ReturnType<typeof setTimeout>;
    },
    cancelSchedule: (handle) => {
      (handle as unknown as TimerRecord).cleared = true;
    },
    logWarn: () => undefined,
  };
  const manager = new MagnetMetadataManager(deps);
  return {
    engine,
    manager,
    events,
    timers,
    persisted,
    saveDir,
    metadataDir,
    setCandidates: (next: BtDuplicateCandidate[]) => {
      candidates = next;
    },
    runTimer: () => {
      const record = timers.find((item) => !item.cleared);
      if (!record) {
        return;
      }
      record.cleared = true;
      record.callback();
    },
    cleanup: async () => {
      await rm(metadataDir, { recursive: true, force: true });
      await rm(saveDir, { recursive: true, force: true });
    },
  };
};

afterEach(() => {
  clearBtOutputReservations();
});

describe('MagnetMetadataManager', () => {
  it('元数据就绪后发出事件并支持确认替换', async () => {
    const context = await createContext();
    const submitted = await context.manager.submit({
      magnetUri: `magnet:?xt=urn:btih:${multiTorrent.infoHash}`,
      saveDir: context.saveDir,
      options: { 'max-download-limit': '1024' },
    });
    expect(submitted).toEqual({ kind: 'metadata', gid: 'meta-gid' });
    expect(context.engine.addUriCalls[0].options).toMatchObject({
      dir: context.metadataDir,
      'bt-metadata-only': 'true',
      'follow-torrent': 'false',
    });

    context.manager.observe([{ gid: 'meta-gid', status: 'complete' }]);
    await flush();
    const ready = context.events.find(
      (event) => event.type === 'magnet-metadata-ready',
    );
    expect(ready).toBeDefined();

    const result = await context.manager.finalize({
      gid: 'meta-gid',
      selectedFiles: [1, 2],
    });
    expect(result).toEqual({ gid: 'new-gid' });
    expect(context.engine.addTorrentCalls[0].options).toMatchObject({
      dir: context.saveDir,
      'select-file': '1,2',
      gid: 'meta-gid',
    });
    expect(context.persisted[0].infoHash).toBe(multiTorrent.infoHash);
    expect(
      context.events.some((event) => event.type === 'magnet-metadata-settled'),
    ).toBe(true);
    expect(getBtOutputReservations()).toHaveLength(1);
    expect(getBtOutputReservations()[0].gid).toBe('new-gid');
    await context.cleanup();
  });

  it('单文件种子在元数据就绪后自动开始下载', async () => {
    const context = await createContext({ torrent: singleTorrent.torrent });
    await context.manager.submit({
      magnetUri: `magnet:?xt=urn:btih:${singleTorrent.infoHash}`,
      saveDir: context.saveDir,
    });
    context.manager.observe([{ gid: 'meta-gid', status: 'complete' }]);
    await flush();
    expect(context.engine.addTorrentCalls).toHaveLength(1);
    expect(context.engine.removeResultArgs).toEqual(['meta-gid']);
    const settled = context.events.find(
      (event) => event.type === 'magnet-metadata-settled',
    );
    expect(settled?.data).toMatchObject({ newGid: 'new-gid', auto: true });
    await context.cleanup();
  });

  it('活动任务冲突时保留会话且不添加任务', async () => {
    const context = await createContext();
    await context.manager.submit({
      magnetUri: `magnet:?xt=urn:btih:${multiTorrent.infoHash}`,
      saveDir: context.saveDir,
    });
    context.manager.observe([{ gid: 'meta-gid', status: 'complete' }]);
    await flush();
    context.setCandidates([
      {
        gid: 'existing',
        infoHash: multiTorrent.infoHash,
        name: 'existing',
        status: 'active',
        dir: context.saveDir,
        selectedFiles: [1],
        multiFile: true,
        registered: true,
      },
    ]);
    await expect(
      context.manager.finalize({ gid: 'meta-gid', selectedFiles: [1] }),
    ).rejects.toBeInstanceOf(TorrentDuplicateConflictError);
    expect(context.engine.addTorrentCalls).toHaveLength(0);
    expect(context.manager.getSession('meta-gid')?.phase).toBe('ready');
    await context.cleanup();
  });

  it('目标已有同名文件时自动改名为 (1) 并继续下载', async () => {
    const context = await createContext();
    await context.manager.submit({
      magnetUri: `magnet:?xt=urn:btih:${multiTorrent.infoHash}`,
      saveDir: context.saveDir,
    });
    context.manager.observe([{ gid: 'meta-gid', status: 'complete' }]);
    await flush();
    await writeFile(path.join(context.saveDir, 'root'), 'occupied');

    const result = await context.manager.finalize({
      gid: 'meta-gid',
      selectedFiles: [1],
    });

    expect(result).toEqual({ gid: 'new-gid' });
    expect(context.engine.addTorrentCalls[0].options).toMatchObject({
      dir: context.saveDir,
      'index-out': ['1=root (1)/a.txt', '2=root (1)/b.txt'],
    });
    expect(getBtOutputReservations()).toHaveLength(1);
    expect(getBtOutputReservations()[0].gid).toBe('new-gid');
    await context.cleanup();
  });

  it('元数据任务清理失败时保留会话并释放预留', async () => {
    const context = await createContext();
    await context.manager.submit({
      magnetUri: `magnet:?xt=urn:btih:${multiTorrent.infoHash}`,
      saveDir: context.saveDir,
    });
    context.engine.failRemove = true;
    context.manager.observe([{ gid: 'meta-gid', status: 'complete' }]);
    await flush();
    await expect(
      context.manager.finalize({ gid: 'meta-gid', selectedFiles: [1] }),
    ).rejects.toThrow('清理失败');
    expect(getBtOutputReservations()).toHaveLength(0);
    expect(context.manager.getSession('meta-gid')?.phase).toBe('ready');
    await context.cleanup();
  });

  it('添加种子失败时释放预留并允许重试', async () => {
    const context = await createContext();
    await context.manager.submit({
      magnetUri: `magnet:?xt=urn:btih:${multiTorrent.infoHash}`,
      saveDir: context.saveDir,
    });
    context.manager.observe([{ gid: 'meta-gid', status: 'complete' }]);
    await flush();
    context.engine.failAddTorrent = true;
    await expect(
      context.manager.finalize({ gid: 'meta-gid', selectedFiles: [1] }),
    ).rejects.toThrow('engine add torrent failed');
    expect(getBtOutputReservations()).toHaveLength(0);
    expect(context.manager.getSession('meta-gid')?.phase).toBe('ready');
    await context.cleanup();
  });

  it('自动下载开关开启时超时自动完成', async () => {
    const context = await createContext();
    await context.manager.submit({
      magnetUri: `magnet:?xt=urn:btih:${multiTorrent.infoHash}`,
      saveDir: context.saveDir,
    });
    context.manager.observe([{ gid: 'meta-gid', status: 'complete' }]);
    await flush();
    context.runTimer();
    await flush();
    expect(context.engine.addTorrentCalls).toHaveLength(1);
    const settled = context.events.find(
      (event) => event.type === 'magnet-metadata-settled',
    );
    expect(settled?.data).toMatchObject({ auto: true });
    await context.cleanup();
  });

  it('自动下载开关关闭时超时清理并提示', async () => {
    const context = await createContext({
      settings: { autoDownload: false },
    });
    await context.manager.submit({
      magnetUri: `magnet:?xt=urn:btih:${multiTorrent.infoHash}`,
      saveDir: context.saveDir,
    });
    context.manager.observe([{ gid: 'meta-gid', status: 'complete' }]);
    await flush();
    context.runTimer();
    await flush();
    expect(context.engine.addTorrentCalls).toHaveLength(0);
    expect(
      context.events.some((event) => event.type === 'magnet-metadata-timeout'),
    ).toBe(true);
    expect(context.manager.getSession('meta-gid')).toBeNull();
    await context.cleanup();
  });
});
