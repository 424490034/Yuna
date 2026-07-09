import { LogicFuncProps } from '../../../router';
import { Aria2Application } from '../../../../aria2/Aria2Application';
import { aria2Logger } from '../../../../logger';

/**
 * 获取任务状态请求参数
 */
export interface GetTaskStatusRequest {
  gid: string;
  keys?: string[];
}

/**
 * 任务状态数据结构
 */
export interface TaskStatus {
  gid: string;
  status: string;
  totalLength: string;
  completedLength: string;
  uploadLength: string;
  bitfield?: string;
  downloadSpeed: string;
  uploadSpeed: string;
  infoHash?: string;
  numSeeders?: string;
  seeder?: string;
  pieceLength?: string;
  numPieces?: string;
  connections: string;
  errorCode?: string;
  errorMessage?: string;
  followedBy?: string[];
  following?: string;
  belongsTo?: string;
  dir: string;
  files: Array<{
    index: string;
    path: string;
    length: string;
    completedLength: string;
    selected: string;
    uris: Array<{
      uri: string;
      status: string;
    }>;
  }>;
  bittorrent?: {
    announceList: string[][];
    comment: string;
    creationDate: number;
    mode: string;
    info: {
      name: string;
    };
  };
  verifiedLength: string;
  verifyIntegrityPending: string;
}

type GetTaskStatusProps = LogicFuncProps<GetTaskStatusRequest, TaskStatus>;

/**
 * 获取任务状态
 * 获取指定GID任务的详细状态信息
 */
export default async function getTaskStatus({
  source: _source,
  requestBody,
  responseBody: _responseBody,
}: GetTaskStatusProps): Promise<TaskStatus> {
  const { gid, keys } = requestBody.body;
  aria2Logger.info('[Aria2-Server] 获取任务状态:', { gid });

  if (!Aria2Application.engineClient) {
    throw new Error('Aria2引擎客户端未初始化');
  }

  // 获取任务状态
  const result = await Aria2Application.engineClient.fetchTaskItem({
    gid,
    keys,
  });

  aria2Logger.info('[Aria2-Server] 获取任务状态成功');

  return result;
}
