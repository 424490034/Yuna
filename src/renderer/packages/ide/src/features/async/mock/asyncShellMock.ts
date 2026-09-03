/**
 * asyncShell 浏览器 mock 实现
 * 覆盖主工作区壳所需的 invoke channel 与订阅函数；
 * mock 数据集中在 ./data/ 下，后续接入真实后端时仅替换此模块
 */
import {
  mockSettings,
  mockWorkspace,
  mockThreads,
  mockThreadMessages,
  mockGit,
  mockFsFiles,
} from './data';
import { getBuiltinTerminalProfiles } from '../components/terminalWindow/terminalSettings';

/** 订阅回调类型 */
type Unsubscribe = () => void;

/** noop 取消订阅函数 */
const noopUnsubscribe = (): Unsubscribe => () => {};

/** mock 聊天流订阅回调集合 */
const chatListeners = new Set<(payload: unknown) => void>();

/**
 * 向所有聊天流订阅者广播事件（需在对应 invoke 返回前发射，处于在途窗口内）
 * @param payload 聊天流事件载荷
 */
const emitChatEvent = (payload: unknown): void => {
  for (const listener of chatListeners) {
    listener(payload);
  }
};

/** mock 线程列表 */
const threadList = [...mockThreads];

/** mock 线程消息响应类型 */
type MockMessagesResponse = { ok: boolean; messages: unknown[] };

/** mock 消息存储（threadId → 响应） */
const messageStore = new Map<string, MockMessagesResponse>(mockThreadMessages);

/** mock 文件内容存储 */
const fileStore = new Map<string, string>(mockFsFiles);

/**
 * 按线程 id 追加 mock 消息（chat:send 场景模拟）
 * @param threadId 线程 id
 * @param text 用户发送文本
 */
const appendMockChatMessage = (threadId: string, text: unknown): void => {
  const entry = messageStore.get(threadId) ?? { ok: true, messages: [] };
  const userText = typeof text === 'string' ? text : JSON.stringify(text);
  entry.messages.push({
    id: `msg-${Date.now()}-u`,
    role: 'user',
    content: userText,
  });
  // info mock assistant 回复（静态欢迎语，证明链路通畅）
  entry.messages.push({
    id: `msg-${Date.now()}-a`,
    role: 'assistant',
    content: '[Mock] 收到消息：' + userText,
  });
  messageStore.set(threadId, entry);
};

/** mock 终端会话自增序号 */
let mockTermSessionSeq = 0;

/**
 * mock 单窗环境下用整页 search 导航模拟 surface 窗口打开
 * surface 标志为一次性 useState 读取，仅改 hash 不会生效，必须整页重载；URL 使用 search 参数承载
 */
const navigateToSurfaceUrl = (params: Record<string, string>): void => {
  try {
    const url = new URL(window.location.href);
    for (const [key, value] of Object.entries(params)) {
      url.searchParams.set(key, value);
    }
    if (!url.hash) {
      url.hash = '#/async';
    }
    window.location.href = url.href;
  } catch {
    /* ignore */
  }
};

/**
 * invoke 分发实现
 * @param channel IPC 通道名
 * @param args 参数列表
 */
const invokeHandler = async (
  channel: string,
  ...args: unknown[]
): Promise<unknown> => {
  switch (true) {
    // info 基础连通性
    case channel === 'async-shell:ping':
      return { ok: true, mock: true };

    // info 应用信息
    case channel === 'app:getPaths':
      return { userData: '/mock/user-data', temp: '/mock/temp' };
    case channel === 'app:getVersion':
      return { version: '0.0.0-mock' };

    // info 设置
    case channel === 'settings:get':
      return { ...mockSettings };
    case channel === 'settings:set':
      return { ok: true };
    case channel === 'workspaceAgent:get':
      return null;
    case channel === 'workspaceAgent:set':
      return { ok: true };

    // info 工作区
    case channel === 'workspace:get':
      return { root: mockWorkspace.currentRoot };
    case channel === 'workspace:listRecents':
      return mockWorkspace.recents;
    case channel === 'workspace:listFiles':
      return mockWorkspace.files;
    case channel === 'workspace:searchFiles':
      return mockWorkspace.files.filter((f: string) =>
        String(f)
          .toLowerCase()
          .includes(String(args[1] ?? '').toLowerCase()),
      );
    case channel === 'workspace:pickFolder':
      return mockWorkspace.currentRoot;
    case channel === 'workspace:closeFolder':
      return { ok: true };
    case channel === 'workspace:listDiskSkills':
      return [];
    case channel === 'workspaceFileIndex:status':
      return { ready: true, root: mockWorkspace.currentRoot };

    // info 线程
    case channel === 'threads:listLight':
      return { threads: threadList, currentId: threadList[0]?.id ?? null };
    case channel === 'threads:listAgentSidebar':
      return {
        workspaces: [
          {
            requestedPath: mockWorkspace.currentRoot,
            resolvedPath: mockWorkspace.currentRoot,
            threads: threadList,
          },
        ],
      };
    case channel === 'threads:messages': {
      const threadId = String(args[0] ?? '');
      const hit = messageStore.get(threadId);
      return hit ?? { ok: true, messages: [] };
    }
    case channel === 'threads:select':
      return { ok: true };
    case channel === 'threads:create': {
      // info 新建线程写入 mock 列表，refreshThreads 后可在侧栏看到
      const now = Date.now();
      threadList.unshift({
        id: `thread-${now}`,
        title: '新会话',
        updatedAt: now,
        createdAt: now,
        previewCount: 0,
        hasUserMessages: false,
      });
      return { id: `thread-${now}`, title: '新会话' };
    }
    case channel === 'threads:markPlanExecuted':
      return { ok: true };

    // info 对话
    case channel === 'chat:send': {
      // info 载荷为对象形状 { threadId, text, streamNonce }
      const payload = (args[0] ?? {}) as {
        threadId?: string;
        text?: unknown;
        streamNonce?: number;
      };
      const threadId = String(payload.threadId ?? '');
      const userText =
        typeof payload.text === 'string'
          ? payload.text
          : JSON.stringify(payload.text);
      appendMockChatMessage(threadId, userText);
      // info 模拟流式回包：delta 增量后 done 收尾，透传 streamNonce 以通过在途校验
      const reply = '[Mock] 收到消息：' + userText;
      emitChatEvent({
        threadId,
        type: 'delta',
        text: reply,
        streamNonce: payload.streamNonce,
      });
      emitChatEvent({
        threadId,
        type: 'done',
        text: reply,
        streamNonce: payload.streamNonce,
      });
      return { ok: true };
    }
    case channel === 'chat:editResend': {
      // info 载荷为对象形状 { threadId, visibleIndex, text }
      const payload = (args[0] ?? {}) as { threadId?: string; text?: unknown };
      appendMockChatMessage(String(payload.threadId ?? ''), payload.text);
      return { ok: true };
    }
    case channel === 'chat:abort':
      return { ok: true };
    case channel === 'agent:getSession':
      return { ok: true, session: null };

    // info Git
    case channel === 'git:status':
      return mockGit.status;
    case channel === 'git:listBranches':
      return mockGit.branches;
    case channel === 'git:diffPreviews':
      return {};
    case channel === 'git:diffPreview':
      return null;
    case channel === 'git:availability':
      return { available: false };

    // info 文件
    case channel === 'fs:readFile': {
      const path = String(args[0] ?? '');
      return fileStore.get(path) ?? '';
    }
    case channel === 'fs:readTextPreview': {
      const path = String(args[0] ?? '');
      return { content: fileStore.get(path) ?? '', truncated: false };
    }
    case channel === 'fs:writeFile': {
      const [path, content] = args as [string, string];
      fileStore.set(path, content);
      return { ok: true };
    }
    case channel === 'fs:renameEntry':
      return { ok: true };
    case channel === 'fs:removeEntry':
      return { ok: true };

    // info LSP
    case channel === 'lsp:ts:stop':
      return { ok: true };

    // info MCP / 插件
    case channel === 'mcp:getStatuses':
      return [];
    case channel === 'auto-update:get-status':
      // info 自动更新面板初始状态（缺失会使面板读到 null 崩溃）
      return { state: 'not-available' };
    case channel === 'plugins:getState':
      // info 插件面板状态（含 marketplaces，缺失会导致面板渲染崩溃）
      return {
        userPluginsRoot: '/mock/user-data/plugins',
        defaultUserPluginsRoot: '/mock/user-data/plugins',
        userPluginsRootCustomized: false,
        projectPluginsRoot: null,
        installed: [],
        marketplaces: [],
      };
    case channel === 'plugins:getRuntimeState':
      return { plugins: [], skills: [], commands: [], mcpServers: [] };

    // info 主题
    case channel === 'theme:applyChrome':
      return { ok: true };

    // info 终端窗口（独立终端 surface + 编辑器终端共享）
    case channel === 'app:windowGetState':
      return { ok: true, maximized: false };
    case channel === 'terminalWindow:open': {
      // info mock 单窗环境：整页导航模拟独立终端窗口（透传 startPage）
      const options = args[0] as { startPage?: boolean } | undefined;
      navigateToSurfaceUrl({
        blank: '1',
        surface: 'agent',
        terminalWindow: '1',
        ...(options?.startPage ? { startPage: '1' } : {}),
      });
      return { ok: true };
    }
    case channel === 'app:openOrFocusWindowSurface': {
      // info mock 单窗环境：整页导航模拟打开/聚焦布局 surface 窗口（原版不带 blank）
      const surface = args[0] === 'editor' ? 'editor' : 'agent';
      navigateToSurfaceUrl({ surface });
      return { ok: true };
    }
    case channel === 'app:newWindow':
      // info mock 单窗环境：整页导航模拟新窗口
      navigateToSurfaceUrl({ blank: '1', surface: 'agent' });
      return { ok: true };
    case channel === 'app:newEditorWindow':
      // info mock 单窗环境：整页导航模拟新编辑器窗口
      navigateToSurfaceUrl({ blank: '1', surface: 'editor' });
      return { ok: true };
    case channel === 'term:listBuiltinProfiles':
      return { ok: true, profiles: getBuiltinTerminalProfiles() };
    case channel === 'term:sessionList':
      return { ok: true, sessions: [] };
    case channel === 'term:sessionCreate': {
      mockTermSessionSeq += 1;
      const id = `mock-term-${mockTermSessionSeq}`;
      return {
        ok: true,
        session: {
          id,
          title: `终端 ${mockTermSessionSeq}`,
          cwd: '/mock',
          shell: 'mock',
          cols: 80,
          rows: 24,
          alive: true,
        },
      };
    }
    case channel === 'term:sessionSubscribe':
      return { ok: false };
    case channel === 'term:sessionWrite':
    case channel === 'term:sessionResize':
    case channel === 'term:sessionKill':
    case channel === 'term:sessionUnsubscribe':
      return { ok: true };
    case channel === 'clipboard:readText':
      return '';
    case channel === 'clipboard:writeText':
      return { ok: true };

    // info 浏览器窗口（独立浏览器 surface）
    case channel === 'browser:openWindow':
      // info mock 单窗环境：整页导航模拟独立浏览器窗口
      navigateToSurfaceUrl({
        blank: '1',
        surface: 'browser',
        browserWindow: '1',
      });
      return { ok: true };
    case channel === 'browser:getConfig':
      return {
        ok: true,
        partition: 'async-agent-browser-mock',
        config: {},
        defaultUserAgent: 'Mozilla/5.0 (MockBrowser) AsyncAgentBrowser/0.1',
      };
    case channel === 'browserCapture:getState':
      return { ok: true, state: null };
    case channel === 'app:windowClose': {
      // info mock 单窗环境：关闭 surface = 清除 surface 参数整页返回主工作区（对应关闭子窗口回到宿主）
      try {
        const url = new URL(window.location.href);
        url.searchParams.delete('blank');
        url.searchParams.delete('surface');
        url.searchParams.delete('terminalWindow');
        url.searchParams.delete('browserWindow');
        url.searchParams.delete('startPage');
        window.location.href = url.href;
      } catch {
        /* ignore */
      }
      return { ok: true };
    }
    case channel === 'app:requestOpenSettings':
    case channel === 'shell:openExternalUrl':
    case channel === 'composer:appendDraft':
    case channel === 'browser:commandResult':
    case channel === 'browser:syncState':
    case channel === 'browser:windowReady':
    case channel === 'browser:clearData':
      return { ok: true };
    default:
      // info browserCapture:* 与其余 browser:* channel 统一兜底，避免 surface 崩溃
      if (
        channel.startsWith('browserCapture:') ||
        channel.startsWith('browser:')
      ) {
        return { ok: true };
      }
      // eslint-disable-next-line no-console
      console.warn(`[asyncShellMock] 未实现的 channel: ${channel}`);
      return null;
  }
};

/** 创建 asyncShell mock 实例 */
export const createAsyncShellMock = () => ({
  invoke: invokeHandler,
  setUnreadBadgeCount: async () => undefined,
  getPathForFile: (file: File) => file.name,
  subscribeChat: (callback: (payload: unknown) => void) => {
    chatListeners.add(callback);
    return () => {
      chatListeners.delete(callback);
    };
  },
  subscribeLayout: noopUnsubscribe,
  subscribeThemeMode: noopUnsubscribe,
  subscribeWorkspaceFsTouched: noopUnsubscribe,
  subscribeWorkspaceFileIndexReady: noopUnsubscribe,
  subscribePluginsChanged: noopUnsubscribe,
  subscribeBrowserNewWindow: noopUnsubscribe,
  subscribeGoogleLoginExternal: noopUnsubscribe,
  subscribeBrowserControl: noopUnsubscribe,
  subscribeTerminalSessionData: noopUnsubscribe,
  subscribeTerminalSessionAuthPrompt: noopUnsubscribe,
  subscribeTerminalSessionExit: noopUnsubscribe,
  subscribeTerminalSessionListChanged: noopUnsubscribe,
  subscribeOpenSettingsNav: noopUnsubscribe,
  subscribeComposerAppendDraft: noopUnsubscribe,
  subscribeCaptureAnalysisDispatch: noopUnsubscribe,
  subscribeTrayCommand: noopUnsubscribe,
  subscribeAutoUpdateStatus: noopUnsubscribe,
});

/** 安装 mock：仅当 window.asyncShell 不存在时注入（Electron preload 优先） */
export const installAsyncShellMock = (): void => {
  if (typeof window === 'undefined') return;
  if (window.asyncShell) return;
  window.asyncShell = createAsyncShellMock() as unknown as Window['asyncShell'];
};
