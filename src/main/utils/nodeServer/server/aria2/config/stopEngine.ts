import { LogicFuncProps } from '../../../router';
import { Aria2Application } from '../../../../aria2/Aria2Application';
import { aria2Logger } from '../../../../logger';

/**
 * 停止引擎请求参数
 */
export interface StopEngineRequest {
  force?: boolean;
}

type StopEngineProps = LogicFuncProps<StopEngineRequest, string>;

/**
 * 停止引擎
 * 停止Aria2下载引擎
 */
export default async function stopEngine({
  source: _source,
  requestBody,
  responseBody: _responseBody,
}: StopEngineProps): Promise<string> {
  const { force = false } = requestBody.body || {};
  aria2Logger.info(
    '[Aria2-Server] 停止引擎',
    force ? '(强制停止)' : '(优雅停止)',
  );

  // 检查引擎是否正在运行
  if (!Aria2Application.isRunning()) {
    aria2Logger.info('[Aria2-Server] 引擎已经停止');
    return 'OK';
  }

  // 停止引擎
  await Aria2Application.stopEngine();

  aria2Logger.info('[Aria2-Server] 停止引擎成功');
  
  return 'OK';
}
