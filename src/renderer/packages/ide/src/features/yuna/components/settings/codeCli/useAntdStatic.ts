/**
 * useAntdStatic — antd App 上下文桥
 * 统一提供上下文化的 message/modal 句柄，主题与容器随 ConfigProvider，供设置面板各组件共用
 */
import { App } from 'antd';
import type { MessageInstance } from 'antd/es/message/interface';
import type { HookAPI } from 'antd/es/modal/useModal';

/** 获取上下文化的 antd 静态方法（message/modal），必须在 AntdApp 包裹内使用 */
export function useAntdStatic(): { message: MessageInstance; modal: HookAPI } {
  // info antd App 上下文句柄
  const staticFn = App.useApp();
  return { message: staticFn.message, modal: staticFn.modal };
}
