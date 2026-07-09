/* eslint-disable @typescript-eslint/no-empty-object-type */
import { LogicFuncProps } from '../../../router';
import { Aria2Application } from '../../../../aria2/Aria2Application';
import { aria2Logger } from '../../../../logger';

/**
 * 初始化Aria2应用程序请求参数
 */
export interface InitAria2AppRequest {
  // 暂无特定参数
}

type InitAria2AppProps = LogicFuncProps<InitAria2AppRequest, void>;

/**
 * 初始化Aria2应用程序
 * 启动Aria2下载引擎和相关服务
 */
export default async function initAria2App(_props: InitAria2AppProps): Promise<void> {
  aria2Logger.info('[Aria2-Server] 开始初始化Aria2应用程序');

  // 初始化Aria2应用程序
  Aria2Application.init();

  aria2Logger.info('[Aria2-Server] Aria2应用程序初始化成功');
}
