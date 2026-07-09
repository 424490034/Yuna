import { LogicFuncProps } from '../../../router';
import { Aria2Application } from '../../../../aria2/Aria2Application';
import { aria2Logger } from '../../../../logger';

/**
 * 恢复任务请求参数
 */
export interface ResumeTaskRequest {
  gid: string;
}

type ResumeTaskProps = LogicFuncProps<ResumeTaskRequest, string>;

/**
 * 恢复下载任务
 * 恢复指定GID的下载任务
 */
export default async function resumeTask({
  source: _source,
  requestBody,
  responseBody: _responseBody,
}: ResumeTaskProps): Promise<string> {
  const { gid } = requestBody.body;
  aria2Logger.info('[Aria2-Server] 恢复任务:', { gid });
  
  if (!Aria2Application.engineClient) {
    throw new Error('Aria2引擎客户端未初始化');
  }
  
  // 恢复任务
  const result = await Aria2Application.engineClient.resumeTask({ gid });
  
  aria2Logger.info('[Aria2-Server] 任务恢复成功');
  
  return result;
}