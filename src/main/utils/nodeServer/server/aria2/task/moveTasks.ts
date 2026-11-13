import { LogicFuncProps } from '../../../router';
import { Aria2Application } from '../../../../aria2/Aria2Application';
import { aria2Logger } from '../../../../logger';

/** 等待队列移动方向 */
export type MoveDirection = 'up' | 'down' | 'top' | 'bottom';

/**
 * 批量移动任务请求
 */
export interface MoveTasksRequest {
  /** 任务 GID 列表 */
  gids: string[];
  /** 移动方向 */
  direction: MoveDirection;
}

/** 单个任务移动失败原因 */
export interface MoveTasksFailure {
  /** 任务 GID */
  gid: string;
  /** 失败原因 */
  reason: 'not-waiting' | 'engine-rejected';
}

/**
 * 批量移动任务响应
 */
export interface MoveTasksResponse {
  /** 已移动的任务 */
  moved: string[];
  /** 位置未变化的任务 */
  unchanged: string[];
  /** 移动失败的任务 */
  failed: MoveTasksFailure[];
}

/** 计算移动目标的参数 */
export interface ResolveMoveDestinationParams {
  /** 当前等待队列快照 */
  queue: string[];
  /** 当前任务在队列中的下标 */
  index: number;
  /** 移动方向 */
  direction: MoveDirection;
  /** 本批次选中的任务集合 */
  selected: ReadonlySet<string>;
}

/** 等待队列中的任务条目 */
interface WaitingTaskItem {
  /** 任务 GID */
  gid?: string;
}

/** 参与排序的候选任务 */
interface MoveCandidate {
  /** 任务 GID */
  gid: string;
  /** 初始队列下标 */
  index: number;
}

type MoveTasksProps = LogicFuncProps<MoveTasksRequest, MoveTasksResponse>;
type EngineClient = NonNullable<typeof Aria2Application.engineClient>;

/** 串行执行共享等待队列的移动批次 */
let pendingMove: Promise<unknown> = Promise.resolve();

/**
 * 计算任务移动后的目标下标
 * 顶/底移动会停在最近的选中任务前，保持批次相对顺序
 * @param params 队列与移动参数
 * @returns 目标下标
 */
export const resolveMoveDestination = ({
  queue,
  index,
  direction,
  selected,
}: ResolveMoveDestinationParams): number => {
  const shift = direction === 'up' || direction === 'top' ? -1 : 1;
  const toEdge = direction === 'top' || direction === 'bottom';
  if (!toEdge) {
    return index + shift;
  }
  // 向边界移动时跳过未选中的相邻任务
  let destination = index;
  while (queue[destination + shift] && !selected.has(queue[destination + shift])) {
    destination += shift;
  }
  return destination;
};

/**
 * 读取等待队列快照
 * @param client 引擎客户端
 * @returns 按顺序排列的任务 GID
 */
const fetchWaitingQueue = async (client: EngineClient): Promise<string[]> => {
  const list = (await client.fetchWaitingTaskList({
    offset: 0,
    num: 10000,
    keys: ['gid'],
  })) as WaitingTaskItem[] | undefined;
  if (!Array.isArray(list)) {
    return [];
  }
  return list
    .map((item) => item.gid)
    .filter((gid): gid is string => typeof gid === 'string' && gid.length > 0);
};

/**
 * 执行单批次移动
 * @param request 移动请求
 * @param client 引擎客户端
 * @returns 逐项移动结果
 */
const moveBatch = async (
  request: MoveTasksRequest,
  client: EngineClient,
): Promise<MoveTasksResponse> => {
  const uniqueGids = [...new Set(request.gids)];
  const result: MoveTasksResponse = {
    moved: [],
    unchanged: [],
    failed: [],
  };
  const initialQueue = await fetchWaitingQueue(client);
  const positions = new Map(initialQueue.map((gid, index) => [gid, index]));
  const selected = new Set(uniqueGids);
  const candidates: MoveCandidate[] = [];

  // 先过滤不在等待队列中的任务
  uniqueGids.forEach((gid) => {
    const index = positions.get(gid);
    if (index === undefined) {
      result.failed.push({ gid, reason: 'not-waiting' });
      return;
    }
    candidates.push({ gid, index });
  });

  // 按初始位置排序，保证点击顺序不影响结果
  const shift = request.direction === 'up' || request.direction === 'top' ? -1 : 1;
  candidates.sort((a, b) => (a.index - b.index) * -shift);

  for (const candidate of candidates) {
    try {
      // 每次移动前刷新队列，避免下载启动造成的位置漂移
      const queue = await fetchWaitingQueue(client);
      const index = queue.indexOf(candidate.gid);
      if (index < 0) {
        result.failed.push({ gid: candidate.gid, reason: 'not-waiting' });
        continue;
      }
      const destination = resolveMoveDestination({
        queue,
        index,
        direction: request.direction,
        selected,
      });
      if (
        destination === index ||
        !queue[destination] ||
        selected.has(queue[destination])
      ) {
        result.unchanged.push(candidate.gid);
        continue;
      }
      const toEdge =
        request.direction === 'top' || request.direction === 'bottom';
      const position = (await client.changeTaskPosition({
        gid: candidate.gid,
        pos: toEdge ? destination : shift,
        how: toEdge ? 'POS_SET' : 'POS_CUR',
      })) as unknown;
      if (position === index) {
        result.unchanged.push(candidate.gid);
      } else {
        result.moved.push(candidate.gid);
      }
    } catch (err) {
      aria2Logger.warn('[Aria2-Server] 移动任务失败:', {
        gid: candidate.gid,
        error: (err as Error).message,
      });
      result.failed.push({ gid: candidate.gid, reason: 'engine-rejected' });
    }
  }

  return result;
};

/**
 * 批量上/下/顶/底移动等待队列任务
 */
export default async function moveTasks({
  requestBody,
}: MoveTasksProps): Promise<MoveTasksResponse> {
  const { gids, direction } = requestBody.body;
  if (!gids || gids.length === 0) {
    throw new Error('任务 GID 列表不能为空');
  }
  if (!['up', 'down', 'top', 'bottom'].includes(direction)) {
    throw new Error('不支持的移动方向');
  }

  const client = Aria2Application.engineClient;
  if (!client) {
    throw new Error('Aria2 引擎客户端未初始化');
  }

  aria2Logger.info('[Aria2-Server] 批量移动任务:', { gids, direction });

  // 队列顺序全局共享，串行执行避免并发批次互相覆盖
  const operation = pendingMove
    .catch(() => undefined)
    .then(() => moveBatch({ gids, direction }, client));
  pendingMove = operation;

  try {
    return await operation;
  } finally {
    if (pendingMove === operation) {
      pendingMove = Promise.resolve();
    }
  }
}
