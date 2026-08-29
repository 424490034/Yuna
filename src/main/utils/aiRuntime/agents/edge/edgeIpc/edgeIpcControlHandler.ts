import { BrowserWindow, ipcMain } from 'electron';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import { aiLogger } from '../../../../logger';
import { EDGE_CONTROL_CHANNEL } from './edgeIpcTypes';
import type { RegisterSessionParams, UnregisterSessionParams } from './edgeIpcTypes';
import type { EdgeIpcBridge } from './edgeIpcBridge';
import { getEdgePreloadPath, getEdgeViewEmulator } from '../edgePlaywright/edgePlaywrightWire';
import { ensureWebViewHostHandler } from './edgeWebViewHost';
import { CACHE_PATH } from '../../../../../config/folderAssets';

// info 控制通道 handler 注册标志
let controlHandlerRegistered = false;

/**
 * 确保控制通道 handler 已注册
 * @param getBridge 获取 EdgeIpcBridge 单例的函数（避免循环依赖）
 */
export function ensureControlHandler(getBridge: () => EdgeIpcBridge): void {
  if (controlHandlerRegistered) {
    return;
  }

  // info 注册会话 handler（初始使用 event.sender；渲染进程稍后通过
  // info edge:update-webview-contents 上传 webview 真实 webContentsId）
  ipcMain.handle(
    EDGE_CONTROL_CHANNEL.REGISTER_SESSION,
    (event, params: RegisterSessionParams) => {
      const { conversationId } = params;
      const window = BrowserWindow.fromWebContents(event.sender);
      if (!window) {
        return { success: false, error: '无法获取 BrowserWindow' };
      }
      const bridge = getBridge();
      bridge.registerSession(conversationId, window, event.sender);
      return { success: true };
    },
  );

  // info 更新 webview 的真实 webContentsId（渲染进程在 did-attach/dom-ready 后调用）
  // info webview 的 webContents 是异步创建的，注册会话时可能还没 attach
  // info 渲染进程通过 sendMessage（ipcRenderer.send）发送，此处用 ipcMain.on 接收
  ipcMain.on(
    'edge:update-webview-contents',
    (_event, params: { conversationId: string; webContentsId: number }) => {
      const { conversationId, webContentsId } = params;
      if (!webContentsId) return;
      const bridge = getBridge();
      bridge.updateWebviewWebContentsId(conversationId, webContentsId);
      aiLogger.info(
        `[EdgeIpcBridge] 更新 webview webContents: conversationId=${conversationId}, id=${webContentsId}`,
      );
    },
  );

  // info 注销会话 handler
  ipcMain.handle(
    EDGE_CONTROL_CHANNEL.UNREGISTER_SESSION,
    (_event, params: UnregisterSessionParams) => {
      getBridge().unregisterSession(params.conversationId);
      return { success: true };
    },
  );

  // info 监听 WebView 销毁事件，清理会话映射资源
  ipcMain.on(EDGE_CONTROL_CHANNEL.WEBVIEW_DESTROYED, (_event, params: { conversationId: string }) => {
    const { conversationId } = params;
    // info WebView 销毁时清理该会话的桥接映射
    getBridge().unregisterSession(conversationId);
    aiLogger.info(`[EdgeIpcBridge] WebView 销毁，已清理资源: conversationId=${conversationId}`);
  });

  // info F37 预分配 tabKey：前端创建 tab 前调用，后端提前知晓（消除注册延迟）
  ipcMain.handle('edge:reserve-tab-key', () => {
    const key = getBridge().reserveTabKey();
    return { success: true, tabId: key };
  });

  // info 查询 webview preload 脚本路径（渲染端创建 webview 时注入到 webview.preload）
  ipcMain.handle('edge:get-preload-path', () => {
    try {
      return { success: true, preloadPath: getEdgePreloadPath() };
    } catch (err) {
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  // info 渲染端布局上报：webview 容器尺寸/缩放变化时驱动设备仿真重放
  // info 对齐 VS Code browserView.layout：emulator.applyScreenEmulation(容器尺寸, emulation.scale, hostZoom)
  ipcMain.on(
    'edge:apply-screen-emulation',
    (
      _event,
      params: {
        webContentsId: number;
        containerWidth: number;
        containerHeight: number;
        scale: number;
        hostZoom: number;
      },
    ) => {
      const { webContentsId, containerWidth, containerHeight, scale, hostZoom } = params;
      if (!webContentsId) {
        return;
      }
      const emulator = getEdgeViewEmulator(webContentsId);
      if (!emulator) {
        return;
      }
      emulator.applyScreenEmulation(containerWidth, containerHeight, scale, hostZoom);
    },
  );

  // info F37 调试：转发注入脚本的 console.log（[F37-INJECT] 前缀）到主日志，排查 executeJavaScript 失败
  ipcMain.on('edge:debug-log', (_event, msg: string) => {
    aiLogger.info(`[edge-guest] ${msg}`);
  });

  // info WebContentsView 内核 PoC：bounds 上报与视图托管控制通道
  ensureWebViewHostHandler();

  // info 截图保存：渲染进程已生成 JPEG，主进程直接提取 base64 写文件（不经 nativeImage 重新解码，避免 JPEG dataUrl 解码失败）
  ipcMain.handle('edge:save-screenshot-file', async (_event, dataUrl: string, fileName: string) => {
    try {
      const match = dataUrl.match(/^data:image\/[a-zA-Z]+;base64,(.+)$/);
      if (!match || !match[1]) {
        return { success: false, error: '截图数据为空' };
      }
      const buf = Buffer.from(match[1], 'base64');
      if (buf.length === 0) {
        return { success: false, error: '截图数据为空' };
      }
      await fs.mkdir(CACHE_PATH, { recursive: true });
      const filePath = path.join(CACHE_PATH, fileName);
      await fs.writeFile(filePath, buf);
      return { success: true, filePath };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return { success: false, error: message };
    }
  });

  // info 截图保存（Uint8Array 直写）：绕过 base64 编解码，避免大文件 IPC 传输失真
  ipcMain.handle('edge:save-screenshot-buffer', async (_event, buffer: Uint8Array, fileName: string) => {
    try {
      if (!buffer || buffer.length === 0) {
        return { success: false, error: '截图数据为空' };
      }
      await fs.mkdir(CACHE_PATH, { recursive: true });
      const filePath = path.join(CACHE_PATH, fileName);
      await fs.writeFile(filePath, Buffer.from(buffer));
      return { success: true, filePath };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return { success: false, error: message };
    }
  });

  controlHandlerRegistered = true;
  aiLogger.info('[EdgeIpcBridge] 控制通道 handler 已注册（register/unregister/destroy）');
}
