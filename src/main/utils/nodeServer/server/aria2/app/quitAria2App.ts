/* eslint-disable @typescript-eslint/no-empty-object-type */
import { LogicFuncProps } from '../../../router';
import { Aria2Application } from '../../../../aria2/Aria2Application';
import { aria2Logger } from '../../../../logger';

/**
 * 退出Aria2应用程序请求参数
 */
interface QuitAria2AppRequest {
  // 暂无特定参数
}

type QuitAria2AppProps = LogicFuncProps<QuitAria2AppRequest, void>;

/**
 * 退出Aria2应用程序
 * 优雅关闭Aria2引擎和清理资源
 */
export default async function quitAria2App(_props: QuitAria2AppProps): Promise<void> {
  aria2Logger.info('[Aria2-Server] 开始退出Aria2应用程序');

  // 退出Aria2应用程序
  await Aria2Application.quit();

  aria2Logger.info('[Aria2-Server] Aria2应用程序退出成功');
}
