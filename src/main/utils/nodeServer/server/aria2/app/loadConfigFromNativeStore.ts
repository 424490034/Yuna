/* eslint-disable @typescript-eslint/no-empty-object-type */
import { LogicFuncProps } from '../../../router';
import { Aria2Application } from '../../../../aria2/Aria2Application';
import { aria2Logger } from '../../../../logger';

/**
 * 加载配置请求参数
 */
interface LoadConfigRequest {
  // 暂无特定参数
}

/**
 * 加载配置响应数据
 */
export interface LoadConfigData {
  [key: string]: unknown;
}

type LoadConfigProps = LogicFuncProps<LoadConfigRequest, LoadConfigData>;

/**
 * 从本地存储加载Aria2配置
 * 加载用户保存的Aria2配置选项
 */
export default async function loadConfigFromNativeStore(_props: LoadConfigProps): Promise<LoadConfigData> {
  aria2Logger.info('[Aria2-Server] 开始加载Aria2配置');

  if (!Aria2Application.engineClient) {
    throw new Error('Aria2引擎客户端未初始化');
  }

  const config = await Aria2Application.engineClient.getGlobalOption();

  // 凭据类字段不返回渲染进程
  [
    'rpcSecret',
    'allProxyPasswd',
    'httpProxyPasswd',
    'httpsProxyPasswd',
    'ftpProxyPasswd',
    'httpPasswd',
    'ftpPasswd',
    'header',
    'saveCookies',
  ].forEach((key) => {
    delete config[key];
  });

  aria2Logger.info('[Aria2-Server] Aria2配置加载成功');

  return config;
}
