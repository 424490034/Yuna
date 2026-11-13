import type { LogicFuncProps } from '../../../router';
import { aria2Logger } from '../../../../logger';
import { Aria2Application } from '../../../../aria2/Aria2Application';

/**
 * 读取应用偏好响应
 */
export interface LoadPreferencesResponse {
  /** 引擎全局选项（驼峰键） */
  system: Record<string, unknown>;
  /** 应用用户配置 */
  user: Record<string, unknown>;
}

type LoadPreferencesProps = LogicFuncProps<
  Record<string, never>,
  LoadPreferencesResponse
>;

/**
 * 读取系统与用户偏好
 * 同时返回引擎全局选项与应用用户配置，供设置页渲染
 */
export default async function loadPreferences(
  _props: LoadPreferencesProps,
): Promise<LoadPreferencesResponse> {
  aria2Logger.info('[Aria2-Server] 读取应用偏好');

  let system: Record<string, unknown> = {};
  if (Aria2Application.engineClient) {
    try {
      system = (await Aria2Application.engineClient.getGlobalOption()) as Record<
        string,
        unknown
      >;
    } catch (err) {
      aria2Logger.warn(
        '[Aria2-Server] 读取引擎全局选项失败，仅返回用户配置:',
        (err as Error).message,
      );
    }
  }
  // 凭据类字段不返回渲染进程，避免明文暴露在界面
  [
    'rpcSecret',
    'allProxyPasswd',
    'httpProxyPasswd',
    'httpsProxyPasswd',
    'ftpProxyPasswd',
    'httpPasswd',
    'ftpPasswd',
  ].forEach((key) => {
    delete system[key];
  });
  const user =
    (Aria2Application.configManager?.getUserConfigWithDefaults() as Record<
      string,
      unknown
    >) ?? {};

  return { system, user };
}
