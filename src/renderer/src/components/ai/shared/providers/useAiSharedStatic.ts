// info AI shared 主题化反馈实例桥
// info XProviderWrapper 内的 StaticFeedbackBinder 在挂载时把 antd App 上下文的主题化实例
// info 绑定到本模块，组件与普通 ts 模块统一通过 getAiSharedStatic 获取；
// info 上下文缺失时（如单测 mock Provider）回退 antd 静态方法，保证功能可用

import { message as staticMessage, Modal as staticModal, App as AntdApp } from 'antd';

// info 主题化弹框实例类型（兼容 antd 静态 Modal 与 App.useApp 的 HookAPI）
type FeedbackModal = typeof staticModal | ReturnType<typeof AntdApp.useApp>['modal'];

// info 主题化消息提示实例类型（兼容 antd 静态 message 与 App.useApp 实例）
type FeedbackMessage = typeof staticMessage | ReturnType<typeof AntdApp.useApp>['message'];

// info 已绑定的主题化弹框实例
let boundModal: FeedbackModal | undefined;
// info 已绑定的主题化消息提示实例
let boundMessage: FeedbackMessage | undefined;

/**
 * 绑定主题化反馈实例（由 Provider 内部组件调用）。
 */
export const bindAiSharedFeedback = (
  modal?: FeedbackModal,
  message?: FeedbackMessage,
): void => {
  boundModal = modal;
  boundMessage = message;
};

/**
 * 获取跟随局部主题的 modal/message 实例（含静态回退）。
 * 可在任意模块中调用，不依赖 React 上下文。
 */
export const getAiSharedStatic = (): {
  // info 弹框实例（confirm/info/warning 等）
  modal: FeedbackModal;
  // info 全局提示实例（success/warning/error 等）
  message: FeedbackMessage;
} => ({
  // 无绑定实例时回退静态弹框
  modal: boundModal ?? staticModal,
  // 无绑定实例时回退静态消息
  message: boundMessage ?? staticMessage,
});

/**
 * useAiSharedStatic — 组件内获取跟随局部主题的 modal/message 实例。
 * 必须位于 XProviderWrapper 子树内才能获得主题化实例。
 */
export const useAiSharedStatic = (): ReturnType<typeof getAiSharedStatic> =>
  getAiSharedStatic();
