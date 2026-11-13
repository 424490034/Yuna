import { LogicFuncProps } from '../../../router';
import { Aria2Application } from '../../../../aria2/Aria2Application';
import { aria2Logger } from '../../../../logger';

/**
 * 获取任务对等节点请求参数
 */
export interface GetTaskPeersRequest {
  gid: string;
}

/**
 * 对等节点信息数据结构
 */
export interface PeerInfo {
  peerId: string;
  ip: string;
  port: string;
  bitfield: string;
  amChoking: string;
  peerChoking: string;
  downloadSpeed: string;
  uploadSpeed: string;
  seeder: string;
}

type GetTaskPeersProps = LogicFuncProps<GetTaskPeersRequest, PeerInfo[]>;

/**
 * 获取任务对等节点
 * 获取指定GID任务的对等节点信息
 */
export default async function getTaskPeers({
  source: _source,
  requestBody,
  responseBody: _responseBody,
}: GetTaskPeersProps): Promise<PeerInfo[]> {
  const { gid } = requestBody.body;
  aria2Logger.info('[Aria2-Server] 获取任务对等节点:', gid);

  if (!Aria2Application.engineClient) {
    throw new Error('Aria2引擎客户端未初始化');
  }

  try {
    // 获取任务的对等节点信息
    const result = await Aria2Application.engineClient.fetchTaskItemPeers({
      gid,
    });

    aria2Logger.info('[Aria2-Server] 获取任务对等节点成功');

    return Array.isArray(result) ? result : [];
  } catch (err) {
    // HTTP 任务无对等节点或任务已移除时按空列表处理，避免轮询产生错误提示
    aria2Logger.warn(
      '[Aria2-Server] 获取任务对等节点为空:',
      (err as { message?: string }).message,
    );
    return [];
  }
}
