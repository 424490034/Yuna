// info 面板对话桥的具体接线：把纯核心接到 IDE Agent（chatRpc/线程事件）与模型目录
// info 传输层（回环 WS）只需提供 sink 发送出站帧，并调用 core.handleInboundFrame

import {
  createPanelChatBridgeCore,
  buildPanelModelsFromSettings,
  type PanelChatBridgeCore,
  type PanelChatModel,
  type PanelChatPorts,
  type PanelOpenInput,
  type PanelOutboundFrame,
  type PanelPastSession,
  type PanelSendImage,
  type PanelSendInput,
} from './panelChatBridgeCore';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';

import {
  createPanelChatThread,
  listPanelThreads,
  startChatSend,
} from '../../../nodeServer/server/ideAsync/chatRpc';
import { abortIdeChat, addIdeChatEventObserver } from '../chat/ideChatService';
import {
  getYunaAttachmentDir,
  writeYunaAttachmentBuffer,
} from '../../../nodeServer/server/ideAsync/yunaImageAttachmentCore';
import { buildImageRefPart, type ImageRefPart } from './panelImageParts';
import { createHash } from 'node:crypto';
import { app, nativeTheme } from 'electron';
import { resolvePanelTheme, type PanelTheme } from './panelTheme';
import { subscribePanelTheme } from './panelThemeBus';
import { readIdeSettingsFromDisk } from '../../../nodeServer/server/ideAsync/settingsRpc';

/** 面板对话桥实例 */
export interface PanelChatBridge {
  /** 纯逻辑核心：处理入站帧、路由事件 */
  core: PanelChatBridgeCore;
  /** 释放订阅与状态 */
  dispose(): void;
}

/** 面板对话桥创建入参 */
export interface PanelChatBridgeOptions {
  /** 出站帧发送（由传输层提供，如 WS send） */
  sink: (frame: PanelOutboundFrame) => void;
  /** 发起窗口标识，缺省 browser-panel */
  yunaWinId?: string;
}

/** 侧栏对话专属工作区根（进程内固定，首次解析后不再变化） */
let dedicatedWorkspaceRoot: string | null = null;

/** 侧栏对话专属工作区目录名（userData 下，与任何 IDE 窗口工作区隔离） */
const PANEL_WORKSPACE_DIR_NAME = 'browser-panel-workspace';

/**
 * 解析侧栏对话专属工作区根：固定为 userData 下独立目录（不存在则创建），
 * 仅环境变量显式覆盖；不再借用最近登记的 IDE 窗口根，避免历史会话跨工作区串台
 * @returns 工作区根绝对路径
 */
function resolvePanelWorkspaceRoot(): string {
  if (dedicatedWorkspaceRoot) {
    return dedicatedWorkspaceRoot;
  }
  const envRoot =
    typeof process.env.YUNA_PANEL_WORKSPACE === 'string'
      ? process.env.YUNA_PANEL_WORKSPACE.trim()
      : '';
  if (envRoot) {
    dedicatedWorkspaceRoot = envRoot;
    return dedicatedWorkspaceRoot;
  }
  let baseDir = '';
  try {
    baseDir = app.getPath('userData');
  } catch {
    // info app 未就绪（如测试环境）时回落用户主目录
    baseDir = os.homedir();
  }
  const root = path.join(baseDir, PANEL_WORKSPACE_DIR_NAME);
  try {
    fs.mkdirSync(root, { recursive: true });
  } catch {
    // info 目录创建失败不阻断建会（线程按根路径登记，落盘由消息写入时兜底）
  }
  dedicatedWorkspaceRoot = root;
  return dedicatedWorkspaceRoot;
}

/**
 * 由 MIME 推断截图扩展名
 * @param mimeType 图片 MIME
 * @returns 文件扩展名（未知回落 png）
 */
function extensionForMime(mimeType: string): string {
  if (mimeType === 'image/jpeg') {
    return 'jpg';
  }
  if (mimeType === 'image/webp') {
    return 'webp';
  }
  if (mimeType === 'image/gif') {
    return 'gif';
  }
  return 'png';
}

/**
 * 将首张面板截图落盘为 yuna 附件，返回虚拟路径
 * @param images 面板随消息发送的图片附件
 * @returns 截图虚拟路径；无图片或落盘失败返回 undefined
 */
async function persistPanelScreenshot(images?: PanelSendImage[]): Promise<string | undefined> {
  const first = images && images[0];
  if (!first) {
    return undefined;
  }
  try {
    const buffer = Buffer.from(first.data, 'base64');
    if (buffer.length === 0) {
      return undefined;
    }
    return await writeYunaAttachmentBuffer(
      getYunaAttachmentDir(),
      buffer,
      `panel-capture.${extensionForMime(first.mimeType)}`,
    );
  } catch {
    return undefined;
  }
}

/**
 * 将面板上传图片落盘并构造 image_ref 部件
 * @param uploads 上传图片附件
 * @returns image_ref 部件数组（落盘失败项跳过）
 */
async function buildPanelUploadParts(uploads?: PanelSendImage[]): Promise<ImageRefPart[]> {
  if (!uploads || uploads.length === 0) {
    return [];
  }
  const parts: ImageRefPart[] = [];
  for (const upload of uploads) {
    try {
      const buffer = Buffer.from(upload.data, 'base64');
      if (buffer.length === 0) {
        continue;
      }
      const relPath = await writeYunaAttachmentBuffer(
        getYunaAttachmentDir(),
        buffer,
        `panel-upload.${extensionForMime(upload.mimeType)}`,
      );
      const sha256 = createHash('sha256').update(buffer).digest('hex');
      parts.push(
        buildImageRefPart({
          relPath,
          mimeType: upload.mimeType,
          sizeBytes: buffer.length,
          sha256,
        }),
      );
    } catch {
      // info 单张失败不影响其它图片
    }
  }
  return parts;
}

/** 读取 IDE 外观配置并解析为面板主题 */
function readPanelTheme(): PanelTheme {
  const settings = readIdeSettingsFromDisk();
  const ui =
    settings && typeof settings.ui === 'object' && settings.ui !== null
      ? (settings.ui as Record<string, unknown>)
      : {};
  return resolvePanelTheme({
    colorMode: ui.colorMode,
    accentColor: ui.accentColor,
    backgroundColor: ui.backgroundColor,
    foregroundColor: ui.foregroundColor,
    systemDark: nativeTheme.shouldUseDarkColors,
  });
}

/**
 * 创建面板对话桥并订阅 IDE 线程事件
 * @param options 出站发送与窗口标识
 * @returns 对话桥实例
 */
export function createPanelChatBridge(options: PanelChatBridgeOptions): PanelChatBridge {
  const yunaWinId = options.yunaWinId ?? 'browser-panel';
  const ports: PanelChatPorts = {
    async createThread(input: PanelOpenInput): Promise<{ sessionKey: string; workspaceRoot: string }> {
      // info 侧栏恒用插件专属工作区（面板传入 cwd 忽略），保证建会与历史列表同一根
      const workspaceRoot = resolvePanelWorkspaceRoot();
      const created = await createPanelChatThread({
        cwd: workspaceRoot,
        title: input.title,
        yunaWinId,
        ...(input.resume ? { resume: input.resume } : {}),
      });
      return { sessionKey: created.sessionKey, workspaceRoot };
    },
    async send(input: PanelSendInput): Promise<void> {
      // info 截图随消息：落盘为 yuna 附件后按特性信封 screenshotId 附带
      const screenshotId = await persistPanelScreenshot(input.images);
      // info 上传图片：落盘并构造 image_ref 部件随消息 parts 传递
      const parts = await buildPanelUploadParts(input.uploads);
      startChatSend(yunaWinId, {
        threadId: input.sessionKey,
        text: input.text,
        ...(input.model ? { modelId: input.model } : {}),
        ...(screenshotId
          ? { featureType: 'browser', featureContext: { screenshotId } }
          : {}),
        ...(parts.length > 0 ? { parts } : {}),
      });
    },
    async abort(sessionKey: string): Promise<void> {
      abortIdeChat(sessionKey);
    },
    async listModels(): Promise<PanelChatModel[]> {
      // info 读设置快照模型域（含平台落库 ocm- 条目），与 IDE 面板选择器使用同一数据；
      // info key 取条目 id，发送链 resolveIdeModelRuntimeConfig 可直接解析
      return buildPanelModelsFromSettings(readIdeSettingsFromDisk());
    },
    async listPastSessions(): Promise<PanelPastSession[]> {
      // info 历史会话仅取插件专属工作区线程（与建会同一根，忽略面板传入 cwds）
      const root = resolvePanelWorkspaceRoot();
      const items = listPanelThreads(root);
      return items.map((item) => ({
        id: item.id,
        cwd: root,
        title: item.title,
        prompt: item.prompt,
        modified: item.modified,
      }));
    },
    getTheme(): PanelTheme {
      return readPanelTheme();
    },
  };
  const core = createPanelChatBridgeCore(ports, options.sink);
  const unsubscribe = addIdeChatEventObserver((payload) => core.onChatEvent(payload));
  const unsubscribeTheme = subscribePanelTheme(() => core.pushTheme(readPanelTheme()));
  return {
    core,
    dispose(): void {
      unsubscribe();
      unsubscribeTheme();
      core.dispose();
    },
  };
}
