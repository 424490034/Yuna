import type {
  Aria2PeerRaw,
  Aria2RpcClient,
  Aria2ServerRaw,
  Aria2UriRaw,
} from '../../core/aria2RpcClient';
import type { Aria2TaskRaw } from '../../core/taskMapper';
import { Aria2RpcError } from '../../core/aria2RpcClient';

/** 假 RPC 初始化参数 */
export interface FakeRpcInit {
  /** 活动任务 */
  active?: Aria2TaskRaw[];
  /** 等待任务 */
  waiting?: Aria2TaskRaw[];
  /** 已停止任务 */
  stopped?: Aria2TaskRaw[];
  /** 任务选项 */
  options?: Record<string, Record<string, string>>;
  /** 任务 URI */
  uris?: Record<string, Aria2UriRaw[]>;
  /** 任务对等节点 */
  peers?: Record<string, Aria2PeerRaw[]>;
  /** 任务下载服务器 */
  servers?: Record<string, Aria2ServerRaw[]>;
  /** addUri 返回值 */
  addUriGid?: string;
  /** addTorrent 返回值 */
  addTorrentGid?: string;
  /** addMetalink 返回值 */
  addMetalinkGids?: string[];
  /** changePosition 返回值 */
  position?: number;
}

/** 假 RPC 调用记录 */
export interface FakeRpcCall {
  /** 方法名 */
  method: string;
  /** 参数 */
  args: unknown[];
}

/**
 * 创建假 aria2 RPC 客户端
 * @param init 初始化数据
 * @returns 假客户端与调用记录
 */
export const createFakeRpc = (init: FakeRpcInit = {}) => {
  const calls: FakeRpcCall[] = [];
  const record = (method: string, args: unknown[]): void => {
    calls.push({ method, args });
  };
  const allTasks = (): Aria2TaskRaw[] => [
    ...(init.active ?? []),
    ...(init.waiting ?? []),
    ...(init.stopped ?? []),
  ];
  const findTask = (gid: string): Aria2TaskRaw => {
    const found = allTasks().find((item) => item.gid === gid);
    if (!found) {
      throw new Aria2RpcError('GID is not found');
    }
    return found;
  };

  const tellActive = jest.fn(async (_keys?: string[]) => {
    record('tellActive', [_keys]);
    return init.active ?? [];
  });
  const tellWaiting = jest.fn(
    async (_offset: number, _num: number, _keys?: string[]) => {
      record('tellWaiting', [_offset, _num, _keys]);
      return init.waiting ?? [];
    },
  );
  const tellStopped = jest.fn(
    async (_offset: number, _num: number, _keys?: string[]) => {
      record('tellStopped', [_offset, _num, _keys]);
      return init.stopped ?? [];
    },
  );
  const tellStatus = jest.fn(async (gid: string, _keys?: string[]) => {
    record('tellStatus', [gid, _keys]);
    return findTask(gid);
  });
  const getOption = jest.fn(async (gid: string) => {
    record('getOption', [gid]);
    return init.options?.[gid] ?? {};
  });
  const getFiles = jest.fn(async (gid: string) => {
    record('getFiles', [gid]);
    return findTask(gid).files ?? [];
  });
  const getUris = jest.fn(async (gid: string) => {
    record('getUris', [gid]);
    return init.uris?.[gid] ?? [];
  });
  const getPeers = jest.fn(async (gid: string) => {
    record('getPeers', [gid]);
    return init.peers?.[gid] ?? [];
  });
  const getServers = jest.fn(async (gid: string) => {
    record('getServers', [gid]);
    return init.servers?.[gid] ?? [];
  });
  const addUri = jest.fn(
    async (uris: string[], options: Record<string, unknown>) => {
      record('addUri', [uris, options]);
      return init.addUriGid ?? 'aaaaaaaaaaaaaaaa';
    },
  );
  const addTorrent = jest.fn(
    async (
      torrent: string,
      uris: string[],
      options: Record<string, unknown>,
    ) => {
      record('addTorrent', [torrent, uris, options]);
      return init.addTorrentGid ?? 'bbbbbbbbbbbbbbbb';
    },
  );
  const addMetalink = jest.fn(
    async (metalink: string, options: Record<string, unknown>) => {
      record('addMetalink', [metalink, options]);
      return init.addMetalinkGids ?? ['cccccccccccccccc'];
    },
  );
  const changePosition = jest.fn(
    async (gid: string, pos: number, how: string) => {
      record('changePosition', [gid, pos, how]);
      return init.position ?? pos;
    },
  );
  const forcePause = jest.fn(async (gid: string) => {
    record('forcePause', [gid]);
    return gid;
  });
  const unpause = jest.fn(async (gid: string) => {
    record('unpause', [gid]);
    return gid;
  });
  const remove = jest.fn(async (gid: string) => {
    record('remove', [gid]);
    return gid;
  });
  const forceRemove = jest.fn(async (gid: string) => {
    record('forceRemove', [gid]);
    return gid;
  });
  const removeDownloadResult = jest.fn(async (gid: string) => {
    record('removeDownloadResult', [gid]);
    return 'OK';
  });
  const changeOption = jest.fn(
    async (gid: string, options: Record<string, string>) => {
      record('changeOption', [gid, options]);
      return 'OK';
    },
  );
  const changeGlobalOption = jest.fn(
    async (options: Record<string, string>) => {
      record('changeGlobalOption', [options]);
      return 'OK';
    },
  );
  const getGlobalStat = jest.fn(async () => {
    record('getGlobalStat', []);
    return {};
  });
  const getVersion = jest.fn(async () => {
    record('getVersion', []);
    return { version: '1.37.0' };
  });
  const pauseAll = jest.fn(async () => {
    record('pauseAll', []);
    return 'OK';
  });
  const unpauseAll = jest.fn(async () => {
    record('unpauseAll', []);
    return 'OK';
  });
  const purgeDownloadResult = jest.fn(async () => {
    record('purgeDownloadResult', []);
    return 'OK';
  });
  const multicall = jest.fn(async (methods: unknown[][]) => {
    record('multicall', [methods]);
    return [];
  });

  const rpc = {
    tellActive,
    tellWaiting,
    tellStopped,
    tellStatus,
    getOption,
    getFiles,
    getUris,
    getPeers,
    getServers,
    addUri,
    addTorrent,
    addMetalink,
    changePosition,
    forcePause,
    unpause,
    remove,
    forceRemove,
    removeDownloadResult,
    changeOption,
    changeGlobalOption,
    getGlobalStat,
    getVersion,
    pauseAll,
    unpauseAll,
    purgeDownloadResult,
    multicall,
  } as unknown as Aria2RpcClient;

  return {
    rpc,
    calls,
    tellActive,
    tellWaiting,
    tellStopped,
    tellStatus,
    getOption,
    getFiles,
    getUris,
    getPeers,
    getServers,
    addUri,
    addTorrent,
    addMetalink,
    changePosition,
    forcePause,
    unpause,
    remove,
    forceRemove,
    removeDownloadResult,
    changeOption,
    changeGlobalOption,
    getGlobalStat,
    getVersion,
    pauseAll,
    unpauseAll,
    purgeDownloadResult,
    multicall,
  };
};
