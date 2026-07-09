import { LogicFuncProps } from '../../../router';
import { Aria2Application } from '../../../../aria2/Aria2Application';
import { aria2Logger } from '../../../../logger';

/**
 * 版本信息数据结构
 */
export interface VersionInfo {
  version: string;
  enabledFeatures: string[];
}

type GetVersionProps = LogicFuncProps<
  Record<string, never>,
  VersionInfo
>;

/**
 * 获取版本信息
 * 获取Aria2引擎的版本信息
 */
export default async function getVersion(_props: GetVersionProps): Promise<VersionInfo> {
  aria2Logger.info('[Aria2-Server] 获取版本信息');

  if (!Aria2Application.engineClient) {
    throw new Error('Aria2引擎客户端未初始化');
  }

  // 获取版本信息
  const result = await Aria2Application.engineClient.getVersion();

  aria2Logger.info('[Aria2-Server] 获取版本信息成功');
  
  return result;
}