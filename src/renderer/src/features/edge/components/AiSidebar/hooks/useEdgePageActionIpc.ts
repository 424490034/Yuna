// info F37-AI浏览器智能体 Renderer 端 IPC 监听 Hook
// info 负责：注册会话、监听 main process 的页面操作/截图请求、调用 PageOperator 执行并回传结果
// info 感知逻辑已统一到主进程的 PageControllerBridge（page-agent IIFE），不走 IPC/renderer
// info 对齐架构设计文档 2.4 节 renderer 端实现要求
// info 通过 preload 暴露的 window.electron.ipcRenderer 与主进程通信，渲染进程禁止直接 import 'electron'

import { useEffect, useRef } from 'react';
import type { EdgeWebViewRef } from '../../EdgeWebView';
import type {
  EdgeIpcRequest,
  EdgeIpcActionResponse,
  EdgeIpcScreenshotResponse,
} from '../types/edgeIpc';
import { getPageOperator } from '../utils/pageOperator';

import {
  createHighlightScript,
  createHighlightRemoveScript,
} from '../utils/highlightScript';

// info IPC 通道常量（与 edgeIpcBridge.ts 保持一致）
const EDGE_IPC_CHANNEL = {
  ACTION_REQUEST: 'edge:page-action',
  SCREENSHOT_REQUEST: 'edge:page-screenshot',
  ACTION_RESULT: 'edge:page-action-result',
  SCREENSHOT_RESULT: 'edge:page-screenshot-result',
} as const;

// info 控制通道（与 edgeIpcBridge.ts 保持一致）
const EDGE_CONTROL_CHANNEL = {
  REGISTER_SESSION: 'edge:register-session',
  UNREGISTER_SESSION: 'edge:unregister-session',
  // info F37 BLK-4 修复：新增导航/销毁事件通知通道
  NAVIGATION_OCCURRED: 'edge:navigation-occurred',
  WEBVIEW_DESTROYED: 'edge:webview-destroyed',
} as const;

// info Hook 参数
interface UseEdgePageActionIpcParams {
  // info 页面操作路由键（当前值为 tabId，对应 bridge 的 conversationId 字段，用于关联 webContents 与被操作 tab）
  conversationId: string;
  // info WebView 引用获取函数（返回 EdgeWebViewRef 或 null）
  getWebViewRef: () => EdgeWebViewRef | null;
}

/**
 * F37 Renderer 端 IPC 监听 Hook
 * 在 AiSidebar 组件挂载时注册会话并监听 main process 的页面操作请求
 * 卸载时注销会话并移除监听器
 */
export function useEdgePageActionIpc(params: UseEdgePageActionIpcParams): void {
  const { conversationId, getWebViewRef } = params;

  // info 使用 ref 保存最新的 getWebViewRef，避免 effect 频繁重建
  const getWebViewRefRef = useRef(getWebViewRef);
  getWebViewRefRef.current = getWebViewRef;

  useEffect(() => {
    if (!conversationId) {
      return;
    }

    // info 构建稳定的 webViewRef 对象（适配 PageOperator/PagePerceiver 的 RefObject 接口）
    const stableWebViewRef: React.RefObject<EdgeWebViewRef | null> = {
      get current() {
        return getWebViewRefRef.current();
      },
    };

    // info 1. 注册会话（建立 conversationId → webContents 映射）
    // info webContentsId 不在此处传递（此时 webview 可能还没 dom-ready，调用 getWebContentsId 会抛异常）
    // info webContentsId 由后续 dom-ready 事件异步上传（见下方 sendWebContentsId）
    window.electron?.ipcRenderer
      .invokeMessage(EDGE_CONTROL_CHANNEL.REGISTER_SESSION, [
        { conversationId, tabId: conversationId },
      ])
      .catch((err: unknown) => {
        // eslint-disable-next-line no-console
        console.error('[useEdgePageActionIpc] 注册会话失败:', err);
      });

    // info 2. 页面操作请求处理器（main → renderer）
    // info preload 的 on 会剥离 event 参数，回调签名仅包含业务参数
    const handleActionRequest = async (
      request: EdgeIpcRequest,
    ): Promise<void> => {
      const pageOperator = getPageOperator();
      const response: EdgeIpcActionResponse = {
        requestId: request.requestId,
        success: false,
      };

      try {
        // info 根据 action 类型调用 PageOperator 执行
        // info 'perceive'/'screenshot' 不应通过 action 通道到达（走各自独立通道），防御性检查
        if (request.action === 'perceive' || request.action === 'screenshot') {
          throw new Error(
            `${request.action} 操作不应通过 page-action 通道调用`,
          );
        }

        // info highlight 操作：注入/移除元素索引标签（对齐 page-agent highlight）
        if (request.action === 'highlight') {
          const webViewRef = stableWebViewRef.current;
          if (!webViewRef) {
            throw new Error('WEBVIEW_NOT_READY');
          }
          if (request.highlightRemove) {
            await webViewRef.executePageAction(
              'highlight',
              createHighlightRemoveScript(),
            );
          } else {
            await webViewRef.executePageAction(
              'highlight',
              createHighlightScript(request.highlightElements ?? []),
            );
          }
          response.success = true;
          response.result = {
            success: true,
            action: 'highlight',
            removed: request.highlightRemove,
          };
          window.electron?.ipcRenderer.sendMessage(
            EDGE_IPC_CHANNEL.ACTION_RESULT,
            [response],
          );
          return;
        }

        const result = await pageOperator.execute(
          stableWebViewRef,
          request.action,
          {
            selector: request.selector,
            text: request.text,
            clearBefore: request.clearBefore,
            useNativeSetter: request.useNativeSetter,
            value: request.value,
            direction: request.direction as
              'up' | 'down' | 'left' | 'right' | undefined,
            amount: request.amount,
            key: request.key,
          },
        );

        // info 成功响应
        response.success = !('errorCode' in result);
        if (response.success) {
          response.result = result;
        } else {
          response.error = (result as { error: string }).error;
        }
      } catch (err) {
        response.error = err instanceof Error ? err.message : String(err);
      }

      // info 回传操作结果
      window.electron?.ipcRenderer.sendMessage(EDGE_IPC_CHANNEL.ACTION_RESULT, [
        response,
      ]);
    };

    // info 3. 页面截图请求处理器（main → renderer，F37 新增）
    const handleScreenshotRequest = async (
      request: EdgeIpcRequest,
    ): Promise<void> => {
      const response: EdgeIpcScreenshotResponse = {
        requestId: request.requestId,
        success: false,
      };

      try {
        // info 调用 EdgeWebViewRef.captureScreenshot 捕获 webview 当前可视区域
        const result = await stableWebViewRef.current?.captureScreenshot();
        if (result && result.success) {
          // info 截图修复：不走 sendMessage 回传 dataUrl（IPC 大 payload 可能损坏），
          // info 改为通过 invokeMessage 让主进程直接保存文件，IPC 只传文件路径（小字符串）
          const fileName = `webview-${Date.now()}.png`;
          const saveResult = (await window.electron?.ipcRenderer.invokeMessage(
            'edge:save-screenshot-file',
            [result.dataUrl, fileName],
          )) as { success: boolean; filePath?: string; error?: string };

          if (saveResult?.success && saveResult.filePath) {
            response.success = true;
            response.filePath = saveResult.filePath;
            response.width = result.width;
            response.height = result.height;
          } else {
            response.error = saveResult?.error || '截图保存失败';
          }
        } else {
          response.error = result?.error || '页面截图失败';
        }
      } catch (err) {
        response.error = err instanceof Error ? err.message : String(err);
      }

      // info 回传截图结果（仅含文件路径，不含 dataUrl）
      window.electron?.ipcRenderer.sendMessage(
        EDGE_IPC_CHANNEL.SCREENSHOT_RESULT,
        [response],
      );
    };

    // info 注册监听器，preload 的 on 返回取消订阅函数（类型上可能为 undefined，需兜底）
    const unsubscribeAction =
      window.electron?.ipcRenderer.on(
        EDGE_IPC_CHANNEL.ACTION_REQUEST,
        (request: unknown) => {
          void handleActionRequest(request as EdgeIpcRequest);
        },
      ) ?? (() => {});
    const unsubscribeScreenshot =
      window.electron?.ipcRenderer.on(
        EDGE_IPC_CHANNEL.SCREENSHOT_REQUEST,
        (request: unknown) => {
          void handleScreenshotRequest(request as EdgeIpcRequest);
        },
      ) ?? (() => {});
    // info F37 BLK-4 修复：监听 WebView 导航/销毁事件，通知 main process 清理索引
    const handleDidNavigate = (): void => {
      window.electron?.ipcRenderer.sendMessage(
        EDGE_CONTROL_CHANNEL.NAVIGATION_OCCURRED,
        [{ conversationId }],
      );
    };
    // info WebView 销毁时清理所有资源
    const handleDidDestroy = (): void => {
      window.electron?.ipcRenderer.sendMessage(
        EDGE_CONTROL_CHANNEL.WEBVIEW_DESTROYED,
        [{ conversationId }],
      );
    };

    // info 向 main 进程发送 webview 真实 webContentsId
    // info webview 的 webContents 是异步创建的，必须等 dom-ready 事件后才能调用 getWebContentsId()
    // info 否则会抛 "The WebView must be attached to the DOM and the dom-ready event emitted" 异常
    // info did-attach 事件虽然更早，但在 dom-ready 之前调用 getWebContentsId 仍会抛异常
    const sendWebContentsId = (): void => {
      try {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const wv = stableWebViewRef.current?.getWebviewElement?.() as any;
        const wcId = wv?.getWebContentsId?.() as number | undefined;
        if (wcId) {
          window.electron?.ipcRenderer.sendMessage(
            'edge:update-webview-contents',
            [{ conversationId, webContentsId: wcId }],
          );
        }
      } catch {
        // info webview 尚未 dom-ready，忽略（dom-ready 事件会再次触发）
      }
    };

    // info 异步等待 WebView 元素就绪后注册事件监听和发送 webContentsId
    // info EdgeWebView 的 webview DOM 元素在 useEffect 中异步创建（createElement + appendChild），
    // info 而 useEdgePageActionIpc 的 effect 可能在 webview 创建前就已执行，因此需要轮询等待
    let destroyed = false;
    const MAX_WEBVIEW_WAIT_MS = 10000;
    const WEBVIEW_POLL_MS = 300;

    const trySetupWebview = (): boolean => {
      const webview = stableWebViewRef.current?.getWebviewElement?.();
      if (!webview) return false;

      webview.addEventListener('did-navigate', handleDidNavigate);
      webview.addEventListener('did-navigate-in-page', handleDidNavigate);
      webview.addEventListener('did-destroy', handleDidDestroy);
      // info 尝试立即发送（tab 切换时 webview 可能已 dom-ready）
      sendWebContentsId();
      // info dom-ready: webview 内容加载完成，getWebContentsId 可安全调用
      webview.addEventListener('dom-ready', sendWebContentsId);
      return true;
    };

    if (!trySetupWebview()) {
      const pollStartTime = Date.now();
      const pollTimer = setInterval(() => {
        if (destroyed) {
          clearInterval(pollTimer);
          return;
        }
        if (Date.now() - pollStartTime >= MAX_WEBVIEW_WAIT_MS) {
          clearInterval(pollTimer);
          console.warn(
            `[debug-edge] useEdgePageActionIpc webview 等待超时 (${MAX_WEBVIEW_WAIT_MS}ms): conversationId=${conversationId}`,
          );
          return;
        }
        if (trySetupWebview()) {
          clearInterval(pollTimer);
        }
      }, WEBVIEW_POLL_MS);
    }

    // info 4. 卸载时清理：注销会话 + 移除监听器
    return () => {
      destroyed = true; // info 终止轮询
      unsubscribeAction();
      unsubscribeScreenshot();

      // info F37 BLK-4 修复：移除 WebView 事件监听
      const wv = stableWebViewRef.current?.getWebviewElement?.();
      if (wv) {
        wv.removeEventListener('did-navigate', handleDidNavigate);
        wv.removeEventListener('did-navigate-in-page', handleDidNavigate);
        wv.removeEventListener('did-destroy', handleDidDestroy);
        wv.removeEventListener('dom-ready', sendWebContentsId);
      }

      window.electron?.ipcRenderer
        .invokeMessage(EDGE_CONTROL_CHANNEL.UNREGISTER_SESSION, [
          { conversationId },
        ])
        .catch((err: unknown) => {
          // eslint-disable-next-line no-console
          console.error('[useEdgePageActionIpc] 注销会话失败:', err);
        });
    };
  }, [conversationId]);
}
