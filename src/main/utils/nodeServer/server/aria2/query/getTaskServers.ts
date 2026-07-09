import { LogicFuncProps } from '../../../router';
import { Aria2Application } from '../../../../aria2/Aria2Application';
import { aria2Logger } from '../../../../logger';

/**
 * 获取任务服务器请求参数
 */
export interface GetTaskServersRequest {
  gid: string;
}

/**
 * 服务器信息数据结构
 */
export interface ServerInfo {
  index: string;
  servers: Array<{
    uri: string;
    currentUri: string;
    downloadSpeed: string;
  }>;
}

type GetTaskServersProps = LogicFuncProps<GetTaskServersRequest, ServerInfo[]>;

/**
 * 获取任务服务器
 * 获取指定GID任务的服务器信息
 */
export default async function getTaskServers({
  source: _source,
  requestBody,
  responseBody: _responseBody,
}: GetTaskServersProps): Promise<ServerInfo[]> {
  const { gid } = requestBody.body;
  aria2Logger.info('[Aria2-Server] 获取任务服务器:', gid);

  if (!Aria2Application.engineClient) {
    throw new Error('Aria2引擎客户端未初始化');
  }

  // 获取任务服务器，针对非活跃任务进行容错处理
  let result: ServerInfo[] = [];
  try {
    result = await Aria2Application.engineClient.getTaskServers({ gid });
    aria2Logger.info('[Aria2-Server] 获取任务服务器成功');
  } catch (err) {
    const e = err as Error & { code?: number; name?: string; message?: string };
    // 当任务不处于活跃状态时，aria2 会返回 JSONRPCError: code=1, message="No active download for GID"
    if (e.name === 'JSONRPCError' && (e.code === 1 || /No active download for GID/i.test(e.message ?? ''))) {
      aria2Logger.warn('[Aria2-Server] 任务未处于活跃状态，返回空服务器列表:', { gid });
      return [];
    }
    aria2Logger.error('[Aria2-Server] 获取任务服务器失败:', e);
    throw e;
  }

  return result;
}
