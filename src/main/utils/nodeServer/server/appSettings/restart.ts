import type { LogicFuncProps } from '../../router';
import { restartApplication } from '../../../appSettings/runtime';

/** 重启应用响应 */
export interface RestartAppResponse {
  /** 是否已触发重启 */
  restarting: boolean;
}

type RestartAppProps = LogicFuncProps<
  Record<string, never>,
  RestartAppResponse
>;

/** 重启宿主应用，等待响应返回后执行 */
export default async function restartApp(
  _props: RestartAppProps,
): Promise<RestartAppResponse> {
  setTimeout(() => {
    restartApplication();
  }, 120);
  return { restarting: true };
}
