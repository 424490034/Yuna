import type { LogicFuncProps } from '../nodeServer/router';
import { BridgeError } from './errors';

/** 本地受信请求头 */
export const LOCAL_BRIDGE_HEADER = 'x-yuna-bridge-local';

/**
 * 校验来自应用内渲染进程的请求
 * 自定义头会触发浏览器预检，阻止跨站请求伪造
 * @param props 路由参数
 */
export const assertLocalRequest = (
  props: LogicFuncProps<unknown, unknown>,
): void => {
  if (props.requestBody.get(LOCAL_BRIDGE_HEADER) !== '1') {
    throw new BridgeError('origin-rejected', '请求来源未授权', 403);
  }
};
