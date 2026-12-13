// info 面板对话桥的具体接线：把纯核心接到 IDE Agent（chatRpc/线程事件）与模型目录
// info 传输层（回环 WS）只需提供 sink 发送出站帧，并调用 core.handleInboundFrame

import {
  createPanelChatBridgeCore,
  type PanelChatBridgeCore,
  type PanelChatModel,
  type PanelChatPorts,
  type PanelOpenInput,
  type PanelOutboundFrame,
  type PanelSendInput,
} from './panelChatBridgeCore';
import os from 'node:os';

import { createPanelChatThread, startChatSend } from '../../../nodeServer/server/ideAsync/chatRpc';
import { abortIdeChat, addIdeChatEventObserver } from '../chat/ideChatService';
import { readModelsCatalog } from '../../../nodeServer/server/openclaw/models/catalog';
import { listRegisteredWindowRoots } from '../../../nodeServer/server/ideAsync/workspaceWindowRootRegistry';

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

/**
 * 把目录条目映射为面板模型（key 取 provider/id，id 去 provider 前缀）
 * @param item 目录条目
 * @returns 面板模型；缺 provider 时返回 null
 */
function toPanelModel(item: { id: string; provider?: string; name?: string }): PanelChatModel | null {
  const provider = typeof item.provider === 'string' ? item.provider : '';
  if (!provider) {
    return null;
  }
  const id = item.id.startsWith(`${provider}/`) ? item.id.slice(provider.length + 1) : item.id;
  return { id, provider, name: item.name ?? id, key: item.id };
}

/** 侧栏对话专属工作区根（进程内固定，首次解析后不再变化） */
let dedicatedWorkspaceRoot: string | null = null;

/**
 * 解析侧栏对话专属工作区根：优先环境变量，其次最近登记的工作区，最后用户主目录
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
  const roots = listRegisteredWindowRoots();
  const picked = roots.length > 0 ? roots[roots.length - 1]?.root ?? '' : '';
  dedicatedWorkspaceRoot = picked || os.homedir();
  return dedicatedWorkspaceRoot;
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
      // info 专属工作区由主进程解析，忽略面板传入的 cwd
      const workspaceRoot = resolvePanelWorkspaceRoot();
      const created = await createPanelChatThread({
        cwd: workspaceRoot,
        title: input.title,
        yunaWinId,
      });
      return { sessionKey: created.sessionKey, workspaceRoot };
    },
    async send(input: PanelSendInput): Promise<void> {
      startChatSend(yunaWinId, {
        threadId: input.sessionKey,
        text: input.text,
        ...(input.model ? { modelId: input.model } : {}),
      });
    },
    async abort(sessionKey: string): Promise<void> {
      abortIdeChat(sessionKey);
    },
    async listModels(): Promise<PanelChatModel[]> {
      const items = await readModelsCatalog({});
      const out: PanelChatModel[] = [];
      for (const item of items) {
        const model = toPanelModel(item);
        if (model) {
          out.push(model);
        }
      }
      return out;
    },
  };
  const core = createPanelChatBridgeCore(ports, options.sink);
  const unsubscribe = addIdeChatEventObserver((payload) => core.onChatEvent(payload));
  return {
    core,
    dispose(): void {
      unsubscribe();
      core.dispose();
    },
  };
}
