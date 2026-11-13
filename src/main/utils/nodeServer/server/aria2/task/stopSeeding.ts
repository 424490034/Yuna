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

  // 仅允许停止活动中的任务
  const task = (await client.fetchTaskItem({
    gid,
    keys: ['status'],
  })) as { status?: string } | undefined;
  if (task?.status !== 'active') {
    throw new Error('任务不是活动状态，无法停止做种');
  }

  await client.forcePauseTask({ gid });

  aria2Logger.info('[Aria2-Server] 停止做种成功:', { gid });

  return { gid, stopped: true };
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
