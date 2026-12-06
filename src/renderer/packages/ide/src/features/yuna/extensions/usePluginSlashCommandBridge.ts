/**
 * usePluginSlashCommandBridge — 插件斜杠命令执行事件桥（渲染层）。
 *
 * dsh 插件客户端经 ctx.remote.commands.execute 请求执行斜杠命令时派发
 * yuna:plugin-slash-command 窗口事件；本 hook 在宿主侧订阅该事件并回调
 * （通常接入输入框：把命令文本插入当前会话的 composer）。
 */
import { useEffect, useRef } from 'react';

import { PLUGIN_SLASH_COMMAND_EVENT, type PluginSlashCommandDetail } from './dshRuntime/dshContextShim';

/** 命令执行回调 */
export type PluginSlashCommandHandler = (detail: PluginSlashCommandDetail) => void;

/**
 * 订阅插件斜杠命令执行事件
 *
 * @param handler 命令执行回调（插入 composer 等）
 */
export function usePluginSlashCommandBridge(handler: PluginSlashCommandHandler): void {
  // info 回调经 ref 透传：监听器全程只挂一次，回调身份变化不重挂
  const handlerRef = useRef<PluginSlashCommandHandler>(handler);
  useEffect(() => {
    handlerRef.current = handler;
  }, [handler]);

  useEffect(() => {
    const listener = (event: Event): void => {
      const detail = (event as CustomEvent<PluginSlashCommandDetail>).detail;
      if (detail && typeof detail.text === 'string') {
        handlerRef.current(detail);
      }
    };
    window.addEventListener(PLUGIN_SLASH_COMMAND_EVENT, listener);
    return () => {
      window.removeEventListener(PLUGIN_SLASH_COMMAND_EVENT, listener);
    };
  }, []);
}
