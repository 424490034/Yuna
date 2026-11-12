import { LogicFuncProps } from '../../../router';
import { Aria2Application } from '../../../../aria2/Aria2Application';
import { aria2Logger } from '../../../../logger';

/**
 * 启动引擎请求参数
 */
export interface StartEngineRequest {
  config?: Record<string, string>;
}

/**
 * 引擎信息数据结构
 */
export interface EngineInfo {
  pid: number;
  port: number;
}

type StartEngineProps = LogicFuncProps<StartEngineRequest, EngineInfo>;

/**
 * 启动引擎
 * 启动Aria2下载引擎
 */
export default async function startEngine({
  requestBody,
}: StartEngineProps): Promise<EngineInfo> {
  const { config } = requestBody.body || {};
  aria2Logger.info(
    '[Aria2-Server] 启动引擎',
    config ? '使用自定义配置' : '使用默认配置',
  );

  // 检查引擎是否已经在运行
  if (Aria2Application.isRunning()) {
    Aria2Application.startDownloadNoticeService();
    const result: EngineInfo = {
      pid: Aria2Application.getPid()!,
      port: Aria2Application.getPort()!,
    };
    aria2Logger.info('[Aria2-Server] 引擎已经在运行');
    return result;
  }

  // 启动引擎
  Aria2Application.startEngine();
  const isReady = await Aria2Application.initEngineClientWhenReady();

  if (!isReady) {
    throw new Error('Aria2 引擎启动失败：RPC 连接未就绪');
  }

  // 引擎就绪后恢复下载通知监听
  Aria2Application.startDownloadNoticeService();

  const result: EngineInfo = {
    pid: Aria2Application.getPid()!,
    port: Aria2Application.getPort()!,
  };

  aria2Logger.info('[Aria2-Server] 启动引擎成功');
  
  return result;
}
