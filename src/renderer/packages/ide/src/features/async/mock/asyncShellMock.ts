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
import {
  closePlatformTerminal,
  createPlatformTerminal,
  getPlatformIpc,
  resizePlatformTerminal,
  writePlatformTerminal,
} from './platformTerminalBridge';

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

/** 平台 PTY 终端会话状态（Electron 内核接入；浏览器 mock 模式 pid 为 null） */
type MockTermSession = {
  id: string;
  pid: number | null;
  title: string;
  shell: string;
  cwd?: string;
  cols: number;
  rows: number;
  alive: boolean;
  seq: number;
  /** 卸载平台 accept/exit 监听 */
  disposeBinding?: () => void;
};

/** 平台 PTY 会话表（id → 会话状态） */
const mockTermSessions = new Map<string, MockTermSession>();

/** 终端会话数据订阅回调集合 */
const terminalDataListeners = new Set<
  (id: string, data: string, seq: number) => void
>();

/** 终端会话退出订阅回调集合 */
const terminalExitListeners = new Set<(id: string, code: unknown) => void>();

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
    case channel === 'term:sessionList': {
      // info 返回存活会话（含平台 PTY 会话），供 surface 恢复 tabs
      const sessions = [...mockTermSessions.values()]
        .filter((session) => session.alive)
        .map((session) => ({
          id: session.id,
          title: session.title,
          cwd: session.cwd ?? '/mock',
          shell: session.shell,
          cols: session.cols,
          rows: session.rows,
          alive: session.alive,
        }));
      return { ok: true, sessions };
    }
    case channel === 'term:sessionCreate': {
      // info 载荷 { title?, cwd?, shell?, cols?, rows? }
      const payload = (args[0] ?? {}) as {
        title?: string;
        cwd?: string;
        shell?: string;
        cols?: number;
        rows?: number;
      };
      mockTermSessionSeq += 1;
      const id = `mock-term-${mockTermSessionSeq}`;
      const session: MockTermSession = {
        id,
        pid: null,
        title: payload.title ?? `终端 ${mockTermSessionSeq}`,
        shell: payload.shell ?? 'mock',
        cwd: payload.cwd,
        cols: payload.cols ?? 80,
        rows: payload.rows ?? 24,
        alive: true,
        seq: 0,
      };
      // info Electron IDE 窗口内委托平台 PTY 内核；浏览器 mock 模式维持空会话
      if (getPlatformIpc()) {
        try {
          const binding = await createPlatformTerminal(
            payload.cwd,
            (data) => {
              const live = mockTermSessions.get(id);
              if (!live) {
                return;
              }
              live.seq += 1;
              for (const cb of terminalDataListeners) {
                cb(id, data, live.seq);
              }
            },
            (code) => {
              const live = mockTermSessions.get(id);
              if (live) {
                live.alive = false;
                live.disposeBinding?.();
              }
              for (const cb of terminalExitListeners) {
                cb(id, code);
              }
            },
          );
          if (binding) {
            session.pid = binding.pid;
            session.disposeBinding = binding.dispose;
          }
        } catch (err) {
          return {
            ok: false,
            error: err instanceof Error ? err.message : String(err),
          };
        }
      }
      mockTermSessions.set(id, session);
      return {
        ok: true,
        session: {
          id,
          title: session.title,
          cwd: session.cwd ?? '/mock',
          shell: session.shell,
          cols: session.cols,
          rows: session.rows,
          alive: true,
        },
      };
    }
    case channel === 'term:sessionSubscribe':
      // info 数据经 subscribeTerminalSessionData 推送，订阅本身恒成功
      return { ok: true };
    case channel === 'term:sessionWrite': {
      const [id, data] = args as [string, string];
      const session = mockTermSessions.get(String(id ?? ''));
      if (session?.pid != null) {
        writePlatformTerminal(session.pid, String(data ?? ''));
      }
      return { ok: true };
    }
    case channel === 'term:sessionResize': {
      const [id, cols, rows] = args as [string, number, number];
      const session = mockTermSessions.get(String(id ?? ''));
      if (session) {
        session.cols = Number(cols) || session.cols;
        session.rows = Number(rows) || session.rows;
        if (session.pid != null) {
          resizePlatformTerminal(session.pid, session.cols, session.rows);
        }
      }
      return { ok: true };
    }
    case channel === 'term:sessionKill': {
      const id = String(args[0] ?? '');
      const session = mockTermSessions.get(id);
      if (session) {
        if (session.pid != null) {
          closePlatformTerminal(session.pid);
        }
        session.alive = false;
        session.disposeBinding?.();
        mockTermSessions.delete(id);
      }
      return { ok: true };
    }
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

    // info agent 会话与补丁：返回调用方可安全消费的形状，避免 null 解引用
    case channel === 'agent:hasSnapshots':
      return { ok: true, hasAny: false, paths: [] };
    case channel === 'agent:applyDiffChunk':
      return { applied: [], failed: [] };
    case channel === 'agent:applyDiffChunks':
      return { applied: [], failed: [], succeededIds: [] };
    case channel === 'agent:keepLastTurn':
    case channel === 'agent:keepFile':
    case channel === 'agent:toolApprovalRespond':
    case channel === 'agent:mistakeLimitRespond':
    case channel === 'agent:sendInput':
    case channel === 'agent:resume':
    case channel === 'agent:close':
    case channel === 'agent:userInputRespond':
    case channel === 'agent:seedFileSnapshot':
    case channel === 'term:profilePasswordCacheSet':
      return { ok: true };
    case channel === 'agent:revertLastTurn':
      return { ok: true, reverted: 0 };
    case channel === 'agent:revertFile':
      return { ok: true, reverted: false };
    case channel === 'agent:acceptFileHunk':
    case channel === 'agent:revertFileHunk':
      return { ok: true, cleared: true };
    case channel === 'agent:getFileSnapshot':
      return { ok: true, hasSnapshot: false };
    case channel === 'agent:wait':
      return { ok: true, timedOut: true, statuses: {} };

    // info 线程与 plan
    case channel === 'threads:delete':
    case channel === 'threads:rename':
    case channel === 'plan:saveStructured':
    case channel === 'plan:toolQuestionRespond':
    case channel === 'team:planApprovalRespond':
      return { ok: true };
    case channel === 'threads:getExecutedPlanKeys':
      return { ok: true, keys: [] };
    case channel === 'threads:getPlan':
      return { ok: false };
    case channel === 'threads:listDetails':
      return { threads: [], currentId: null };
    case channel === 'plan:save':
      return { ok: false, error: 'mock 环境不支持保存 plan 文件' };

    // info 文件系统与工作区
    case channel === 'fs:listDir':
      return { ok: true, entries: [] };
    case channel === 'fs:pickOpenFile':
    case channel === 'fs:pickSaveFile':
    case channel === 'workspace:pickComposerImages':
    case channel === 'term:pickSavePath':
    case channel === 'term:pickPath':
    case channel === 'plugins:pickUserDirectory':
    case channel === 'usageStats:pickDirectory':
      return { ok: false, canceled: true };
    case channel === 'workspace:openPath':
      return { ok: false, error: 'mock 环境不支持打开本地目录' };
    case channel === 'workspace:openInExternalTool':
      return { ok: false, error: 'mock 环境不支持启动外部工具' };
    case channel === 'workspace:searchSymbols':
      return { ok: true, hits: [] };
    case channel === 'workspace:deleteSkillFromDisk':
    case channel === 'workspace:removeRecent':
      return { ok: true };
    case channel === 'workspace:memory:stats':
    case channel === 'workspace:memory:rebuild':
      return { ok: false };
    case channel === 'workspace:resolveDroppedFilePath':
      return { ok: false };
    case channel === 'workspace:saveComposerAttachment':
      return { ok: false, error: 'mock 环境不支持保存附件' };

    // info 外部打开与系统集成
    case channel === 'shell:openDefault':
    case channel === 'shell:openInBrowser':
    case channel === 'shell:revealInFolder':
    case channel === 'shell:revealAbsolutePath':
      return { ok: false, error: 'mock 环境不支持系统调用' };
    case channel === 'app:quit':
    case channel === 'app:setUnreadBadgeCount':
    case channel === 'app:windowMinimize':
    case channel === 'app:windowToggleMaximize':
    case channel === 'terminal:execLine':
    case channel === 'term:settingsSync':
    case channel === 'term:profilePasswordSet':
    case channel === 'term:profilePasswordClear':
    case channel === 'term:sessionClearPrompt':
    case channel === 'term:sessionRespondToPrompt':
    case channel === 'term:sftpDisconnect':
    case channel === 'auto-update:install':
    case channel === 'auto-update:open-folder':
      return { ok: true };
    case channel === 'app:windowSurfaceStatus':
      return { ok: true, exists: false };

    // info git：提交/推送类返回失败，避免静默假成功
    case channel === 'git:stageAll':
      return { ok: true };
    case channel === 'git:hasStaged':
      return { ok: true, hasStaged: false };
    case channel === 'git:commit':
      return { ok: false, error: 'mock 环境不支持提交' };
    case channel === 'git:remoteInfo':
      return { ok: false };
    case channel === 'git:push':
    case channel === 'git:pushSetUpstream':
      return { ok: false, error: 'mock 环境不支持推送' };
    case channel === 'git:checkoutBranch':
      return { ok: false, error: 'mock 环境不支持切换分支' };
    case channel === 'git:createBranch':
      return { ok: false, error: 'mock 环境不支持新建分支' };

    // info 终端扩展
    case channel === 'term:portCheck':
      return { ok: false };
    case channel === 'term:profilePasswordState':
      return { ok: true, hasPassword: false };
    case channel === 'term:sftpConnect':
      return { ok: false, error: 'mock 环境不支持 SFTP 连接' };
    case channel === 'term:sftpList':
    case channel === 'term:sftpRealPath':
    case channel === 'term:sftpStat':
    case channel === 'term:sftpMkdir':
    case channel === 'term:sftpDelete':
    case channel === 'term:sftpDownloadFile':
    case channel === 'term:sftpDownloadDirectory':
    case channel === 'term:sftpUploadFile':
    case channel === 'term:sftpUploadDirectory':
    case channel === 'term:sftpEditLocal':
      return { ok: false, error: 'mock 环境不支持 SFTP' };

    // info 自动更新与模型发现
    case channel === 'auto-update:check':
      return { state: 'not-available' };
    case channel === 'auto-update:download':
      return { ok: false, error: 'mock 环境不支持下载更新' };
    case channel === 'browser:setConfig':
      return { ok: true };
    case channel === 'mcp:getServers':
      return { servers: [] };
    case channel === 'mcp:startServer':
    case channel === 'mcp:stopServer':
    case channel === 'mcp:restartServer':
    case channel === 'mcp:saveServer':
      return { ok: true };
    case channel === 'feishu:getCallbackUrls':
      return { urls: [] };
    case channel === 'feishu:runOauth':
      return { ok: false, error: 'mock 环境不支持 OAuth' };
    case channel === 'feishu:cancelOauth':
    case channel === 'feishu:disconnect':
      return { ok: true };
    case channel === 'settings:runProviderOAuthLogin':
      return { ok: false, error: 'mock 环境不支持 OAuth 登录' };
    case channel === 'settings:cancelProviderOAuthLogin':
      return { ok: true };
    case channel === 'settings:discoverProviderModels':
      return { ok: false, error: 'mock 环境不支持发现模型' };
    case channel === 'settings:importBotSkillFolder':
      return { ok: false, canceled: true };
    case channel === 'settings:testBotConnection':
      return { ok: false, message: 'mock 环境不支持连接测试' };
    case channel === 'plugins:refreshMarketplace':
      return { ok: false, error: 'mock 环境不支持刷新市场' };
    case channel === 'usageStats:get':
      return { ok: false, reason: 'no-directory' };
    case channel === 'team:getBuiltinCatalog':
      return { ok: false, error: 'mock 环境无内置团队目录' };
    case channel === 'workspaceAgent:resetAsyncDir':
      return { ok: false, error: 'mock 环境不支持重置数据目录' };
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
  subscribeTerminalSessionData: (
    callback: (id: string, data: string, seq: number) => void,
  ) => {
    terminalDataListeners.add(callback);
    return () => {
      terminalDataListeners.delete(callback);
    };
  },
  subscribeTerminalSessionAuthPrompt: noopUnsubscribe,
  subscribeTerminalSessionExit: (
    callback: (id: string, code: unknown) => void,
  ) => {
    terminalExitListeners.add(callback);
    return () => {
      terminalExitListeners.delete(callback);
    };
  },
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
