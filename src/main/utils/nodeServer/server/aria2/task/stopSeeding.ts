import { LogicFuncProps } from '../../../router';
import { Aria2Application } from '../../../../aria2/Aria2Application';
import { aria2Logger } from '../../../../logger';

/**
 * 停止做种请求
 */
export interface StopSeedingRequest {
  /** 任务 GID */
  gid: string;
}

/**
 * 停止做种响应
 */
export interface StopSeedingResponse {
  /** 任务 GID */
  gid: string;
  /** 是否已停止 */
  stopped: boolean;
}

type StopSeedingProps = LogicFuncProps<
  StopSeedingRequest,
  StopSeedingResponse
>;

/**
 * 停止做种核心逻辑
 * 仅对活动任务执行强制暂停
 * @param request 停止做种请求
 * @returns 停止结果
 */
export async function stopSeedingCore({
  gid,
}: StopSeedingRequest): Promise<StopSeedingResponse> {
  if (!gid) {
    throw new Error('任务 GID 不能为空');
  }

  const client = Aria2Application.engineClient;
  if (!client) {
    throw new Error('Aria2 引擎客户端未初始化');
  }

  aria2Logger.info('[Aria2-Server] 停止做种:', { gid });

  const task = (await client.fetchTaskItem({
    gid,
    keys: ['status', 'bittorrent', 'infoHash', 'seeder'],
  })) as
    | {
        status?: string;
        bittorrent?: unknown;
        infoHash?: string;
        seeder?: string;
      }
    | undefined;
  // 仅 BT 任务允许暂停，避免误停活动的 HTTP 下载
  const isBt =
    Boolean(task?.bittorrent) ||
    Boolean(task?.infoHash) ||
    task?.seeder !== undefined;
  if (!isBt) {
    throw new Error('仅 BT 任务支持停止做种');
  }

  if (task?.status === 'active' || task?.status === 'waiting') {
    await client.forcePauseTask({ gid });
    aria2Logger.info('[Aria2-Server] 停止做种成功:', { gid });
    return { gid, stopped: true };
  }

  // 已暂停或已完成的 BT 任务视为幂等成功，避免重复停止报错
  if (task?.status === 'paused' || task?.status === 'complete') {
    aria2Logger.info('[Aria2-Server] 做种已停止，跳过重复操作:', { gid });
    return { gid, stopped: false };
  }

  throw new Error('任务当前状态无法停止做种');
}

/**
 * 停止做种路由处理器
 * @param props 路由请求上下文
 * @returns 停止结果
 */
export default async function stopSeeding({
  requestBody,
}: StopSeedingProps): Promise<StopSeedingResponse> {
  return stopSeedingCore(requestBody.body);
}
