import { LogicFuncProps } from '../../../router';
import { Aria2Application } from '../../../../aria2/Aria2Application';
import { aria2Logger } from '../../../../logger';

/**
 * 重启引擎请求参数
 */
export interface RestartEngineRequest {
  config?: Record<string, string>;
}

/**
 * 引擎信息数据结构
 */
export interface EngineInfo {
  pid: number;
  port: number;
}

type RestartEngineProps = LogicFuncProps<
  RestartEngineRequest,
  EngineInfo
>;

/**
 * 重启引擎
 * 重启Aria2下载引擎
 */
export default async function restartEngine({
  requestBody,
}: RestartEngineProps): Promise<EngineInfo> {
  const { config } = requestBody.body || {};
  aria2Logger.info(
    '[Aria2-Server] 重启引擎',
    config ? '使用自定义配置' : '使用默认配置',
  );

  await Aria2Application.restartEngine();

  const result: EngineInfo = {
    pid: Aria2Application.getPid()!,
    port: Aria2Application.getPort()!,
  };

  aria2Logger.info('[Aria2-Server] 重启引擎成功');
  
  return result;
}
