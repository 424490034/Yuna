import { LogicFuncProps } from '../../../router';
import { Aria2Application } from '../../../../aria2/Aria2Application';
import { aria2Logger } from '../../../../logger';

/**
 * 获取任务文件列表请求参数
 */
export interface GetTaskFilesRequest {
  gid: string;
}

/**
 * 文件信息数据结构
 */
export interface FileInfo {
  index: string;
  path: string;
  length: string;
  completedLength: string;
  selected: string;
  uris: Array<{
    uri: string;
    status: string;
  }>;
}

type GetTaskFilesProps = LogicFuncProps<GetTaskFilesRequest, FileInfo[]>;

/**
 * 获取任务文件列表
 * 获取指定GID任务的文件列表信息
 */
export default async function getTaskFiles({
  source: _source,
  requestBody,
  responseBody: _responseBody,
}: GetTaskFilesProps): Promise<FileInfo[]> {
  const { gid } = requestBody.body;
  aria2Logger.info('[Aria2-Server] 获取任务文件列表:', gid);

  if (!Aria2Application.engineClient) {
    throw new Error('Aria2引擎客户端未初始化');
  }

  // 获取任务文件列表
  const result = await Aria2Application.engineClient.getTaskFiles({ gid });

  aria2Logger.info('[Aria2-Server] 获取任务文件列表成功');

  return result;
}
