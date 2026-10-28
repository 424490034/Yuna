// info Edge 截图 Hook：截取当前页面 → 落盘到 yuna 附件目录 → 暴露一次性截图标识
import { useCallback, useEffect, useRef, useState } from 'react';
import type { EdgeWebViewRef } from '../../EdgeWebView';
import type { EdgeScreenshotApi } from '../types';

// info Hook 入参
export interface UseEdgeScreenshotParams {
  // info 当前标签页 id（切换时清理已附加截图）
  tabId?: string | null;
  // info 读取当前 WebView 引用（无页面时返回 null）
  getWebViewRef?: () => EdgeWebViewRef | null;
}

// info 附件落盘响应
interface SaveAttachmentResponse {
  // info 是否成功
  ok?: boolean;
  // info 虚拟相对路径
  relPath?: string;
  // info 失败原因
  error?: string;
}

// info 从 dataURL 提取 base64 载荷
function extractBase64(dataUrl: string): string | null {
  const commaIndex = dataUrl.indexOf(',');
  if (commaIndex < 0) {
    return null;
  }
  const payload = dataUrl.slice(commaIndex + 1);
  return payload.length > 0 ? payload : null;
}

// info Edge 截图状态与动作
export function useEdgeScreenshot(params: UseEdgeScreenshotParams): EdgeScreenshotApi {
  const { tabId } = params;

  // info 读取 WebView 引用（保持引用最新且不重建截图回调）
  const getWebViewRefRef = useRef(params.getWebViewRef);
  getWebViewRefRef.current = params.getWebViewRef;

  // info 已附加截图虚拟路径（一次性）
  const [screenshotId, setScreenshotId] = useState<string | null>(null);
  // info 截图进行中
  const [capturing, setCapturing] = useState(false);
  // info 最近一次失败原因
  const [error, setError] = useState<string | null>(null);

  // info 防并发与卸载写入守卫
  const capturingRef = useRef(false);
  const mountedRef = useRef(true);
  // info 当前标签页（切换时作废旧标签截图）
  const tabIdRef = useRef<string | null>(tabId ?? null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // info 标签页切换：清理旧标签已附加截图与错误
  useEffect(() => {
    const nextTabId = tabId ?? null;
    if (tabIdRef.current === nextTabId) {
      return;
    }
    tabIdRef.current = nextTabId;
    setScreenshotId(null);
    setError(null);
  }, [tabId]);

  // info 清空已附加截图（发送成功后由会话层调用）
  const clear = useCallback(() => {
    setScreenshotId(null);
    setError(null);
  }, []);

  // info 截取当前页面并落盘为附件
  const capture = useCallback(async () => {
    if (capturingRef.current) {
      return;
    }
    const webViewRef = getWebViewRefRef.current?.();
    if (!webViewRef) {
      setError('页面未就绪，无法截图');
      return;
    }
    const shell = window.yunaShell;
    if (!shell) {
      setError('会话未就绪，无法保存截图');
      return;
    }

    capturingRef.current = true;
    setCapturing(true);
    setError(null);
    const captureTabId = tabIdRef.current;
    try {
      const result = await webViewRef.captureScreenshot();
      if (!result.success) {
        setError(`截图失败：${result.error}`);
        return;
      }
      const base64 = extractBase64(result.dataUrl);
      if (!base64) {
        setError('截图数据无效');
        return;
      }
      const response = (await shell.invoke('workspace:saveAttachment', {
        base64,
        fileName: `edge-screenshot-${Date.now()}.png`,
      })) as SaveAttachmentResponse | undefined;
      if (!response?.ok || typeof response.relPath !== 'string') {
        setError('截图保存失败');
        return;
      }
      // info 截图落盘期间切换标签：丢弃旧标签结果
      if (!mountedRef.current || tabIdRef.current !== captureTabId) {
        return;
      }
      setScreenshotId(response.relPath);
    } catch {
      setError('截图失败');
    } finally {
      capturingRef.current = false;
      if (mountedRef.current) {
        setCapturing(false);
      }
    }
  }, []);

  return { screenshotId, capturing, error, capture, clear };
}
