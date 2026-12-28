/**
 * yunaShell 浏览器 mock 实现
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
import { axiosInstance, pickServerErrorMessage } from '../vendor/renderer/packages/ide/src/config/setupAxios';
import type { SettingsChangePayload } from '../hooks/settingsChangePatch';

/** 平台 Electron IPC 渲染端最小接口（与 preload 暴露的 window.electron.ipcRenderer 一致） */
type PlatformIpcLike = {
  invokeMessage(channel: string, args?: unknown[]): Promise<unknown>;
  sendMessage(channel: string, args?: unknown[]): void;
  on(channel: string, listener: (...args: unknown[]) => void): unknown;
  off(channel: string, listener: (...args: unknown[]) => void): void;
};

/** 读取平台 Electron IPC（浏览器 mock 模式返回 null；原 platformTerminalBridge 内联版） */
const getPlatformIpc = (): PlatformIpcLike | null => {
  if (typeof window === 'undefined') {
    return null;
  }
  return (
    (window as unknown as { electron?: { ipcRenderer?: PlatformIpcLike } })
      .electron?.ipcRenderer ?? null
  );
};
import { StoreStorageKey } from '../vendor/renderer/packages/ide/src/consts/storage';
import {
  BROWSER_SIDEBAR_CONFIG_SYNC_EVENT,
  type BrowserSidebarSettingsConfig,
} from '../utils/browserSidebarConfig';

/** IDE 终端后端 RPC 路由 */
const IDE_TERMINAL_RPC_URL = '/ide/terminal/rpc';
/** IDE 浏览器跨窗口联动 RPC 路由 */
const IDE_BROWSER_RPC_URL = '/ide/browser/rpc';
/** IDE 内置 agent 对话 RPC 路由 */
const IDE_CHAT_RPC_URL = '/ide/chat/rpc';
/** IDE 工作区 RPC 路由 */
const IDE_WORKSPACE_RPC_URL = '/ide/workspace/rpc';
/** IDE Git RPC 路由 */
const IDE_GIT_RPC_URL = '/ide/git/rpc';
/**
 * IDE Git RPC 超时档位：0 表示不设固定超时。
 * 提交钩子（husky/lint-staged 等）与大型仓库命令耗时不可预估，主进程 runGit 亦不设超时；
 * 此处沿用同一等待语义，避免请求先于 git 结束而误报，同时保留提交中「取消」中止能力。
 */
const IDE_GIT_RPC_TIMEOUT_MS = 0;

/** IDE 全文搜索/替换 RPC URL */
const IDE_CONTENT_SEARCH_RPC_URL = '/ide/content-search/rpc';
/** IDE 插件容器 RPC 路由 */
const IDE_PLUGIN_RPC_URL = '/ide/plugin/rpc';
/** IDE 自动更新 RPC 路由 */
const IDE_UPDATE_RPC_URL = '/ide/update/rpc';
/** IDE 设置域扩展 RPC 路由 */
const IDE_SETTINGS_ACTIONS_RPC_URL = '/ide/settings-actions/rpc';
/** IDE 内置 agent 流式事件推送通道（主进程 webContents.send） */
const IDE_CHAT_EVENT_CHANNEL = 'ide-chat:event';

/** 平台环境下走真实内置 agent 的线程/对话通道集合 */
export const IDE_CHAT_RPC_CHANNELS = new Set<string>([
  'threads:listLight',
  'threads:listDetails',
  'threads:listAgentSidebar',
  'threads:create',
  // info 嵌入抽屉显式工作区作用域（列表/新建按抽屉根隔离，不读写窗口焦点）
  'threads:listLightScoped',
  'threads:listDetailsScoped',
  'threads:createScoped',
  'threads:rename',
  'threads:setPinned',
  'threads:setModelId',
  'threads:clearStaleModelOverrides',
  'threads:delete',
  'threads:select',
  'threads:messages',
  'threads:sessionGraph',
  'threads:searchHistory',
  'threads:getPlan',
  'threads:getExecutedPlanKeys',
  'threads:markPlanExecuted',
  'chat:send',
  'chat:abort',
  'chat:steer',
  'chat:pendingInteractions',
  'chat:liveTurn',
  'chat:editResend',
  'chat:continue',
  // info 用量统计通道：设置面板与桌宠费用 pill 同走 IdeChatRpc，未注册会落 mock 兜底拿不到真实数据
  'usageStats:get',
  'usageStats:range',
  'usageStats:rangeStop',
  'usageStats:threadCost',
  // info 线程缓存指标与轮次延迟查询：同走 IdeChatRpc，未注册会落 null 导致面板与基线永远为 0
  'usageStats:threadMetrics',
  'chat:latencyMetrics',
  // info 消息等待队列通道：与 chat:send 同走 IdeChatRpc，未注册会落到 default 分支返回 null 导致队列整体失效
  'queue:enqueue',
  'queue:list',
  'queue:reorder',
  'queue:remove',
  'queue:take',
  'queue:pause',
  'queue:resume',
  'queue:terminateAndSendHead',
  // info DSH 队列动作（edit/remove/steer）：与 enqueue 同走 chatRpc，未登记会落 mock 默认分支返回 null
  'queue:update',
  'agent:getSession',
  // info DSH 官方文件上传及取消：由主进程读取签发附件并调用真实 Host 上传服务
  'dsh:uploadFile',
  'dsh:readAttachment',
  'dsh:cancelUpload',
  'dsh:asyncJobs',
  'chat:dshActionCardAct',
  'chat:dshForkSession',
  'dsh:readSessionEvents',
  'dsh:readSessionProjections',
  // info 新建 DSH 会话命令 RPC 必须转发到真实主进程分发入口。
  'dsh:executeSessionCommand',
  'agent:hasSnapshots',
  'agent:sendInput',
  'agent:wait',
  'agent:resume',
  'agent:close',
  'agent:applyDiffChunk',
  'agent:applyDiffChunks',
  'agent:acceptFileHunk',
  'agent:revertFileHunk',
  'agent:keepLastTurn',
  'agent:keepFile',
  'agent:revertLastTurn',
  'agent:revertFile',
  'agent:getFileSnapshot',
  'agent:seedFileSnapshot',
  'team:planApprovalRespond',
  'team:getBuiltinCatalog',
  'plan:save',
  'plan:saveStructured',
  'plan:toolQuestionRespond',
  'agent:toolApprovalRespond',
  'agent:cfgApprovalRespond',
  'agent:userInputRespond',
  'agent:mistakeLimitRespond',
  // info 首包预警决策响应通道：与 mistakeLimitRespond 同走 IdeChatRpc，未注册会落到 default 分支返回 null
  'agent:firstChunkGateRespond',
  'usageStats:get',
  'usageStats:range',
  'usageStats:rangeStop',
  // info 从摘要续聊（AC3「查看压缩前」跳回入口；压缩分隔线卡片挂载点触发）
  'thread:resumeFromSummary',
  // info 消息轮次动作：回退、撤销回退、从消息分叉，平台环境统一转发 chatRpc
  'thread:rewind',
  'thread:restoreLeaf',
  'thread:forkFrom',
  // info 语音讨论 Brief 卡片消息落库/移除（仅当前线程内联展示）
  'thread:appendVoiceBrief',
  'thread:removeVoiceBrief',
  // info 组合器大附件分段上传：每块有界编码后进入主进程会话写盘
  'workspace:beginAttachmentUpload',
  'workspace:appendAttachmentUpload',
  'workspace:finishAttachmentUpload',
  'workspace:cancelAttachmentUpload',
  // info 磁盘会话恢复：设置面板触发，未注册会落 default 分支返回 null 导致恢复永远失败
  'threads:recoverFromDisk',
]);

/** 平台 Electron preload 最小接口（clipboard/openExternal/store） */
type PlatformElectronApi = {
  ipcRenderer?: {
    invokeMessage?: (channel: string, args?: unknown[]) => Promise<unknown>;
  };
  store?: {
    get?: (key: unknown) => unknown;
    set?: (key: unknown, value: unknown) => void;
  };
  clipboard?: {
    getLatestText?: () => Promise<string> | string;
    writeText?: (text: string) => Promise<void> | void;
  };
  openExternal?: (url: string) => unknown;
};

/** 读取平台 Electron 注入对象（浏览器 mock 模式返回 null） */
const getPlatformElectron = (): PlatformElectronApi | null => {
  if (typeof window === 'undefined') {
    return null;
  }
  return (
    (window as unknown as { electron?: PlatformElectronApi }).electron ?? null
  );
};

/**
 * 写入剪贴板：优先平台桥，桥方法缺失或抛错时回退浏览器 Clipboard API。
 * 平台桥的上下文隔离对象在部分 Electron 版本中无法访问 clipboard 模块，
 * 不能因为一次桥调用异常就把整个复制动作判为失败。
 */
async function writeClipboardText(text: string): Promise<{ ok: boolean; error?: string }> {
  const electron = getPlatformElectron();
  if (electron?.clipboard?.writeText) {
    try {
      electron.clipboard.writeText(text);
      return { ok: true };
    } catch {
      // info 平台桥不可用时继续走 navigator.clipboard 兜底
    }
  }
  try {
    await navigator.clipboard.writeText(text);
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

/**
 * 读取剪贴板：优先平台桥，桥方法缺失或抛错时回退浏览器 Clipboard API。
 */
async function readClipboardText(): Promise<string> {
  const electron = getPlatformElectron();
  if (electron?.clipboard?.getLatestText) {
    try {
      return String((await electron.clipboard.getLatestText()) ?? '');
    } catch {
      // info 平台桥不可用时继续走 navigator.clipboard 兜底
    }
  }
  try {
    return (await navigator.clipboard.readText()) ?? '';
  } catch {
    return '';
  }
}

/** 浏览器配置内存兜底（浏览器 mock 模式无后端持久化） */
let browserConfigMemory: Partial<BrowserSidebarSettingsConfig> = {};

/** 读取浏览器配置（Electron 走 electron-store 持久化，浏览器模式回落内存） */
const readBrowserConfig = (): Partial<BrowserSidebarSettingsConfig> => {
  const electron = getPlatformElectron();
  if (electron?.store?.get) {
    try {
      const value = electron.store.get(
        StoreStorageKey.YunaBrowserConfigStore,
      ) as unknown;
      if (value && typeof value === 'object') {
        return value as Partial<BrowserSidebarSettingsConfig>;
      }
      return {};
    } catch {
      return { ...browserConfigMemory };
    }
  }
  return { ...browserConfigMemory };
};

/** 写入浏览器配置（Electron 走 electron-store，浏览器模式回落内存） */
const writeBrowserConfig = (
  config: Partial<BrowserSidebarSettingsConfig>,
): void => {
  const electron = getPlatformElectron();
  if (electron?.store?.set) {
    try {
      electron.store.set(StoreStorageKey.YunaBrowserConfigStore, config);
      return;
    } catch {
      /* fallthrough 到内存 */
    }
  }
  browserConfigMemory = { ...config };
};

/** 读取本窗口身份（主进程创建窗口时写入 URL query 的 yunaWinId） */
const readYunaWinId = (): string => {
  try {
    return new URLSearchParams(window.location.search).get('yunaWinId') ?? '';
  } catch {
    return '';
  }
};

/**
 * nodeServer POST 便捷封装（失败返回 null，由调用方决定降级行为）。
 * timeoutMs 覆盖默认超时；显式传 0 表示不设固定超时（axios timeout: 0 语义）。
 */
const postNodeServer = async (
  url: string,
  body: Record<string, unknown>,
  timeoutMs?: number,
): Promise<Record<string, unknown> | null> => {
  try {
    // info 无 timeout 时不传第三参，避免尾部 undefined 破坏调用形状断言（toHaveBeenCalledWith 对多余尾部参数严格）
    const resp = timeoutMs !== undefined
      ? await axiosInstance.post(url, body, { timeout: timeoutMs })
      : await axiosInstance.post(url, body);
    return (resp.data ?? null) as Record<string, unknown> | null;
  } catch {
    return null;
  }
};

/**
 * nodeServer POST 带错误详情封装：数据形状与 postNodeServer 一致，
 * 额外透出失败原因（axios code，如 ECONNREFUSED/ECONNABORTED 超时），
 * 供「服务不可达」类错误拼入 error 字段，排障时可直接区分「没人监听」与「超时」；
 * HTTP 非 2xx 时 errorMessage 携带响应体业务文案（如 gh CLI 未安装），供 UI 直接展示
 */
const postNodeServerDetail = async (
  url: string,
  body: Record<string, unknown>,
  timeoutMs?: number,
): Promise<{
  data: Record<string, unknown> | null;
  errorDetail: string;
  errorMessage?: string;
}> => {
  try {
    const resp = timeoutMs !== undefined
      ? await axiosInstance.post(url, body, { timeout: timeoutMs })
      : await axiosInstance.post(url, body);
    return {
      data: (resp.data ?? null) as Record<string, unknown> | null,
      errorDetail: '',
    };
  } catch (err) {
    // info 错误码提取：axios 错误优先（code=ECONNREFUSED 等），非 axios 错误取 message
    const axiosErr = err as {
      code?: string;
      message?: string;
      response?: { status?: number };
    };
    // info HTTP 层业务错误（有响应）：提取响应体文案（message/error 字段），如 gh CLI 未安装
    const errorMessage = axiosErr?.response
      ? pickServerErrorMessage(err)
      : undefined;
    return {
      data: null,
      errorDetail: axiosErr?.code || axiosErr?.message || 'request-failed',
      errorMessage,
    };
  }
};

/** 将 browserCapture:* / browser:syncState 类 channel 转发到抓包核心服务 */
const invokeBrowserCapture = async (
  channel: string,
  args: unknown[],
): Promise<unknown> => {
  const prefix = channel.startsWith('browserCapture:')
    ? 'browserCapture:'
    : 'browser:';
  const action = channel.slice(prefix.length);
  const payload = (args[0] ?? {}) as Record<string, unknown>;
  const result = await postNodeServer('/yuna/browser/capture', {
    action,
    yunaWinId: readYunaWinId(),
    ...payload,
  });
  // info 服务不可达时明确失败（避免 start/stop/getState 假成功误导 UI 状态）
  return result ?? { ok: false, error: 'capture-service-unreachable' };
};

/** 终端后端 RPC 调用（平台环境；失败/浏览器环境返回 null 由调用方降级） */
const invokeTerminalRpc = async (
  action: string,
  rpcArgs: unknown[],
): Promise<Record<string, unknown> | null> => {
  if (!getPlatformElectron()) {
    return null;
  }
  return postNodeServer(IDE_TERMINAL_RPC_URL, {
    action,
    args: rpcArgs,
    yunaWinId: readYunaWinId(),
  });
};

/** IDE 浏览器跨窗口联动 RPC（requestOpenSettings/commandResult；平台环境） */
const invokeBrowserRpc = async (
  action: string,
  rpcArgs: unknown[],
): Promise<Record<string, unknown> | null> => {
  if (!getPlatformElectron()) {
    return null;
  }
  return postNodeServer(IDE_BROWSER_RPC_URL, {
    action,
    args: rpcArgs,
    yunaWinId: readYunaWinId(),
  });
};

/** IDE 内置 agent 对话 RPC（线程管理 + 流式对话派发；平台环境） */
const invokeIdeChatRpc = async (
  channel: string,
  rpcArgs: unknown[],
): Promise<Record<string, unknown> | null> => {
  if (!getPlatformElectron()) {
    return null;
  }
  // info 300s 独立超时：agent:applyDiffChunks（批量写文件+快照）、threads:messages（长会话全量）
  // info 等重操作可超 axios 全局默认 30s，全局超时会让「全部应用」表现为静默无反应
  const { data } = await postNodeServerDetail(
    IDE_CHAT_RPC_URL,
    {
      action: channel,
      args: rpcArgs,
      yunaWinId: readYunaWinId(),
    },
    300_000,
  );
  return data;
};

/**
 * IDE 内置 agent 对话 RPC（失败携带错误详情版本）：
 * 服务不可达时返回 { ok:false, error: 'ide-chat-service-unreachable (<code>)' }，
 * 错误码（ECONNREFUSED=后端未监听 / ECONNABORTED=请求超时）直接进 UI 文案，排障免猜
 */
const invokeIdeChatRpcDetailed = async (
  channel: string,
  rpcArgs: unknown[],
): Promise<Record<string, unknown>> => {
  if (!getPlatformElectron()) {
    // info 浏览器环境不产真实失败信封：调用方仅在平台分支使用本函数（返回不可达信封保持类型一致）
    return { ok: false, error: 'ide-chat-service-unreachable' };
  }
  const { data, errorDetail } = await postNodeServerDetail(
    IDE_CHAT_RPC_URL,
    {
      action: channel,
      args: rpcArgs,
      yunaWinId: readYunaWinId(),
    },
    300_000,
  );
  if (data) {
    return data;
  }
  return {
    ok: false,
    error: errorDetail
      ? `ide-chat-service-unreachable (${errorDetail})`
      : 'ide-chat-service-unreachable',
  };
};

/** 平台环境下走真实工作区 RPC 的通道集合（目录挂载/文件树/磁盘读写/多根工作区） */
const IDE_WORKSPACE_RPC_CHANNELS = new Set<string>([
  'workspace:get',
  // info 全局默认工作区兜底（窗口未登记且全局无根时以用户主目录初始化）
  'workspace:ensureGlobalRoot',
  // info 抽屉固定工作区解析（<home>/yuna-ai/<入口名>）
  'workspace:resolveFeatureRoot',
  'workspace:pickFolder',
  'workspace:pickDirectory',
  'workspace:openPath',
  // info DSH 官方工作区 registry、归档与目录浏览动作（必须走主进程共享权威状态）
  'workspace:dshSnapshot',
  'workspace:dshCreate',
  'workspace:dshInitializeDefault',
  'workspace:dshImportLegacy',
  'workspace:dshRename',
  'workspace:dshDelete',
  'workspace:dshInsertBefore',
  'workspace:dshArchiveSession',
  'workspace:dshUnarchiveSession',
  'workspace:dshArchiveAllSessions',
  'workspace:dshPinSession',
  'workspace:dshUnpinSession',
  'workspace:dshInsertSessionBefore',
  'workspace:dshListDirectory',
  'workspace:dshCreateDirectory',
  'workspace:openWorkspaceTarget',
  'workspace:openFileTarget',
  'workspace:closeFolder',
  'workspace:listRecents',
  'workspace:removeRecent',
  'workspace:listFiles',
  'workspace:searchFiles',
  // info 多根工作区：参考项目管理与组合工作区生命周期
  'workspace:addReference',
  'workspace:removeReference',
  'workspace:reorderReferences',
  'workspace:createUntitled',
  'workspace:saveUntitled',
  'workspace:discardUntitled',
  // info untitled 组合退出保存链路：原生另存对话框选路径（漏登记会落回 mock 兜底返回 null，
  // info 渲染层判 !picked?.ok 静默返回，表现为「点击保存按钮无反应」）
  'workspace:pickSaveUntitledPath',
  'workspace:openWorkspaceFile',
  'workspaceFileIndex:status',
  'workspace:pickComposerImages',
  'workspace:listDiskSkills',
  // info 媒体预览：token 签发 + 文件元信息（外部变更对账）
  'workspace:mediaToken',
  'fs:stat',
  'workspace:listPromptTemplates',
  'workspace:deleteSkillFromDisk',
  'workspace:openInExternalTool',
  'workspace:memory:stats',
  'workspace:memory:rebuild',
  'workspace:searchSymbols',
  // info 编辑器 LSP 桥接通道（悬浮/跳转/诊断；与 workspace:searchSymbols 共用真实 workspace RPC）
  'workspace:lsp:hover',
  'workspace:lsp:definition',
  'workspace:lsp:diagnostics',
  // info 面包屑符号段：文件内符号列表（documentSymbol）
  'workspace:lsp:documentSymbol',
  // info 下载型语言服务器：通用 LSP 单入口（补全/悬停/跳转/诊断数据源）与管理通道（设置面板数据源）
  'workspace:lsp:generic',
  'workspace:lsp:manage',
  'app:getPaths',
  'app:getVersion',
  'usageStats:pickDirectory',
  // info 请求前缀诊断三通道：handler 在 workspaceRpc（选目录为对话框等待类，需 10min 超时）
  'prefixDump:pickDirectory',
  'prefixDump:getStatus',
  'prefixDump:clear',
  'fs:listDir',
  'fs:readFile',
  'fs:readTextPreview',
  'fs:readFileRange',
  'fs:writeFile',
  'fs:renameEntry',
  'fs:removeEntry',
  // info 资源管理器写通道（新建/复制/移动/回收站/仓外导入）：未登记会落回 mock 兜底返回 null，导致操作恒失败
  'fs:createEntry',
  'fs:copyEntry',
  'fs:moveEntry',
  'fs:trashEntry',
  'fs:importEntries',
  'fs:pickOpenFile',
  'fs:pickSaveFile',
  // info 文件系统 watcher 注册（folders → 主进程 fs.watch 递归监听）：未登记会静默失败，
  // info 导致 workspaceFsChanged 广播永不触发，资源管理器/SCM 无法自动刷新
  'fs:watchSync',
  'shell:openDefault',
  'shell:openInBrowser',
  'shell:revealInFolder',
  'shell:revealAbsolutePath',
  'theme:applyChrome',
]);

/**
 * 原生对话框等待类通道：HTTP 请求在对话框打开期间持续挂起，
 * 必须覆盖 axios 全局 30s 默认超时，否则用户浏览文件夹超过 30s
 * 请求超时失败，渲染层误判为取消/失败，打开窗口链路被静默丢弃
 */
const NATIVE_DIALOG_RPC_CHANNELS = new Set<string>([
  'workspace:pickDirectory',
  'workspace:pickFolder',
  'workspace:pickComposerImages',
  // info untitled 另存对话框：用户浏览/输入路径期间请求持续挂起，须覆盖 axios 全局 30s 超时
  'workspace:pickSaveUntitledPath',
  'usageStats:pickDirectory',
  // info 请求前缀诊断目录选择：原生对话框挂起期间请求不可超时（同上 10min）
  'prefixDump:pickDirectory',
  'fs:pickOpenFile',
  'fs:pickSaveFile',
]);

/** IDE 工作区 RPC（目录挂载/文件树/磁盘读写；平台环境） */
const invokeIdeWorkspaceRpc = async (
  channel: string,
  rpcArgs: unknown[],
): Promise<Record<string, unknown> | null> => {
  if (!getPlatformElectron()) {
    return null;
  }
  const body = {
    action: channel,
    args: rpcArgs,
    yunaWinId: readYunaWinId(),
  };
  // info 对话框等待类通道 10min 独立超时（保持无超时通道的两参调用形状，不破坏单测断言）
  return NATIVE_DIALOG_RPC_CHANNELS.has(channel)
    ? postNodeServer(IDE_WORKSPACE_RPC_URL, body, 600_000)
    : postNodeServer(IDE_WORKSPACE_RPC_URL, body);
};

/** 平台环境下走真实 Git RPC 的通道集合（状态/diff/分支/提交/推送/参考根只读探测） */
const IDE_GIT_RPC_CHANNELS = new Set<string>([
  'git:status',
  'git:statusAggregate',
  'git:statusForRoot',
  'git:listBranches',
  'git:diffPreviews',
  'git:diffPreview',
  'git:stageAll',
  'git:hasStaged',
  'git:commit',
  'git:generateCommitMessage',
  'git:remoteInfo',
  'git:push',
  'git:pushSetUpstream',
  'git:checkoutBranch',
  'git:checkoutCommit',
  'git:createBranch',
  // info SCM 视图扩展通道（写操作组/行级暂存/读操作组）
  'git:stageFile',
  'git:unstage',
  'git:clean',
  'git:pull',
  'git:fetch',
  'git:undoCommit',
  'git:deleteBranch',
  'git:renameBranch',
  'git:stashList',
  'git:stash',
  'git:stashPop',
  'git:stashDrop',
  'git:cherryPick',
  'git:revertCommit',
  'git:stageRange',
  'git:showFile',
  'git:logGraph',
  'git:logRange',
  'git:showCommit',
  'git:commitDiff',
  'git:blame',
  // info 提交能力探测/同步状态/命令日志/合并信息（进度动效、错误可观测与合并编辑器数据源）
  'git:commitOptions',
  'git:syncStatus',
  'git:logTail',
  'git:logClear',
  'git:mergeInfo',
  // info 提交中止（进行中提交的「取消」）与上游差异提交（待拉取/待推送分组）
  'git:abortCommand',
  // info 仓库状态与继续/中止操作（合并、变基、拣选、还原进行中态）
  'git:repoState',
  'git:continueOperation',
  'git:abortOperation',
  // info 冲突阶段读取/标记已解决与初始化仓库
  'git:mergeStages',
  'git:markResolved',
  'git:initializeRepository',
  // info 克隆仓库（面向尚无仓库的目标目录，独立于上下文仓库探测）
  'git:clone',
  // info 标签与远端管理
  'git:listTags',
  'git:createTag',
  'git:deleteTag',
  'git:pushTags',
  'git:deleteRemoteTag',
  'git:listRemotes',
  'git:addRemote',
  'git:removeRemote',
  'git:setRemoteUrl',
  'git:fetchRemote',
  'git:pruneRemotes',
  // info 分支与网络操作
  'git:listBranchesDetailed',
  'git:listRemoteBranches',
  'git:deleteRemoteBranch',
  'git:setBranchUpstream',
  'git:publishBranch',
  'git:pushTo',
  'git:pullFrom',
  'git:merge',
  'git:rebase',
  'git:mergeBaseRef',
  'git:mergeAbort',
  'git:rebaseAbort',
  'git:cherryPickAbort',
  'git:revertAbort',
  // info 分区差异、储藏变体与未跟踪文件回收站删除
  'git:diffStaged',
  'git:diffWorktree',
  'git:diffRefs',
  'git:showIndexFile',
  'git:stashApply',
  'git:stashIncludeUntracked',
  'git:stashStaged',
  'git:stashDropAll',
  'git:stashShow',
  'git:discardUntracked',
  // info 未跟踪文件加入 .gitignore（SCM 行右键写通道）
  'git:addToGitignore',
  // info 工作树、子模块、文件历史与 reflog
  'git:worktreeList',
  'git:worktreeAdd',
  'git:worktreeRemove',
  'git:submoduleList',
  'git:submoduleInit',
  'git:submoduleUpdate',
  'git:submoduleSync',
  'git:fileHistory',
  'git:reflog',
]);

/** IDE Git RPC（状态/diff/分支/提交/推送；平台环境） */
const invokeIdeGitRpc = async (
  channel: string,
  rpcArgs: unknown[],
): Promise<Record<string, unknown> | null> => {
  if (!getPlatformElectron()) {
    return null;
  }
  return postNodeServer(
    IDE_GIT_RPC_URL,
    {
      action: channel,
      args: rpcArgs,
      yunaWinId: readYunaWinId(),
    },
    IDE_GIT_RPC_TIMEOUT_MS,
  );
};

/** 平台环境下走真实全文搜索 RPC 的通道集合（搜索/替换） */
const IDE_CONTENT_SEARCH_RPC_CHANNELS = new Set<string>([
  'search:contentSearch',
  'search:contentReplace',
]);

/** IDE 全文搜索 RPC（单 options 对象语义：invoke(channel, options) → body.args=[options]） */
const invokeIdeContentSearchRpc = async (
  channel: string,
  rpcArgs: unknown[],
): Promise<Record<string, unknown> | null> => {
  if (!getPlatformElectron()) {
    return null;
  }
  return postNodeServer(IDE_CONTENT_SEARCH_RPC_URL, {
    action: channel.replace(/^search:/, ''),
    args: rpcArgs,
    yunaWinId: readYunaWinId(),
  });
};

/** 平台环境下走真实插件 RPC 的通道集合（安装/启停/市场/运行态） */
const IDE_PLUGIN_RPC_CHANNELS = new Set<string>([
  'plugins:getState',
  'plugins:getRuntimeState',
  'plugins:refresh',
  'plugins:addMarketplace',
  'plugins:importCliMarketplaces',
  'plugins:refreshMarketplace',
  'plugins:removeMarketplace',
  'plugins:install',
  'plugins:startInstall',
  'plugins:installJob',
  'plugins:listInstallJobs',
  'plugins:cancelInstall',
  'plugins:answerBuildApproval',
  'plugins:getClientEntries',
  'plugins:previewUpgrade',
  'plugins:upgrade',
  'plugins:setEnabled',
  'plugins:uninstall',
  'plugins:pickUserDirectory',
  'plugins:setUserDirectory',
  'plugins:getAutoUpdate',
  'plugins:setAutoUpdate',
  'plugins:checkUpdates',
  'plugins:upgradeAll',
  'plugins:getConfig',
  'plugins:saveConfig',
  'plugins:listBundleRows',
  'plugins:setBundleRowDisabled',
  'plugins:setBundleRowConfig',
  'plugins:previewUninstall',
  'plugins:doctor',
  'plugins:reload',
  'plugins:getServiceCatalog',
  'plugins:preflight',
  // info 宿主组合行配置与 Host Remote 桥（ui-cua 配置面板 / cuaAccess 权限读取）
  'plugins:getHostRowConfig',
  'plugins:saveHostRowConfig',
  // info Host Connection RPC 桥（mnemon/vision 等 main 侧 channel handler 中转）
  'cordis:connectionCall',
  'cordis:remoteCall',
]);

/** 插件 RPC 瞬态失败重试延迟（毫秒）：冷启动期 nodeServer/运行时就绪窗口 */
const PLUGIN_RPC_RETRY_DELAY_MS = 2_000;

/** 最近一次插件 RPC 传输失败详情（ECONNREFUSED/ECONNABORTED 等，unreachable 错误码拼排障后缀用） */
let lastIdePluginRpcErrorDetail = '';

/**
 * 判定插件 RPC 传输失败是否为瞬态（连接被拒/超时/请求中断）：命中时做一次重试
 *
 * @param detail 传输失败详情（axios code）
 * @returns 是否瞬态失败
 */
const isTransientPluginRpcFailure = (detail: string): boolean =>
  detail === 'ECONNREFUSED' || detail === 'ECONNABORTED' || detail === 'EPIPE' || detail === 'request-failed';

/**
 * IDE 插件 RPC（单 payload 对象语义：invoke(channel, payload) → body.payload）
 * 传输失败带错误详情（ECONNREFUSED/ECONNABORTED 等）返回 null；
 * 冷启动期 nodeServer/cordis 运行时未就绪的场景做一次短延迟重试（首请求多为面板首开扇出）
 */
const invokeIdePluginRpc = async (
  channel: string,
  rpcArgs: unknown[],
): Promise<Record<string, unknown> | null> => {
  if (!getPlatformElectron()) {
    return null;
  }
  const post = (): Promise<Record<string, unknown> | null> =>
    postNodeServerDetail(IDE_PLUGIN_RPC_URL, {
      action: channel,
      payload: (rpcArgs[0] ?? {}) as Record<string, unknown>,
      yunaWinId: readYunaWinId(),
    }).then((detail) => {
      if (detail.data) {
        return detail.data;
      }
      // info 传输失败详情挂到模块级镜像：unreachable 错误码拼排障后缀（超时 vs 拒绝连接）
      lastIdePluginRpcErrorDetail = detail.errorDetail;
      return null;
    });
  const first = await post();
  if (first) {
    return first;
  }
  // info 仅连接被拒/超时类瞬态失败重试一次（2s 后），避免冷启动首开面板整片 unreachable
  if (isTransientPluginRpcFailure(lastIdePluginRpcErrorDetail)) {
    await new Promise((resolve) => setTimeout(resolve, PLUGIN_RPC_RETRY_DELAY_MS));
    return post();
  }
  return null;
};

/** 平台环境下走真实更新 RPC 的通道集合（检查/下载/安装/状态） */
const IDE_UPDATE_RPC_CHANNELS = new Set<string>([
  'auto-update:check',
  'auto-update:get-status',
  'auto-update:download',
  'auto-update:install',
  'auto-update:open-folder',
]);

/** IDE 更新 RPC（无参语义：invoke(channel) → body.action） */
const invokeIdeUpdateRpc = async (
  channel: string,
): Promise<Record<string, unknown> | null> => {
  if (!getPlatformElectron()) {
    return null;
  }
  return postNodeServer(IDE_UPDATE_RPC_URL, {
    action: channel,
    yunaWinId: readYunaWinId(),
  });
};

/** 平台环境下走真实设置域扩展 RPC 的通道集合（模型发现/bot 工具/项目 agent 配置/渠道桥接/可绑定 Agent/提示词目录） */
const IDE_SETTINGS_ACTIONS_RPC_CHANNELS = new Set<string>([
  'settings:discoverProviderModels',
  'settings:testBotConnection',
  'settings:importBotSkillFolder',
  'settings:syncBotChannels',
  'settings:botChannelStatus',
  'settings:listBotAgents',
  // info 微信扫码登录四通道与账号态：平台环境必须转发主进程，禁止落到 mock 空实现
  'settings:wechatBotStartScan',
  'settings:wechatBotPollStatus',
  'settings:wechatBotSubmitVerifyCode',
  'settings:wechatBotCancelScan',
  'settings:wechatBotDisconnect',
  'settings:wechatBotListAccounts',
  'workspaceAgent:get',
  'workspaceAgent:set',
  'workspaceAgent:resetYunaDir',
  'settings:agentBehaviorGet',
  'settings:agentBehaviorSet',
  // info 终端会话空闲回收设置：读写主进程 IdeYunaSettingsStore（空闲回收扫描读同一份）
  'settings:terminalGet',
  'settings:terminalSet',
  'settings:agentPersonaList',
  'settings:agentPersonaGet',
  'settings:agentPersonaEffective',
  'settings:agentPersonaCreate',
  'settings:agentPersonaUpdate',
  'settings:agentPersonaDelete',
  'settings:agentPersonaSetEnabled',
  'settings:agentPersonaSetActive',
  'settings:agentPersonaSetTargets',
  'settings:agentPersonaReadFiles',
  'settings:agentPersonaWriteFile',
  'settings:agentPersonaGetApplyScopes',
  'settings:agentPersonaSetApplyScopes',
  'settings:agentPersonaSetStCompat',
  'settings:agentPersonaImportCard',
  'settings:agentPersonaExportCard',
  'settings:agentPersonaReadCard',
  'settings:agentPersonaConvertToManual',
  'settings:agentPersonaReadLorebook',
  'settings:agentPersonaPreviewLorebook',
  'settings:agentPersonaCopyToOriginal',
  'settings:agentPersonaSetThreadOverride',
  'settings:agentPersonaClearThreadOverride',
  'promptCatalog:list',
  'promptCatalog:getOverride',
  'promptCatalog:setOverride',
  'promptCatalog:clearOverride',
]);

/** IDE 设置域扩展 RPC（单 payload 对象语义） */
const invokeIdeSettingsActionsRpc = async (
  channel: string,
  rpcArgs: unknown[],
): Promise<Record<string, unknown> | null> => {
  if (!getPlatformElectron()) {
    return null;
  }
  return postNodeServer(IDE_SETTINGS_ACTIONS_RPC_URL, {
    action: channel,
    payload: (rpcArgs[0] ?? {}) as Record<string, unknown>,
    yunaWinId: readYunaWinId(),
  });
};

/** IDE 飞书授权 RPC 路由 */
const IDE_FEISHU_RPC_URL = '/ide/feishu/rpc';

/** 平台环境下走真实飞书授权 RPC 的通道集合（回调地址/授权/取消/断开/静默续签） */
const IDE_FEISHU_RPC_CHANNELS = new Set<string>([
  'feishu:getCallbackUrls',
  'feishu:runOauth',
  'feishu:cancelOauth',
  'feishu:disconnect',
  'feishu:ensureFreshUserToken',
]);

/** IDE 飞书授权 RPC（单 payload 对象语义：integrationId） */
const invokeIdeFeishuRpc = async (
  channel: string,
  rpcArgs: unknown[],
): Promise<Record<string, unknown> | null> => {
  if (!getPlatformElectron()) {
    return null;
  }
  return postNodeServer(IDE_FEISHU_RPC_URL, {
    action: channel,
    ...((rpcArgs[0] ?? {}) as Record<string, unknown>),
    yunaWinId: readYunaWinId(),
  });
};

/** IDE Provider OAuth 登录 RPC 路由 */
const IDE_PROVIDER_OAUTH_RPC_URL = '/ide/provider-oauth/rpc';

/** 平台环境下走真实 Provider OAuth RPC 的通道集合（登录/取消） */
const IDE_PROVIDER_OAUTH_RPC_CHANNELS = new Set<string>([
  'settings:runProviderOAuthLogin',
  'settings:cancelProviderOAuthLogin',
]);

/** IDE Provider OAuth RPC（单 payload 对象语义：provider/providers/entries 等） */
const invokeIdeProviderOauthRpc = async (
  channel: string,
  rpcArgs: unknown[],
): Promise<Record<string, unknown> | null> => {
  if (!getPlatformElectron()) {
    return null;
  }
  return postNodeServer(IDE_PROVIDER_OAUTH_RPC_URL, {
    action: channel,
    payload: (rpcArgs[0] ?? {}) as Record<string, unknown>,
    yunaWinId: readYunaWinId(),
  });
};

/** 平台环境下映射转发宿主 /mcp/* 端点的通道集合 */
const IDE_MCP_INVOKE_CHANNELS = new Set<string>([
  'mcp:getServers',
  'mcp:getStatuses',
  'mcp:saveServer',
  'mcp:startServer',
  'mcp:stopServer',
  'mcp:restartServer',
  'mcp:trustServer',
  'mcp:deleteServer',
  'mcp:listPrompts',
  'mcp:listResources',
  'mcp:getPrompt',
  'mcp:readResource',
  'mcp:reauthServer',
  'mcp:unauthorizeServer',
  'mcp:retryServer',
  'mcp:setBuiltinEnabled',
  'mcp:ghAuthStart',
  'mcp:ghAuthStatus',
  'mcp:getBuiltinSettings',
  'mcp:setBuiltinSettings',
  'mcp:trustServer',
]);

/** IDE 专属 MCP 通道集合（转发宿主 /ide/mcp/rpc，仅操作 ide. 前缀临时 server） */
const IDE_MCP_IDE_RPC_CHANNELS = new Set<string>([
  'mcp:ideConnect',
  'mcp:ideDisconnect',
  'mcp:ideRemove',
  'mcp:ideStatuses',
]);

/** 宿主 MCP 配置/运行时的宽松读取形状 */
type HostMcpRecord = Record<string, unknown>;

/** 宿主传输类型 → IDE 传输类型（streamableHttp 归一为 http） */
const hostTransportToIde = (raw: unknown): string => {
  const t = String(raw ?? '');
  return t === 'streamableHttp' ? 'http' : t;
};

/** IDE 传输类型 → 宿主传输类型 */
const ideTransportToHost = (raw: unknown): string => {
  const t = String(raw ?? '');
  return t === 'http' ? 'streamableHttp' : t;
};

/** 宿主运行时状态 → IDE 状态（reconnecting 归一 connecting；pending-trust 归一 error 并带提示） */
const mapHostRuntimeStatus = (
  runtime: HostMcpRecord | undefined,
): { status: string; error?: string } => {
  const raw = String(runtime?.status ?? 'not_started');
  if (raw === 'reconnecting') return { status: 'connecting' };
  if (raw === 'crashed' || raw === 'pending-trust') {
    return {
      status: 'error',
      error:
        raw === 'pending-trust'
          ? '该 server 需先在宿主应用设置中信任'
          : String(runtime?.error ?? 'server crashed'),
    };
  }
  if (raw === 'not_started') return { status: 'stopped' };
  return {
    status: raw,
    error: runtime?.error ? String(runtime.error) : undefined,
  };
};

/** 宿主 server 配置 → IDE McpServerConfig（字段名/枚举差异归一，保留内置标识） */
const mapHostServerToIde = (s: HostMcpRecord): HostMcpRecord => ({
  id: String(s.id ?? ''),
  name: String(s.name ?? ''),
  enabled: s.isActive !== false,
  transport: hostTransportToIde(s.transport),
  command: s.command,
  args: s.args,
  env: s.env,
  url: s.baseUrl,
  headers: s.headers,
  autoStart: s.autoStart !== false,
  timeout: s.timeout,
  // info 内置/插件标识透传：IDE 侧区分「宿主内置」与「宿主用户自建」，内置项禁止删除/编辑配置
  isBuiltin: s.isBuiltin === true,
  builtinId: typeof s.builtinId === 'string' ? s.builtinId : undefined,
  source: typeof s.source === 'string' ? s.source : undefined,
  // info 宿主扩展字段透传：保存更新与工具开关需要保留宿主已配置状态
  autoApproveTools: Array.isArray(s.autoApproveTools)
    ? s.autoApproveTools.map(String)
    : undefined,
  disabledTools: Array.isArray(s.disabledTools)
    ? s.disabledTools.map(String)
    : undefined,
  disabledAutoApproveTools: Array.isArray(s.disabledAutoApproveTools)
    ? s.disabledAutoApproveTools.map(String)
    : undefined,
  isTrusted: s.isTrusted === true,
  sortOrder: typeof s.sortOrder === 'number' ? s.sortOrder : undefined,
  shareWithOpenclaw: s.shareWithOpenclaw === true,
  isActive: s.isActive !== false,
});

/** 宿主运行时信息 → IDE McpServerStatus（tools 透传，resources/prompts 宿主未提供） */
const mapHostRuntimeToIdeStatus = (
  id: string,
  runtime: HostMcpRecord | undefined,
  config: HostMcpRecord | undefined,
): HostMcpRecord => {
  if (config && config.isActive === false) {
    return { id, status: 'disabled', tools: [], resources: [], prompts: [] };
  }
  const { status, error } = mapHostRuntimeStatus(runtime);
  const tools = Array.isArray(runtime?.tools) ? runtime.tools : [];
  return {
    id,
    status,
    error,
    tools,
    resources: [],
    prompts: [],
  };
};

/**
 * MCP 管理通道分发（映射宿主 /mcp/* 端点；服务不可达返回 null 由调用方兜底）
 */
const invokeIdeMcp = async (
  channel: string,
  rpcArgs: unknown[],
): Promise<Record<string, unknown> | null> => {
  // info 读取宿主列表并映射为 IDE 形状
  const loadHostList = async (): Promise<{
    servers: HostMcpRecord[];
    runtimes: Record<string, HostMcpRecord>;
  } | null> => {
    const resp = await postNodeServer('/mcp/list-servers', { yunaWinId: readYunaWinId() });
    if (!resp || resp.ok === false) {
      return null;
    }
    const data = (resp.data ?? {}) as HostMcpRecord;
    return {
      servers: Array.isArray(data.servers)
        ? (data.servers as HostMcpRecord[])
        : [],
      runtimes: (data.runtimes ?? {}) as Record<string, HostMcpRecord>,
    };
  };

  if (channel === 'mcp:getServers') {
    const list = await loadHostList();
    if (!list) return null;
    return { ok: true, servers: list.servers.map(mapHostServerToIde) };
  }
  if (channel === 'mcp:getStatuses') {
    const list = await loadHostList();
    if (!list) return null;
    return {
      ok: true,
      statuses: list.servers.map((s) =>
        mapHostRuntimeToIdeStatus(
          String(s.id ?? ''),
          list.runtimes[String(s.id ?? '')],
          s,
        ),
      ),
    };
  }
  // info 保存：无 id 新增（add 后自动连接），有 id 更新（enabled/isActive 语义映射）
  if (channel === 'mcp:saveServer') {
    const payload = (rpcArgs[0] ?? {}) as HostMcpRecord;
    const hostConfig: HostMcpRecord = {
      name: String(payload.name ?? ''),
      transport: ideTransportToHost(payload.transport),
      command: payload.command,
      args: payload.args,
      env: payload.env,
      baseUrl: payload.url,
      headers: payload.headers,
      autoStart: payload.autoStart !== false,
      autoApproveTools: Array.isArray(payload.autoApproveTools)
        ? payload.autoApproveTools.map(String)
        : [],
      disabledTools: Array.isArray(payload.disabledTools)
        ? payload.disabledTools.map(String)
        : [],
      disabledAutoApproveTools: Array.isArray(payload.disabledAutoApproveTools)
        ? payload.disabledAutoApproveTools.map(String)
        : [],
      isTrusted: false,
      sortOrder: 0,
      isActive: payload.enabled !== false,
      shareWithOpenclaw: false,
      timeout: payload.timeout,
    };
    const id = String(payload.id ?? '');
    if (id) {
      // info 更新分支：先取宿主现值；载荷未携带的工具列表沿用宿主值，
      // info 避免 IDE 侧普通保存覆盖宿主已配置的工具白名单与信任状态
      const list = await loadHostList();
      const existing = list?.servers.find((s) => String(s.id ?? '') === id);
      const patch: HostMcpRecord = {
        ...hostConfig,
        ...(existing
          ? {
              autoApproveTools: Array.isArray(payload.autoApproveTools)
                ? payload.autoApproveTools.map(String)
                : (existing.autoApproveTools ?? []),
              disabledTools: Array.isArray(payload.disabledTools)
                ? payload.disabledTools.map(String)
                : (existing.disabledTools ?? []),
              disabledAutoApproveTools: Array.isArray(payload.disabledAutoApproveTools)
                ? payload.disabledAutoApproveTools.map(String)
                : (existing.disabledAutoApproveTools ?? []),
              isTrusted: existing.isTrusted ?? false,
              sortOrder: existing.sortOrder ?? 0,
            }
          : {}),
      };
      // info 宿主 handler 读 requestBody.body.<字段>（express req.body），载荷平铺
      const resp = await postNodeServer('/mcp/update-server', {
        serverId: id,
        patch,
      });
      return resp ?? null;
    }
    const resp = await postNodeServer('/mcp/add-server', hostConfig);
    if (!resp) {
      return null;
    }
    // info 新增后自动连接，减少一次手动启动
    const serverId = String(
      (resp.data as HostMcpRecord | undefined)?.serverId ?? '',
    );
    if (serverId) {
      await postNodeServer('/mcp/connect', { serverId });
    }
    return resp;
  }
  // info 启动/停止/重启：载荷 {id} 映射宿主 {serverId}
  // info 兼容裸字符串 id（SettingsMcpPanel/useSettings 传 shell.invoke('mcp:startServer', id)）
  if (
    channel === 'mcp:startServer' ||
    channel === 'mcp:stopServer' ||
    channel === 'mcp:restartServer'
  ) {
    const rawArg = rpcArgs[0];
    const payload =
      typeof rawArg === 'string'
        ? { id: rawArg }
        : ((rawArg ?? {}) as HostMcpRecord);
    const serverId = String(payload.id ?? '');
    if (!serverId) {
      return { ok: false, error: 'invalid-server-id' };
    }
    const url =
      channel === 'mcp:startServer'
        ? '/mcp/connect'
        : channel === 'mcp:stopServer'
          ? '/mcp/disconnect'
          : '/mcp/restart';
    // info 宿主 handler 读 requestBody.body.<字段>（express req.body），载荷平铺
    // info Detail 版透出 500 业务文案（如 gh CLI 未安装），避免不可达误报
    const resp = await postNodeServerDetail(url, { serverId });
    if (!resp.data) {
      return {
        ok: false,
        error: resp.errorMessage ?? (resp.errorDetail ? 'ide-mcp-service-unreachable' : 'server 未返回数据'),
      };
    }
    // info stop 无运行时回包，直接成功；start/restart 以连接状态判定
    if (channel === 'mcp:stopServer') {
      return { ok: true };
    }
    const info = ((resp.data as HostMcpRecord | null)?.data ?? {}) as HostMcpRecord;
    const { status, error } = mapHostRuntimeStatus(info);
    return {
      ok: status === 'connected',
      error:
        status === 'connected'
          ? undefined
          : (error ?? `server 状态为 ${status}`),
    };
  }
  // info 按需内置 server 启用/停用：载荷 {serverId, enabled} → /mcp/builtin-set-enabled
  if (channel === 'mcp:setBuiltinEnabled') {
    const payload = (rpcArgs[0] ?? {}) as HostMcpRecord;
    const serverId = String(payload.serverId ?? '');
    const enabled = payload.enabled === true;
    if (!serverId) {
      return { ok: false, error: 'invalid-server-id' };
    }
    // info Detail 版透出 500 业务文案（如 gh CLI 未安装），axios reject 时 axiosInstance 拦截器已 toast 过
    const resp = await postNodeServerDetail('/mcp/builtin-set-enabled', { serverId, enabled });
    if (!resp.data) {
      return {
        ok: false,
        error: resp.errorMessage ?? (resp.errorDetail ? 'ide-mcp-service-unreachable' : 'server 未返回数据'),
      };
    }
    const info = (resp.data.data ?? {}) as HostMcpRecord;
    const { status, error } = mapHostRuntimeStatus(info);
    return {
      ok: status === 'connected' || (!enabled && status === 'stopped'),
      error: status === 'connected' || !enabled ? undefined : (error ?? `server 状态为 ${status}`),
    };
  }
  // info 用户 server 重试连接（错误/停止态）：载荷 {id} → /mcp/retry
  if (channel === 'mcp:retryServer') {
    const rawArg = rpcArgs[0];
    const payload = typeof rawArg === 'string' ? { id: rawArg } : ((rawArg ?? {}) as HostMcpRecord);
    const serverId = String(payload.id ?? '');
    if (!serverId) {
      return { ok: false, error: 'invalid-server-id' };
    }
    const resp = await postNodeServerDetail('/mcp/retry', { serverId });
    if (!resp.data) {
      return {
        ok: false,
        error: resp.errorMessage ?? (resp.errorDetail ? 'ide-mcp-service-unreachable' : 'server 未返回数据'),
      };
    }
    const info = (resp.data.data ?? {}) as HostMcpRecord;
    const { status, error } = mapHostRuntimeStatus(info);
    return {
      ok: status === 'connected',
      error: status === 'connected' ? undefined : (error ?? `server 状态为 ${status}`),
    };
  }
  // info gh CLI 设备码登录：发起登录，回包 {ok, code, url} 或 {ok:false, error}
  if (channel === 'mcp:ghAuthStart') {
    // info gh auth login -w 需等待用户浏览器授权（最长 15 分钟），放宽到 15 分钟超时
    const resp = await postNodeServerDetail('/mcp/gh-auth-start', {}, 15 * 60_000);
    if (!resp.data) {
      return {
        ok: false,
        error: resp.errorMessage ?? (resp.errorDetail ? 'ide-mcp-service-unreachable' : 'server 未返回数据'),
      };
    }
    const session = ((resp.data as HostMcpRecord | null)?.data ?? {}) as HostMcpRecord;
    return {
      ok: Boolean(session.code && session.url),
      code: String(session.code ?? ''),
      url: String(session.url ?? ''),
    };
  }
  // info gh CLI 登录状态查询：回包 {ok, loggedIn, user}
  if (channel === 'mcp:ghAuthStatus') {
    const resp = await postNodeServerDetail('/mcp/gh-auth-status', {});
    if (!resp.data) {
      return {
        ok: false,
        error: resp.errorMessage ?? (resp.errorDetail ? 'ide-mcp-service-unreachable' : 'server 未返回数据'),
      };
    }
    const status = ((resp.data as HostMcpRecord | null)?.data ?? {}) as HostMcpRecord;
    return { ok: true, loggedIn: status.loggedIn === true, user: String(status.user ?? '') };
  }
  // info 信任 stdio server（安全门控确认）：宿主置 isTrusted 并自动连接，返回运行时状态
  if (channel === 'mcp:trustServer') {
    const rawArg = rpcArgs[0];
    const payload =
      typeof rawArg === 'string'
        ? { serverId: rawArg }
        : ((rawArg ?? {}) as HostMcpRecord);
    const serverId = String(payload.serverId ?? payload.id ?? '');
    if (!serverId) {
      return { ok: false, error: 'invalid-server-id' };
    }
    const resp = await postNodeServer('/mcp/trust-server', { serverId });
    if (!resp) {
      return null;
    }
    const info = (resp.data ?? {}) as HostMcpRecord;
    const { status, error } = mapHostRuntimeStatus(info);
    return {
      ok: status === 'connected',
      status,
      error:
        status === 'connected'
          ? undefined
          : (error ?? `server 状态为 ${status}`),
    };
  }
  // info 删除：载荷 {id} 映射宿主 {serverId}，宿主无运行时回包直接成功
  if (channel === 'mcp:deleteServer') {
    // info 兼容裸字符串 id（与 start/stop/restart 一致的容错）
    const rawArg = rpcArgs[0];
    const payload =
      typeof rawArg === 'string'
        ? { id: rawArg }
        : ((rawArg ?? {}) as HostMcpRecord);
    const serverId = String(payload.id ?? '');
    if (!serverId) {
      return { ok: false, error: 'invalid-server-id' };
    }
    // info 宿主 handler 读 requestBody.body.<字段>（express req.body），载荷平铺
    const resp = await postNodeServer('/mcp/remove-server', { serverId });
    if (!resp) {
      return null;
    }
    return { ok: true };
  }
  // info 提示模板列表：载荷 {serverId}，回包 {prompts}
  if (channel === 'mcp:listPrompts' || channel === 'mcp:listResources') {
    const rawArg = rpcArgs[0];
    const payload = typeof rawArg === 'string' ? { serverId: rawArg } : ((rawArg ?? {}) as HostMcpRecord);
    const serverId = String(payload.serverId ?? '');
    if (!serverId) {
      return { ok: false, error: 'invalid-server-id', prompts: [], resources: [] };
    }
    const url = channel === 'mcp:listPrompts' ? '/mcp/list-prompts' : '/mcp/list-resources';
    const resp = await postNodeServer(url, { serverId });
    if (!resp) {
      return null;
    }
    const data = (resp.data ?? {}) as HostMcpRecord;
    return {
      ok: true,
      prompts: channel === 'mcp:listPrompts' && Array.isArray(data.prompts) ? data.prompts : [],
      resources: channel === 'mcp:listResources' && Array.isArray(data.resources) ? data.resources : [],
    };
  }
  // info 提示模板内容：载荷 {serverId, name, args, tokens}，回包原样透传
  if (channel === 'mcp:getPrompt') {
    const payload = (rpcArgs[0] ?? {}) as HostMcpRecord;
    const serverId = String(payload.serverId ?? '');
    const name = String(payload.name ?? '');
    if (!serverId || !name) {
      return { ok: false, error: 'invalid-prompt-request' };
    }
    const resp = await postNodeServer('/mcp/get-prompt', {
      serverId,
      name,
      args: (payload.args ?? {}) as Record<string, string>,
      tokens: Array.isArray(payload.tokens) ? (payload.tokens as string[]) : [],
    });
    if (!resp) {
      return null;
    }
    return { ok: true, content: resp.data };
  }
  // info 资源内容：载荷 {serverId, uri}，回包原样透传
  if (channel === 'mcp:readResource') {
    const payload = (rpcArgs[0] ?? {}) as HostMcpRecord;
    const serverId = String(payload.serverId ?? '');
    const uri = String(payload.uri ?? '');
    if (!serverId || !uri) {
      return { ok: false, error: 'invalid-resource-request' };
    }
    const resp = await postNodeServer('/mcp/read-resource', { serverId, uri });
    if (!resp) {
      return null;
    }
    return { ok: true, content: resp.data };
  }
  // info 授权治理：重新授权 / 取消授权（宿主统一返回 {ok,status,error}）
  if (channel === 'mcp:reauthServer' || channel === 'mcp:unauthorizeServer') {
    const rawArg = rpcArgs[0];
    const payload = typeof rawArg === 'string' ? { serverId: rawArg } : ((rawArg ?? {}) as HostMcpRecord);
    const serverId = String(payload.serverId ?? payload.id ?? '');
    if (!serverId) {
      return { ok: false, status: 'error', error: 'invalid-server-id' };
    }
    const url = channel === 'mcp:reauthServer' ? '/mcp/reauthorize' : '/mcp/unauthorize';
    const resp = await postNodeServer(url, { serverId });
    if (!resp) {
      return null;
    }
    const data = (resp.data ?? {}) as HostMcpRecord;
    return {
      ok: data.ok === true,
      status: String(data.status ?? (data.ok === true ? 'connected' : 'error')),
      error: typeof data.error === 'string' ? data.error : undefined,
      // info 真实授权地址透传（仅后端已回传时携带，不在此自造）
      ...(typeof data.authorizationUrl === 'string' && data.authorizationUrl
        ? { authorizationUrl: data.authorizationUrl }
        : {}),
    };
  }
  // info 模型自主安装设置读取：宿主返回 {data: settings}，映射为 {ok, settings}
  if (channel === 'mcp:getBuiltinSettings') {
    const resp = await postNodeServer('/mcp/get-builtin-settings', {});
    if (!resp) {
      return null;
    }
    return { ok: true, settings: (resp.data ?? {}) as HostMcpRecord };
  }
  // info 模型自主安装设置更新：载荷平铺为 {settings}，成功后回传服务端归一结果
  if (channel === 'mcp:setBuiltinSettings') {
    const payload = (rpcArgs[0] ?? {}) as HostMcpRecord;
    const resp = await postNodeServer('/mcp/set-builtin-settings', { settings: payload });
    if (!resp) {
      return null;
    }
    return { ok: true, settings: (resp.data ?? payload) as HostMcpRecord };
  }
  return null;
};

/**
 * IDE 专属 MCP 通道分发（转发宿主 /ide/mcp/rpc；IDE 形状配置由宿主归一）
 */
const invokeIdeMcpIdeRpc = async (
  channel: string,
  rpcArgs: unknown[],
): Promise<Record<string, unknown> | null> => {
  // info 通道名 → 宿主动作（mcp:ideConnect → connect）
  const action = channel.replace(/^mcp:ide/, '').toLowerCase();
  const first = rpcArgs[0];
  const args =
    channel === 'mcp:ideStatuses'
      ? [Array.isArray(first) ? first : []]
      : typeof first === 'string'
        ? [first, rpcArgs[1] ?? {}]
        : [(first as HostMcpRecord | undefined)?.id ?? '', first ?? {}];
  const resp = await postNodeServer('/ide/mcp/rpc', { action, args });
  if (!resp) {
    return null;
  }
  // info statuses：宿主运行时状态归一为 IDE 状态枚举
  if (channel === 'mcp:ideStatuses') {
    const raw = (resp.data ?? resp) as HostMcpRecord;
    const statuses = Array.isArray(raw.statuses) ? (raw.statuses as HostMcpRecord[]) : [];
    return {
      ok: true,
      statuses: statuses.map((s) => {
        const { status, error } = mapHostRuntimeStatus(s);
        return { ...s, status, error };
      }),
    };
  }
  // info connect：归一运行时回包状态
  if (channel === 'mcp:ideConnect') {
    // info 响应体无 data 包装（handler 直接返回 {ok, runtime}），兼容两种取值
    const data = (resp.data ?? resp) as HostMcpRecord;
    if (resp.ok === false) {
      return { ok: false, error: String(resp.error ?? 'connect-failed') };
    }
    const runtime = (data.runtime ?? {}) as HostMcpRecord;
    const { status, error } = mapHostRuntimeStatus(runtime);
    return { ok: status === 'connected', error: status === 'connected' ? undefined : error };
  }
  return { ok: resp.ok !== false, error: resp.ok === false ? String(resp.error ?? '') : undefined };
};

/**
 * 读取宿主平台全局启用的 Skills（洋葱圈内圈只读引用）
 */
const invokeIdeSkillsGlobal = async (): Promise<Record<string, unknown> | null> => {
  const resp = await postNodeServer('/skill-manager/list', {});
  if (!resp || resp.ok === false) {
    return null;
  }
  const data = (resp.data ?? {}) as HostMcpRecord;
  const groups = [
    ...(Array.isArray(data.bundledSkills) ? (data.bundledSkills as HostMcpRecord[]) : []),
    ...(Array.isArray(data.customSkills) ? (data.customSkills as HostMcpRecord[]) : []),
  ];
  return {
    ok: true,
    inheritOpenclaw: data.inheritOpenclaw !== false,
    skills: groups.map((s) => ({
      id: `inherited-skill:${String(s.slug ?? '')}`,
      name: String(s.name ?? s.slug ?? ''),
      description: String(s.description ?? ''),
      slug: String(s.slug ?? ''),
      // info 正文只读引用宿主安装目录，IDE 侧不落地；模型注入走主进程 systemPromptFragment
      content: '',
      enabled: s.enabled !== false,
      origin: 'global' as const,
      source: String(s.source ?? ''),
      isBundled: s.isBundled === true,
    })),
  };
};

/**
 * Skills 市场双源聚合搜索（claude-plugins.dev + skills.sh，宿主后端聚合）
 */
const invokeIdeSkillsMarketSearch = async (args: unknown[]): Promise<Record<string, unknown> | null> => {
  const query = String((args[0] as Record<string, unknown> | undefined)?.query ?? '').trim();
  const resp = await postNodeServer('/skill-manager/search', { query }, 30_000);
  if (!resp || resp.ok === false) {
    return null;
  }
  const data = (resp.data ?? {}) as HostMcpRecord;
  return { ok: true, results: Array.isArray(data.results) ? data.results : [] };
};

/**
 * Skills 市场 clawhub 单源搜索（ClawHub CLI，返回原始项由渲染层归一）
 */
const invokeIdeSkillsClawhubSearch = async (args: unknown[]): Promise<Record<string, unknown> | null> => {
  const query = String((args[0] as Record<string, unknown> | undefined)?.query ?? '').trim();
  const resp = await postNodeServer('/openclaw/skills/search', { query }, 30_000);
  if (!resp || resp.ok === false) {
    return null;
  }
  return { ok: true, results: Array.isArray(resp.results) ? resp.results : [] };
};

/**
 * Skills 市场安装（落宿主全局技能库 ~/.openclaw/skills，IDE 继承链路自动生效）
 * clawhub 源走 /openclaw/skills/install（ClawHubService 内置 CLI，与宿主市场同路径）；
 * claude-plugins/skills.sh 源走 /skill-manager/install（SkillService git clone）
 */
const invokeIdeSkillsMarketInstall = async (args: unknown[]): Promise<Record<string, unknown> | null> => {
  const payload = (args[0] ?? {}) as Record<string, unknown>;
  const source = String(payload.source ?? '');
  const identifier = String(payload.identifier ?? '');
  // info 脚本审批标记原样透传宿主；缺省视为未批准
  const approveScripts = payload.approveScripts === true;
  const expectedIntegrity = typeof payload.expectedIntegrity === 'string' ? payload.expectedIntegrity : undefined;
  if (!source || !identifier) {
    return { ok: false, error: 'invalid-input' };
  }
  if (source === 'clawhub') {
    const clawhubResp = await postNodeServer('/openclaw/skills/install', { slug: identifier, approveScripts }, 300_000);
    if (!clawhubResp) {
      return null;
    }
    if (clawhubResp.success === false) {
      return { ok: false, error: String(clawhubResp.error ?? 'install-failed') };
    }
    return { ok: true, skill: null };
  }
  const resp = await postNodeServer(
    '/skill-manager/install',
    { source, identifier, approveScripts, ...(expectedIntegrity ? { expectedIntegrity } : {}) },
    300_000,
  );
  if (!resp) {
    return null;
  }
  const data = (resp.data ?? {}) as HostMcpRecord;
  if (data.success === false) {
    return { ok: false, error: String(data.error ?? 'install-failed') };
  }
  return { ok: true, skill: data.skill ?? null };
};

/**
 * MCP 市场 npm 搜索（宿主 /mcp/npm-search，后端原生 fetch 免 CORS）
 */
const invokeIdeMcpNpmSearch = async (args: unknown[]): Promise<Record<string, unknown> | null> => {
  const payload = (args[0] ?? {}) as Record<string, unknown>;
  const query = String(payload.query ?? '').trim();
  if (!query) {
    return { ok: true, packages: [] };
  }
  const size = Number(payload.size ?? 50) || 50;
  const resp = await postNodeServer('/mcp/npm-search', { query, size }, 30_000);
  if (!resp || resp.ok === false) {
    return null;
  }
  const data = (resp.data ?? {}) as HostMcpRecord;
  return { ok: true, packages: Array.isArray(data.packages) ? data.packages : [] };
};

/**
 * MCP 市场安装（宿主 /mcp/add-server，stdio npx 直装，参数与宿主市场安装行为一致）
 * shareWithOpenclaw=true 同步 OpenClaw；不自动连接，装完由用户在列表手动连接启用
 */
const invokeIdeMcpMarketInstall = async (args: unknown[]): Promise<Record<string, unknown> | null> => {
  const payload = (args[0] ?? {}) as Record<string, unknown>;
  const name = String(payload.name ?? '').trim();
  const fullName = String(payload.fullName ?? '').trim();
  if (!name || !fullName) {
    return { ok: false, error: 'invalid-input' };
  }
  // info 市场安装即信任：IDE 市场为内置可信 npm 源，用户点击安装即显式批准该 server；
  // info 若默认 isTrusted=false，IDE 内无信任入口（宿主语义），server 永远 pending-trust 形成死链
  const resp = await postNodeServer('/mcp/add-server', {
    name,
    transport: 'stdio',
    command: 'npx',
    args: ['-y', fullName],
    env: {},
    autoStart: false,
    autoApproveTools: [],
    disabledTools: [],
    disabledAutoApproveTools: [],
    isTrusted: true,
    sortOrder: 0,
    isActive: true,
    shareWithOpenclaw: true,
    timeout: 120000,
    source: 'market',
  }, 300_000);
  if (!resp) {
    return null;
  }
  const data = (resp.data ?? {}) as HostMcpRecord;
  if (data.ok === false) {
    return { ok: false, error: String(data.error ?? 'install-failed') };
  }
  // info 安装成功后异步预连接（不阻塞安装返回）：首连触发 npx 下载，工具发现就绪后模型即可搜索调用
  const serverId = data.serverId;
  if (serverId) {
    void postNodeServer('/mcp/connect', { serverId }, 300_000);
  }
  return { ok: true, serverId: serverId ?? null };
};

/** 平台 IPC 推送订阅（多参推送展开转发给回调；浏览器模式返回 noop） */
const subscribePlatformChannel = (
  channel: string,
  listener: (...args: unknown[]) => void,
): Unsubscribe => {
  const ipc = getPlatformIpc();
  if (!ipc) {
    return noopUnsubscribe;
  }
  const wrapped = (...args: unknown[]): void => {
    listener(...args);
  };
  // info preload on() 返回针对其内部包装器的精准取消函数；优先采用，
  // 否则回退 off(wrapped)（对 preload 包装语义无效，仅兜底直连 ipcRenderer 场景）
  const unsub = (ipc.on as (ch: string, fn: unknown) => unknown)(
    channel,
    wrapped,
  );
  if (typeof unsub === 'function') {
    return unsub as Unsubscribe;
  }
  return () => {
    ipc.off(channel, wrapped);
  };
};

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

/** 平台 chat 事件桥是否已建立（多订阅者共享单一 IPC 监听，避免重复注册） */
let platformChatBridgeReady = false;

/** 确保平台 chat 事件只注册一份 IPC 监听并广播到 chatListeners */
const ensurePlatformChatBridge = (): void => {
  if (platformChatBridgeReady) {
    return;
  }
  // info 平台 IPC 未就绪时不置位，留待后续订阅重试，避免桥永久缺失
  if (!getPlatformIpc()) {
    return;
  }
  platformChatBridgeReady = true;
  subscribePlatformChannel(IDE_CHAT_EVENT_CHANNEL, (payload) => emitChatEvent(payload));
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
      url.hash = '#/yuna';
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
  // info IDE 插件容器：平台环境插件通道走真实 plugin RPC（单 payload 对象语义）
  if (IDE_PLUGIN_RPC_CHANNELS.has(channel)) {
    if (getPlatformElectron()) {
      const pluginResult = await invokeIdePluginRpc(channel, args);
      if (pluginResult) {
        return pluginResult;
      }
      // info unreachable 带传输详情后缀（ECONNABORTED=超时排队 / ECONNREFUSED=服务未监听），排障可直接区分
      return {
        ok: false,
        error: lastIdePluginRpcErrorDetail
          ? `ide-plugin-service-unreachable (${lastIdePluginRpcErrorDetail})`
          : 'ide-plugin-service-unreachable',
      };
    }
  }
  // info IDE 自动更新：平台环境更新通道走真实 update RPC
  if (IDE_UPDATE_RPC_CHANNELS.has(channel)) {
    if (getPlatformElectron()) {
      const updateResult = await invokeIdeUpdateRpc(channel);
      if (updateResult) {
        return updateResult;
      }
      return { ok: false, error: 'ide-update-service-unreachable' };
    }
  }
  // info IDE 设置域扩展：模型发现/bot 工具/项目 agent 配置走真实 RPC
  if (IDE_SETTINGS_ACTIONS_RPC_CHANNELS.has(channel)) {
    if (getPlatformElectron()) {
      const actionsResult = await invokeIdeSettingsActionsRpc(channel, args);
      if (actionsResult) {
        return actionsResult;
      }
      return { ok: false, error: 'ide-settings-actions-service-unreachable' };
    }
  }
  // info IDE 飞书授权：平台环境授权通道走真实 feishu RPC
  if (IDE_FEISHU_RPC_CHANNELS.has(channel)) {
    if (getPlatformElectron()) {
      const feishuResult = await invokeIdeFeishuRpc(channel, args);
      if (feishuResult) {
        return feishuResult;
      }
      return { ok: false, error: 'ide-feishu-service-unreachable' };
    }
  }
  // info IDE Provider OAuth：平台环境登录/取消通道走真实 provider-oauth RPC
  if (IDE_PROVIDER_OAUTH_RPC_CHANNELS.has(channel)) {
    if (getPlatformElectron()) {
      const oauthResult = await invokeIdeProviderOauthRpc(channel, args);
      if (oauthResult) {
        return oauthResult;
      }
      return { ok: false, error: 'ide-provider-oauth-service-unreachable' };
    }
  }
  // info IDE 内置 agent：平台环境线程/对话通道走真实 agent RPC
  // info 平台环境服务不可达时显式失败（避免静默回落 mock 假成功误导用户）；
  // info 浏览器环境继续走 mock 单窗模拟
  if (IDE_CHAT_RPC_CHANNELS.has(channel)) {
    if (getPlatformElectron()) {
      // info detailed 版本：服务不可达时 error 携带错误码（ECONNREFUSED/超时），UI 文案可直接定位
      const chatResult = await invokeIdeChatRpcDetailed(channel, args);
      if (chatResult.ok !== false) {
        return chatResult;
      }
      // info 宽松兜底形状：各消费端均按字段读取并带缺省兜底
      return {
        ...chatResult,
        threads: [],
        currentId: null,
        messages: [],
        keys: [],
        plan: null,
      };
    }
  }
  // info plan 虚拟路径（.yuna/plans/）的文件写入转发 chatRpc 持久化，其余 fs 通道保持 mock
  if (
    channel === 'fs:writeFile' &&
    typeof args[0] === 'string' &&
    args[0].startsWith('.yuna/plans/')
  ) {
    const planWrite = await invokeIdeChatRpc('plan:writeFileRel', [
      args[0],
      args[1],
    ]);
    if (planWrite) {
      return planWrite;
    }
    // info 平台环境 chatRpc 不可达时显式失败，避免穿透到 workspace RPC 造成存储漂移
    if (getPlatformElectron()) {
      return { ok: false, error: 'ide-chat-service-unreachable' };
    }
  }
  // info plan 虚拟路径的文件读取转发 chatRpc（编辑器打开 plan 文档；浏览器环境落回 mock）
  if (
    (channel === 'fs:readFile' || channel === 'fs:readTextPreview') &&
    typeof args[0] === 'string' &&
    args[0].startsWith('.yuna/plans/')
  ) {
    const planRead = await invokeIdeChatRpc('plan:readFile', [args[0]]);
    if (planRead && planRead.ok) {
      // info fs:readFile 消费端期望 {ok, content}；fs:readTextPreview 期望 SafeTextPreviewReadResult 形状
      return channel === 'fs:readFile'
        ? { ok: true, content: String(planRead.content ?? '') }
        : {
            ok: true,
            canReadText: true,
            content: String(planRead.content ?? ''),
            previewKind: 'text',
          };
    }
    // info 平台环境 chatRpc 不可达时显式失败，避免穿透到 workspace RPC
    if (getPlatformElectron()) {
      return { ok: false, error: 'ide-chat-service-unreachable' };
    }
  }
  // info 平台环境：composer 附件落盘走 chatRpc（粘贴/选择上传与拖拽引用）
  if (
    getPlatformElectron() &&
    (channel === 'workspace:saveAttachment' ||
      channel === 'workspace:resolveDroppedFile' ||
      channel === 'workspace:resolveDroppedFilePath')
  ) {
    const attachAction =
      channel === 'workspace:saveAttachment'
        ? 'workspace:saveAttachment'
        : 'workspace:resolveDroppedFile';
    const attachResult = await invokeIdeChatRpc(attachAction, [args[0] ?? {}]);
    if (attachResult) {
      return attachResult;
    }
    // info 服务不可达显式失败，渲染层附件流程会提示保存失败
    return { ok: false, error: 'ide-chat-service-unreachable' };
  }
  // info 平台环境：工作区/磁盘通道走真实 workspace RPC（plan 虚拟路径已在上方截获）
  if (IDE_WORKSPACE_RPC_CHANNELS.has(channel)) {
    if (getPlatformElectron()) {
      const wsResult = await invokeIdeWorkspaceRpc(channel, args);
      if (wsResult) {
        return wsResult;
      }
      // info 宽松兜底形状：各消费端均按字段读取并带缺省兜底
      return {
        ok: false,
        error: 'ide-workspace-service-unreachable',
        root: null,
        paths: [],
        items: [],
        entries: [],
        content: '',
        truncated: false,
      };
    }
  }
  // info 平台环境：Git 通道走真实 git RPC（无仓库时返回 ok:false，渲染层显示不可用）
  if (IDE_GIT_RPC_CHANNELS.has(channel)) {
    if (getPlatformElectron()) {
      const gitResult = await invokeIdeGitRpc(channel, args);
      if (gitResult) {
        return gitResult;
      }
      return { ok: false, error: 'ide-git-service-unreachable' };
    }
  }
  // info 平台环境：全文搜索/替换通道走真实 content-search RPC
  if (IDE_CONTENT_SEARCH_RPC_CHANNELS.has(channel)) {
    if (getPlatformElectron()) {
      const searchResult = await invokeIdeContentSearchRpc(channel, args);
      if (searchResult) {
        return searchResult;
      }
      return { ok: false, error: 'ide-content-search-service-unreachable' };
    }
  }
  // info 平台环境：MCP 管理通道映射转发宿主 /mcp/* 端点（共享宿主配置库与运行时）
  if (getPlatformElectron() && IDE_MCP_INVOKE_CHANNELS.has(channel)) {
    const mcpResult = await invokeIdeMcp(channel, args);
    if (mcpResult) {
      return mcpResult;
    }
    return { ok: false, error: 'ide-mcp-service-unreachable' };
  }
  // info 平台环境：IDE 专属 MCP 通道转发宿主 /ide/mcp/rpc（洋葱圈外圈，仅 ide. 前缀）
  if (getPlatformElectron() && IDE_MCP_IDE_RPC_CHANNELS.has(channel)) {
    const mcpResult = await invokeIdeMcpIdeRpc(channel, args);
    if (mcpResult) {
      return mcpResult;
    }
    return { ok: false, error: 'ide-mcp-service-unreachable' };
  }
  // info 平台环境：读取宿主平台全局启用的 Skills（洋葱圈内圈只读引用）
  if (getPlatformElectron() && channel === 'skills:getGlobal') {
    const skillsResult = await invokeIdeSkillsGlobal();
    if (skillsResult) {
      return skillsResult;
    }
    return { ok: false, error: 'skills-service-unreachable', skills: [] };
  }
  // info 平台环境：Skills 市场三源搜索 + 安装（复用宿主 skill-manager / clawhub 服务）
  if (getPlatformElectron() && channel === 'skills:marketSearch') {
    const searchResult = await invokeIdeSkillsMarketSearch(args);
    return searchResult ?? { ok: false, error: 'skills-service-unreachable', results: [] };
  }
  if (getPlatformElectron() && channel === 'skills:clawhubSearch') {
    const clawhubResult = await invokeIdeSkillsClawhubSearch(args);
    return clawhubResult ?? { ok: false, error: 'skills-service-unreachable', results: [] };
  }
  if (getPlatformElectron() && channel === 'skills:marketInstall') {
    const installResult = await invokeIdeSkillsMarketInstall(args);
    return installResult ?? { ok: false, error: 'skills-service-unreachable' };
  }
  if (getPlatformElectron() && channel === 'mcp:marketSearch') {
    const mcpSearchResult = await invokeIdeMcpNpmSearch(args);
    return mcpSearchResult ?? { ok: false, error: 'mcp-service-unreachable' };
  }
  if (getPlatformElectron() && channel === 'mcp:marketInstall') {
    const mcpInstallResult = await invokeIdeMcpMarketInstall(args);
    return mcpInstallResult ?? { ok: false, error: 'mcp-service-unreachable' };
  }
  switch (true) {
    // info 基础连通性
    case channel === 'yuna-shell:ping':
      return { ok: true, mock: true };

    // info 应用信息
    case channel === 'app:getPaths':
      return { userData: '/mock/user-data', temp: '/mock/temp' };
    case channel === 'app:getVersion':
      return { version: '0.0.0-mock' };

    // info 设置
    case channel === 'settings:get': {
      // info 平台环境：读主进程持久化设置（独立窗口语言/配色随用户真实设置）
      if (getPlatformElectron()) {
        const result = await postNodeServer('/ide/settings/rpc', {
          action: 'get',
          // info 窗口身份：主进程按调用窗口解析工作区设置覆盖层（窗口级工作区隔离）
          yunaWinId: readYunaWinId(),
        });
        // info 服务不可达时显式失败（假数据兜底会导致用户看到假模型并可能持久化假配置）
        if (!result) {
          return { ok: false, error: 'settings-service-unreachable' };
        }
        const saved = (result?.settings ?? null) as Record<
          string,
          unknown
        > | null;
        // info 仅返回真实持久化快照（未保存过时为空对象，各设置域由渲染层默认值兜底）；
        // info 禁止与 mockSettings 合并，避免示例模型/提供商泄漏进真实配置
        return saved ?? {};
      }
      return { ...mockSettings };
    }
    case channel === 'settings:set': {
      // info 平台环境：全量持久化设置快照（独立窗口与宿主共享）
      if (getPlatformElectron()) {
        // info args[1] 可选携带写入层级（scope:'workspace' → 当前工作区身份覆盖层，主进程按 identity 存补丁）
        const options = (args[1] ?? {}) as { scope?: 'global' | 'workspace' };
        const result = await postNodeServer('/ide/settings/rpc', {
          action: 'set',
          settings: (args[0] ?? {}) as Record<string, unknown>,
          ...(options?.scope ? { scope: options.scope } : {}),
          // info 窗口身份：workspace 层按调用窗口身份存补丁（窗口级工作区隔离）
          yunaWinId: readYunaWinId(),
        });
        return result ?? { ok: false };
      }
      return { ok: true };
    }
    case channel === 'workspaceAgent:get':
      return null;
    case channel === 'workspaceAgent:set':
      return { ok: true };
    // info 渠道桥接 mock：浏览器环境无真实运行时，sync 记账 ok、状态一律 stopped
    case channel === 'settings:syncBotChannels':
      return { ok: true, results: [], skipped: 0 };
    case channel === 'settings:botChannelStatus':
      return { ok: true, statuses: [] };

    // info 工作区
    case channel === 'workspace:get':
      return { root: mockWorkspace.currentRoot };
    case channel === 'workspace:listRecents':
      // info paths=目录条目；workspaceFiles=组合工作区文件条目；recents=统一 MRU 条目；refsByPath=主项目参考记忆
      return {
        paths: mockWorkspace.recents.map((r: { root: string }) => r.root),
        workspaceFiles: [],
        recents: mockWorkspace.recents.map((r: { root: string }) => ({
          path: r.root,
          kind: 'folder' as const,
        })),
        refsByPath: {},
      };
    case channel === 'workspace:clearRecents':
      return { ok: true };
    case channel === 'workspace:listFiles':
      return mockWorkspace.files;
    case channel === 'workspace:searchFiles': {
      // info 渲染层统一传对象 payload（query/limit）；历史字符串参数兼容
      const rawPayload = args[1] as { query?: unknown; limit?: unknown } | undefined;
      const payload = rawPayload && typeof rawPayload === 'object' ? rawPayload : {};
      const query = String(payload.query ?? '').toLowerCase();
      const limit = typeof payload.limit === 'number' ? payload.limit : 60;
      // info 与主进程 workspace:searchFiles 响应同形：条目不外露近似标记时按精确处理
      return {
        ok: true,
        approximate: false,
        items: mockWorkspace.files
          .filter((f: string) => String(f).toLowerCase().includes(query))
          .slice(0, limit)
          .map((p: string) => ({
            path: p,
            label: p.split('/').pop() ?? p,
            description: p,
            recent: false,
            gitChanged: false,
          })),
      };
    }
    case channel === 'workspace:pickFolder':
      return mockWorkspace.currentRoot;
    case channel === 'workspace:pickDirectory':
      return mockWorkspace.currentRoot;
    // info editor 窗口打开工作区目标决策（浏览器单窗降级：一律由当前窗口打开）
    case channel === 'workspace:openWorkspaceTarget':
      return { ok: true, action: 'open' };
    // info editor 窗口打开文件目标决策（浏览器单窗降级：跨项目无承载窗口，显式失败由渲染层回退）
    case channel === 'workspace:openFileTarget':
      return { ok: false, error: 'multi-window-unsupported' };
    case channel === 'workspace:closeFolder':
      return { ok: true };
    case channel === 'workspace:listDiskSkills':
      return [];
    case channel === 'workspace:listPromptTemplates':
      return { ok: true, templates: [] };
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
      // info 形状与主进程 chatRpc 一致（agentSession/teamSession/codeCliAcpBinding 恢复钩子消费，无会话时显式 null）
      return {
        ...(hit ?? { ok: true, messages: [] }),
        agentSession: null,
        teamSession: null,
        codeCliAcpBinding: null,
      };
    }
    // info 分支图：mock 无条目树，返回空图由渲染层回落线性链
    case channel === 'threads:sessionGraph':
      return { ok: true, graph: { nodes: [], currentLeafId: null } };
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
    case channel === 'chat:continue': {
      // info 载荷为对象形状 { threadId, streamNonce }：mock 直接回一条继续结果并收尾
      const payload = (args[0] ?? {}) as { threadId?: string; streamNonce?: number };
      const reply = '[Mock] 继续执行';
      emitChatEvent({
        threadId: String(payload.threadId ?? ''),
        type: 'done',
        text: reply,
        streamNonce: payload.streamNonce,
      });
      return { ok: true, resumed: true };
    }
    case channel === 'chat:abort':
      return { ok: true };
    case channel === 'chat:steer': {
      // info steer：mock 线程无真实运行态，直接按入队成功返回（args=[threadId, text]）
      const threadId = String(args[0] ?? '');
      appendMockChatMessage(threadId, args[1]);
      return { ok: true, queued: true };
    }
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

    // info 全文搜索（浏览器 mock 环境）：无真实文件系统，返回空结果
    case channel === 'search:contentSearch':
      return { ok: true, groups: [], total: 0, truncated: false };
    case channel === 'search:contentReplace':
      return { ok: true, files: [], total: 0 };

    // info 文件
    case channel === 'fs:readFile': {
      const path = String(args[0] ?? '');
      return fileStore.get(path) ?? '';
    }
    case channel === 'fs:stat': {
      const path = String(args[0] ?? '');
      // info 无真实文件系统：仅对已登记文件返回元信息，缺省视为不存在交由调用方兜底
      if (!fileStore.has(path)) {
        return { ok: false, error: 'not-found' };
      }
      const bytes = new TextEncoder().encode(fileStore.get(path) ?? '');
      return { ok: true, isFile: true, size: bytes.byteLength, mtimeMs: 0 };
    }
    case channel === 'fs:readTextPreview': {
      const path = String(args[0] ?? '');
      const opts = (args[1] ?? {}) as { maxBytes?: number };
      const bytes = new TextEncoder().encode(fileStore.get(path) ?? '');
      const total = bytes.byteLength;
      const requested = Number(opts.maxBytes);
      const maxBytes = requested > 0 ? Math.min(Math.floor(requested), 1_500_000) : 1_500_000;
      const truncated = total > maxBytes;
      let endExclusive = Math.min(total, maxBytes);
      // info 按 UTF-8 字符边界回退，避免截断出半个多字节字符
      while (endExclusive > 0 && endExclusive < total && ((bytes[endExclusive] ?? 0) & 0xc0) === 0x80) {
        endExclusive -= 1;
      }
      // info 符合渲染端 SafeTextPreviewReadResult 契约（mock 数据恒为文本）
      return {
        ok: true,
        canReadText: true,
        content: new TextDecoder().decode(bytes.subarray(0, endExclusive)),
        fileSize: total,
        previewKind: truncated ? 'large' : 'text',
        encoding: 'utf8',
        truncated,
        totalBytes: total,
        bytesRead: endExclusive,
      };
    }
    case channel === 'fs:readFileRange': {
      const path = String(args[0] ?? '');
      const opts = (args[1] ?? {}) as {
        offset?: number;
        length?: number;
        maxBytes?: number;
        mode?: string;
      };
      const bytes = new TextEncoder().encode(fileStore.get(path) ?? '');
      const total = bytes.byteLength;
      const offset = Math.max(0, Math.min(total, Math.floor(opts.offset ?? 0)));
      const requested = Math.max(0, Math.floor(opts.length ?? opts.maxBytes ?? 256 * 1024));
      const mode = opts.mode === 'base64' ? 'base64' : 'text';
      /** 文本模式回退到完整 UTF-8 字符边界（避免解码出替换字符） */
      const alignUtf8End = (start: number, endExclusive: number): number => {
        let cursor = endExclusive;
        let back = 0;
        while (cursor > start && back < 4 && ((bytes[cursor - 1] ?? 0) & 0xc0) === 0x80) {
          cursor -= 1;
          back += 1;
        }
        if (cursor > start) {
          const lead = bytes[cursor - 1] ?? 0;
          const need = lead >= 0xf0 ? 4 : lead >= 0xe0 ? 3 : lead >= 0xc0 ? 2 : 1;
          if (cursor - 1 + need > endExclusive) {
            return cursor - 1;
          }
        }
        return endExclusive;
      };
      const endExclusive =
        mode === 'base64' ? Math.min(total, offset + requested) : alignUtf8End(offset, Math.min(total, offset + requested));
      const binary = bytes.subarray(offset, endExclusive).includes(0);
      const meta = {
        ok: true,
        mode,
        offset,
        bytesRead: endExclusive - offset,
        totalBytes: total,
        size: total,
        mtimeMs: 0,
        truncated: endExclusive < total,
        capped: false,
        binary,
        canReadText: !binary,
      };
      if (mode === 'base64') {
        let binaryText = '';
        const slice = bytes.subarray(offset, endExclusive);
        for (let i = 0; i < slice.length; i += 1) {
          binaryText += String.fromCharCode(slice[i] ?? 0);
        }
        return { ...meta, content: btoa(binaryText), encoding: 'base64', nextOffset: endExclusive };
      }
      if (binary) {
        return { ...meta, content: '', encoding: 'binary', nextOffset: offset };
      }
      return {
        ...meta,
        content: new TextDecoder().decode(bytes.subarray(offset, endExclusive)),
        encoding: 'utf8',
        nextOffset: endExclusive,
        truncated: endExclusive < total,
      };
    }
    case channel === 'fs:writeFile': {
      const [path, content] = args as [string, string];
      fileStore.set(path, content);
      return { ok: true };
    }
    case channel === 'fs:renameEntry': {
      // info 浏览器 mock：在内存 fileStore 内真实搬移（精确键 + 目录前缀子项）；缺失时显式失败
      const [oldPath, newPath] = args as [string, string];
      const oldPathNorm = String(oldPath ?? '').replace(/\\/g, '/');
      const newPathNorm = String(newPath ?? '').replace(/\\/g, '/');
      if (!oldPathNorm || !newPathNorm) {
        return { ok: false, error: 'invalid-path' };
      }
      const exact = fileStore.get(oldPathNorm);
      const isDir = exact === undefined;
      const hits = isDir
        ? [...fileStore.keys()].filter((key) => key === oldPathNorm || key.startsWith(`${oldPathNorm}/`))
        : [oldPathNorm];
      if (hits.length === 0) {
        return { ok: false, error: 'not-found' };
      }
      for (const key of hits) {
        fileStore.set(`${newPathNorm}${key.slice(oldPathNorm.length)}`, fileStore.get(key) ?? '');
        fileStore.delete(key);
      }
      return { ok: true };
    }
    case channel === 'fs:removeEntry': {
      // info 浏览器 mock：真实删除（精确键 + 目录前缀子项）；缺失时显式失败
      const targetPath = String(args[0] ?? '').replace(/\\/g, '/');
      if (!targetPath) {
        return { ok: false, error: 'invalid-path' };
      }
      const exact = fileStore.get(targetPath);
      const hits =
        exact === undefined
          ? [...fileStore.keys()].filter((key) => key === targetPath || key.startsWith(`${targetPath}/`))
          : [targetPath];
      if (hits.length === 0) {
        return { ok: false, error: 'not-found' };
      }
      for (const key of hits) {
        fileStore.delete(key);
      }
      return { ok: true };
    }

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
        caseConflicts: [],
      };
    case channel === 'plugins:getRuntimeState':
      return { plugins: [], skills: [], commands: [], mcpServers: [] };
    case channel === 'plugins:refresh':
      // info 浏览器演示态：重扫为空操作（无插件根），直接成功
      return { ok: true, installed: 0 };
    case channel === 'plugins:importCliMarketplaces':
      // info 非平台环境无 CLI 配置可导入，静默空结果
      return { ok: true, imported: [], failed: [], skipped: [] };
    case channel === 'plugins:getAutoUpdate':
      // info 浏览器演示态：默认 notify，无历史执行记录
      return { ok: true, mode: 'notify', status: null };
    case channel === 'plugins:setAutoUpdate':
      return { ok: true, mode: (args[0] as { mode?: string } | undefined)?.mode ?? 'notify' };
    case channel === 'plugins:checkUpdates':
      return { ok: true, rows: [] };
    case channel === 'plugins:upgradeAll':
      return { ok: true, mode: 'notify', updates: [], upgraded: [], failed: [] };
    case channel === 'plugins:startInstall': {
      // info 浏览器演示态：直接返回已完成任务，避免轮询悬挂
      const payload = (args[0] ?? {}) as { marketplaceName?: string; pluginName?: string; scope?: 'user' | 'project' };
      return {
        ok: true,
        job: {
          id: 'mock-install-job',
          marketplaceName: payload.marketplaceName ?? null,
          pluginName: payload.pluginName ?? 'mock-plugin',
          scope: payload.scope ?? 'user',
          status: 'succeeded',
          phase: 'done',
          cancelRequested: false,
          hadPreviousInstall: false,
          startedAt: Date.now(),
          finishedAt: Date.now(),
        },
      };
    }
    case channel === 'plugins:installJob':
      return {
        ok: true,
        job: {
          id: (args[0] as { jobId?: string } | undefined)?.jobId ?? 'mock-install-job',
          marketplaceName: null,
          pluginName: 'mock-plugin',
          scope: 'user',
          status: 'succeeded',
          phase: 'done',
          cancelRequested: false,
          hadPreviousInstall: false,
          startedAt: Date.now(),
          finishedAt: Date.now(),
        },
      };
    case channel === 'plugins:listInstallJobs':
      return { ok: true, jobs: [] };
    case channel === 'plugins:cancelInstall':
      return { ok: false, error: 'install-job-not-running' };
    case channel === 'plugins:answerBuildApproval':
      // info 浏览器演示态无挂起任务：返回未等待中
      return { ok: false, error: 'build-approval-not-pending' };
    case channel === 'plugins:getClientEntries':
      // info 浏览器演示态无真实插件：返回空清单
      return { ok: true, entries: [] };
    case channel === 'cordis:remoteCall':
      // info 浏览器演示态无主进程 cordis runtime：按官方远端错误形态返回不可用
      //      （主进程 nodeServer RPC 插件通道在平台环境直通真壳；本 case 仅供 mock 兜底）
      return {
        ok: false,
        error: { code: 'gateway/unavailable', message: 'cordis runtime not available in browser mock' },
      };
    case channel === 'cordis:connectionCall':
      // info 浏览器演示态无主进程 channel handler：按官方 envelope 形态返回不可用
      return {
        ok: false,
        error: { code: 'gateway/not-found', message: 'connection rpc channel is not available in browser mock' },
      };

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
      // info mock 单窗环境：整页导航模拟打开/聚焦布局 surface 窗口（不带 blank）
      const surface = args[0] === 'editor' ? 'editor' : 'agent';
      navigateToSurfaceUrl({ surface });
      return { ok: true };
    }
    case channel === 'app:newWindow':
      // info mock 单窗环境：整页导航模拟新窗口
      navigateToSurfaceUrl({ blank: '1', surface: 'agent' });
      return { ok: true };
    case channel === 'app:newEditorWindow': {
      // info mock 单窗环境：整页导航模拟新编辑器窗口；携带种子（projectPath/filePath）时透传，
      // info 渲染层首启按 projectPath 挂载项目（单窗降级为当前窗口切换项目）
      const seed = (args[0] ?? {}) as { projectPath?: string; filePath?: string };
      navigateToSurfaceUrl({
        blank: '1',
        surface: 'editor',
        ...(seed.projectPath ? { projectPath: seed.projectPath } : {}),
        ...(seed.filePath ? { filePath: seed.filePath } : {}),
      });
      return { ok: true };
    }
    case channel === 'term:listBuiltinProfiles': {
      // info 平台后端系统探测已装 shell；浏览器模式回落渲染层静态表
      const result = await invokeTerminalRpc('listBuiltinProfiles', []);
      if (result?.ok) {
        return { ok: true, profiles: result.profiles };
      }
      return { ok: true, profiles: getBuiltinTerminalProfiles() };
    }
    case channel === 'term:sessionList': {
      // info 平台后端会话注册表（跨窗口真实会话）；浏览器模式回落内存表
      const result = await invokeTerminalRpc('sessionList', []);
      if (result?.ok) {
        return { ok: true, sessions: result.sessions };
      }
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
      // info 载荷 { title?, cwd?, shell?, args?, env?, cols?, rows?, profileId?, sshAuthMode? }
      // info 平台环境：委托终端后端真实 PTY（含回放/订阅/密码自动填充）
      const rpc = await invokeTerminalRpc('sessionCreate', [args[0] ?? {}]);
      if (rpc) {
        if (rpc.ok) {
          const session = rpc.session as
            | { id: string; title?: string; cwd?: string; shell?: string }
            | undefined;
          if (session) {
            mockTermSessionSeq += 1;
            mockTermSessions.set(session.id, {
              id: session.id,
              pid: null,
              title: session.title ?? `终端 ${mockTermSessionSeq}`,
              shell: session.shell ?? 'local',
              cwd: session.cwd,
              cols: 80,
              rows: 24,
              alive: true,
              seq: 0,
            });
          }
        }
        return rpc;
      }
      // info 浏览器 mock 模式：空会话（无 PTY）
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
    case channel === 'term:sessionSubscribe': {
      // info 平台后端返回回放 slice（content+seq+authPrompt），渲染层 seenSeq 去重
      const rpc = await invokeTerminalRpc('sessionSubscribe', [args[0] ?? '']);
      if (rpc?.ok) {
        return { ok: true, slice: rpc.slice };
      }
      // info 服务端错误码必须透传（session-not-found/window-not-found/session-forbidden）：
      // info 吞掉后 UI 只能显示兜底文案，无法区分「会话已失效」与「窗口身份失效」等根因
      if (rpc) {
        return {
          ok: false,
          error:
            typeof rpc.error === 'string' && rpc.error ? rpc.error : 'session-subscribe-failed',
        };
      }
      // info 平台环境服务不可达时显式失败（假成功会让黑屏永远无解释）；浏览器模式订阅恒成功
      return getPlatformElectron()
        ? { ok: false, error: 'terminal-rpc-unreachable' }
        : { ok: true };
    }
    case channel === 'term:sessionWrite': {
      const rpc = await invokeTerminalRpc('sessionWrite', [
        args[0] ?? '',
        args[1] ?? '',
      ]);
      if (rpc) {
        return rpc;
      }
      // info 平台环境服务不可达时显式失败（假成功会让用户输入石沉大海）；浏览器模式空会话无 PTY 静默成功
      return getPlatformElectron()
        ? { ok: false, error: 'terminal-rpc-unreachable' }
        : { ok: true };
    }
    case channel === 'term:sessionResize': {
      const rpc = await invokeTerminalRpc('sessionResize', [
        args[0] ?? '',
        args[1] ?? 80,
        args[2] ?? 24,
      ]);
      if (rpc) {
        return rpc;
      }
      // info 平台环境不可达显式失败；浏览器模式无 PTY 尺寸同步无意义，静默成功
      return getPlatformElectron()
        ? { ok: false, error: 'terminal-rpc-unreachable' }
        : { ok: true };
    }
    case channel === 'term:sessionKill': {
      const rpc = await invokeTerminalRpc('sessionKill', [args[0] ?? '']);
      if (rpc) {
        mockTermSessions.delete(String(args[0] ?? ''));
        return rpc;
      }
      const id = String(args[0] ?? '');
      const session = mockTermSessions.get(id);
      if (session) {
        session.alive = false;
        session.disposeBinding?.();
        mockTermSessions.delete(id);
      }
      // info 平台环境不可达显式失败（假成功会让 PTY 存活却显示已关闭）；浏览器模式 mock 会话清理即成功
      return getPlatformElectron()
        ? { ok: false, error: 'terminal-rpc-unreachable' }
        : { ok: true };
    }
    case channel === 'term:sessionUnsubscribe': {
      await invokeTerminalRpc('sessionUnsubscribe', [args[0] ?? '']);
      return { ok: true };
    }
    case channel === 'clipboard:readText': {
      // info 平台桥接系统剪贴板；桥不可用时由辅助函数回退 navigator.clipboard
      return readClipboardText();
    }
    case channel === 'clipboard:writeText': {
      const text = typeof args[0] === 'string' ? args[0] : '';
      return writeClipboardText(text);
    }

    // info 浏览器窗口（独立浏览器 surface）
    case channel === 'browser:openWindow': {
      // info mock 单窗环境：整页导航模拟独立浏览器窗口，URL 透传供初始 tab 使用
      const url = typeof args[0] === 'string' && args[0].length > 0 ? args[0] : undefined;
      navigateToSurfaceUrl({
        blank: '1',
        surface: 'browser',
        browserWindow: '1',
        ...(url ? { browserUrl: url } : {}),
      });
      return { ok: true };
    }
    case channel === 'browser:getConfig': {
      // info 平台环境返回持久化配置与按宿主隔离的持久会话分区；浏览器模式维持 mock 形状。
      // info 分区经 nodeServer 解析宿主身份（browserRpc getPartition）；不可达时显式失败
      if (getPlatformElectron()) {
        const partitionRpc = await invokeBrowserRpc('getPartition', []).catch(() => null);
        const partition =
          typeof partitionRpc?.partition === 'string' ? partitionRpc.partition : '';
        if (!partition) {
          return { ok: false, error: 'browser-partition-unavailable' };
        }
        return {
          ok: true,
          partition,
          config: readBrowserConfig(),
          defaultUserAgent: window.navigator.userAgent,
        };
      }
      return {
        ok: true,
        partition: 'yuna-agent-browser-mock',
        config: {},
        defaultUserAgent: 'Mozilla/5.0 (MockBrowser) YunaAgentBrowser/0.1',
      };
    }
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
    case channel === 'app:requestOpenSettings': {
      // info 平台环境：跨窗口通知宿主打开设置页；服务不可达时显式失败（假成功会让点击无反应）
      // info 载荷兼容两种形态：字符串 nav 或 { nav } 对象（浏览器窗口联动入口传对象）
      const request = args[0];
      const navArg =
        typeof request === 'string' ? request : ((request as { nav?: string } | undefined)?.nav ?? 'general');
      const rpc = await invokeBrowserRpc('requestOpenSettings', [navArg]);
      return rpc ?? { ok: false, error: 'browser-rpc-unreachable' };
    }
    case channel === 'composer:appendDraft': {
      // info 平台环境：浏览器窗口草稿经主进程广播到 async 窗口（subscribeComposerAppendDraft 消费）
      const rpc = await invokeBrowserRpc('composerAppendDraft', [
        args[0] ?? {},
      ]);
      return rpc ?? { ok: false, error: 'browser-rpc-unreachable' };
    }
    case channel === 'browser:windowReady':
      return { ok: true };
    case channel === 'shell:openExternalUrl': {
      // info 平台桥接系统浏览器打开外链；空 URL 显式失败（假成功无意义）
      const url = typeof args[0] === 'string' ? args[0] : '';
      if (!url) {
        return { ok: false, error: 'invalid-url' };
      }
      const electron = getPlatformElectron();
      if (electron?.openExternal) {
        electron.openExternal(url);
      }
      return { ok: true };
    }
    case channel === 'browser:clearData': {
      // info 平台环境清理当前宿主的会话分区存储/缓存；浏览器模式显式失败
      if (getPlatformElectron()) {
        const result = await postNodeServer('/yuna/browser/clear', {
          yunaWinId: readYunaWinId(),
        });
        return result ?? { ok: false, error: 'clear-failed' };
      }
      return { ok: false, error: 'mock 环境不支持清理浏览器数据' };
    }

    // info 浏览器环境没有 DSH Host 与签发附件存储，保持与真实 RPC 相同的响应形状并诚实失败。
    case channel === 'dsh:uploadFile':
      return {
        ok: false,
        error: 'dsh-file-upload-unavailable',
        message: '浏览器模拟环境不提供 DSH 官方文件上传',
      };
    case channel === 'dsh:cancelUpload':
      return { ok: true, cancelled: false };
    case channel === 'dsh:asyncJobs':
      return { ok: true, jobs: [] };
    case channel === 'chat:dshActionCardAct':
      return { ok: true, status: 'settled', decision: { cardId: 'mock', action: 'mock', phase: 'dismissed' } };
    case channel === 'dsh:readAttachment':
      return { ok: false, error: 'attachment-not-found' };
    case channel === 'dsh:executeSessionCommand':
      return {
        ok: false,
        error: 'dsh-session-command-unavailable',
        message: '浏览器模拟环境不提供 DSH 会话命令执行',
      };

    // info 浏览器 mock 模式的 agent 会话/补丁/交互审批兜底形状（平台环境在上方 IDE_CHAT_RPC_CHANNELS
    // info 转发分支已走真实 /ide/chat/rpc，不会进入此处）；返回可安全消费的形状避免 null 解引用
    case channel === 'agent:hasSnapshots':
      return { ok: true, hasAny: false, paths: [] };
    case channel === 'agent:applyDiffChunk':
      return { applied: [], failed: [] };
    case channel === 'agent:applyDiffChunks':
      return { applied: [], failed: [], succeededIds: [] };
    case channel === 'agent:toolApprovalRespond':
    case channel === 'agent:cfgApprovalRespond':
    case channel === 'agent:mistakeLimitRespond':
    case channel === 'agent:userInputRespond':
    case channel === 'plan:toolQuestionRespond':
      // info 平台环境不会到达（转发集合优先）；浏览器 E2E 保持 mock 成功
      return { ok: true };
    case channel === 'chat:pendingInteractions':
      // info 浏览器 mock 模式无挂起交互门：返回空集（平台环境已走真实 RPC 不会到达此处）
      return { ok: true, items: [] };
    case channel === 'chat:liveTurn':
      // info 浏览器 mock 模式无主进程实时快照：返回空值（平台环境已走真实 RPC 不会到达此处）
      return { ok: true, liveTurn: null };
    case channel === 'agent:keepLastTurn':
    case channel === 'agent:keepFile':
    case channel === 'agent:sendInput':
    case channel === 'agent:resume':
    case channel === 'agent:close':
    case channel === 'agent:seedFileSnapshot':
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
    case channel === 'agent:wait': {
      // info 形状与主进程一致：全部 agent 已完成（timedOut=false + 各 id completed），避免 mock 下假性等待态
      const payload = (args[0] ?? {}) as { agentIds?: unknown[] };
      const ids = Array.isArray(payload.agentIds)
        ? payload.agentIds.map((id) => String(id))
        : [];
      const statuses: Record<string, { status: string }> = {};
      for (const id of ids) {
        statuses[id] = { status: 'completed' };
      }
      return { ok: true, timedOut: false, statuses };
    }

    // info 线程与 plan
    case channel === 'threads:delete':
    case channel === 'threads:rename':
    case channel === 'threads:setPinned':
    case channel === 'plan:saveStructured':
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
    case channel === 'term:pickPath': {
      // info 平台桥接原生对话框（文件/目录/多选）；浏览器模式保持取消
      const options = (args[0] ?? {}) as {
        kind?: string;
        multi?: boolean;
        title?: string;
      };
      if (getPlatformElectron()) {
        const result = await postNodeServer('/yuna/window/pick', {
          mode: 'open',
          kind: options.kind === 'directory' ? 'directory' : 'file',
          multi: options.multi === true,
          title: options.title,
        });
        if (result) {
          return result;
        }
      }
      return { ok: false, canceled: true };
    }
    case channel === 'term:pickSavePath': {
      const options = (args[0] ?? {}) as {
        title?: string;
        defaultPath?: string;
      };
      if (getPlatformElectron()) {
        const result = await postNodeServer('/yuna/window/pick', {
          mode: 'save',
          title: options.title,
          defaultPath: options.defaultPath,
        });
        if (result) {
          return result;
        }
      }
      return { ok: false, canceled: true };
    }
    case channel === 'plugins:pickUserDirectory':
    case channel === 'usageStats:pickDirectory':
    case channel === 'prefixDump:pickDirectory':
      return { ok: false, canceled: true };
    case channel === 'prefixDump:getStatus':
      return { ok: true, enabled: false, dir: '', files: 0, bytes: 0, threads: 0 };
    case channel === 'prefixDump:clear':
      return { ok: true, cleared: 0 };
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
    case channel === 'workspace:resolveDroppedFile':
    case channel === 'workspace:resolveDroppedFilePath':
      return { ok: false };
    case channel === 'workspace:saveAttachment':
      return { ok: false, error: 'mock 环境不支持保存附件' };

    // info 外部打开与系统集成
    case channel === 'shell:openDefault':
    case channel === 'shell:openInBrowser':
    case channel === 'shell:revealInFolder':
    case channel === 'shell:revealAbsolutePath':
      return { ok: false, error: 'mock 环境不支持系统调用' };
    case channel === 'app:quit': {
      // info 平台环境：经窗口管理路由关闭全部 IDE 窗口（不退出平台宿主）；浏览器模式假成功无害
      if (getPlatformElectron()) {
        const result = await postNodeServer('/yuna/window/manage', {
          action: 'quit',
          yunaWinId: readYunaWinId(),
        });
        return result ?? { ok: false, error: 'window-rpc-unreachable' };
      }
      return { ok: true };
    }
    case channel === 'app:setUnreadBadgeCount': {
      // info 平台环境走 manage RPC 设置系统徽标；浏览器模式 noop
      if (getPlatformElectron()) {
        const result = await postNodeServer('/yuna/window/manage', {
          action: 'setUnreadBadge',
          yunaWinId: readYunaWinId(),
          count: typeof args[0] === 'number' ? args[0] : 0,
        });
        return result ?? { ok: false, error: 'manage-service-unreachable' };
      }
      return { ok: true };
    }
    case channel === 'app:windowMinimize':
    case channel === 'app:windowToggleMaximize':
    case channel === 'app:windowToggleDevTools':
    case channel === 'auto-update:install':
    case channel === 'auto-update:open-folder':
      return { ok: true };
    case channel === 'term:sessionClearPrompt': {
      // info 平台环境：清理 PTY 挂起认证提示状态（认证弹窗取消时调用）
      const rpc = await invokeTerminalRpc('sessionClearPrompt', [
        args[0] ?? '',
      ]);
      return rpc ?? { ok: false, error: 'terminal-rpc-unreachable' };
    }
    case channel === 'terminal:execLine': {
      // info 平台环境：命令写入最近活跃终端会话执行（无会话时诚实失败）
      const rpc = await invokeTerminalRpc('sessionExecLine', [args[0] ?? '']);
      return rpc ?? { ok: false, error: 'terminal-rpc-unreachable' };
    }
    case channel === 'term:sessionRespondToPrompt': {
      // info 平台环境：认证密码写入走专用守卫 action（仅在会话挂起认证提示时写入）；浏览器模式诚实失败
      const rpc = await invokeTerminalRpc('sessionRespondToPrompt', [
        args[0] ?? '',
        args[1] ?? '',
      ]);
      return rpc ?? { ok: false, error: 'terminal-rpc-unreachable' };
    }
    case channel === 'term:sessionRename': {
      // info 平台环境：重命名终端会话标题（主进程注册表 + listChanged 广播）；浏览器模式诚实失败
      const rpc = await invokeTerminalRpc('sessionRename', [
        args[0] ?? '',
        args[1] ?? '',
      ]);
      return rpc ?? { ok: false, error: 'terminal-rpc-unreachable' };
    }
    case channel === 'term:sessionBuffer': {
      // info 平台环境：读取会话输出缓冲切片（默认末尾 16KB，args[1] 可传 maxBytes）
      const rpc = await invokeTerminalRpc('sessionBuffer', [
        args[0] ?? '',
        typeof args[1] === 'number' ? args[1] : undefined,
      ]);
      return rpc ?? { ok: false, error: 'terminal-rpc-unreachable' };
    }
    case channel === 'term:sessionInfo': {
      // info 平台环境：按 id 读取会话信息（无会话时 session 为 null）
      const rpc = await invokeTerminalRpc('sessionInfo', [args[0] ?? '']);
      return rpc ?? { ok: false, error: 'terminal-rpc-unreachable' };
    }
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
    case channel === 'git:addToGitignore': {
      // info 浏览器 mock：内存拼接演示写入语义（平台环境已在上方走真实 git RPC）
      const payload = (args[0] ?? {}) as { rels?: unknown };
      const rels = Array.isArray(payload.rels) ? payload.rels.map(String) : [];
      return { ok: true, appended: rels.length };
    }

    // info 终端扩展：平台后端真实实现，浏览器模式维持 mock 行为
    case channel === 'term:portCheck': {
      const rpc = await invokeTerminalRpc('portCheck', [args[0] ?? {}]);
      if (rpc) {
        return rpc;
      }
      return { ok: false };
    }
    case channel === 'term:profilePasswordState': {
      const rpc = await invokeTerminalRpc('profilePasswordState', [
        args[0] ?? '',
      ]);
      if (rpc) {
        return rpc;
      }
      // info 平台环境不可达显式失败（假报"无密码"会误导用户）；浏览器模式无密码存储回落
      return getPlatformElectron()
        ? { ok: false, error: 'terminal-rpc-unreachable' }
        : { ok: true, hasPassword: false };
    }
    case channel === 'term:profilePasswordSet': {
      const rpc = await invokeTerminalRpc('profilePasswordSet', [
        args[0] ?? '',
        args[1] ?? '',
      ]);
      // info 假成功会让密码"保存成功"实际未存，平台环境不可达必须显式失败
      return rpc ?? { ok: false, error: 'terminal-rpc-unreachable' };
    }
    case channel === 'term:profilePasswordClear': {
      const rpc = await invokeTerminalRpc('profilePasswordClear', [
        args[0] ?? '',
      ]);
      return rpc ?? { ok: false, error: 'terminal-rpc-unreachable' };
    }
    case channel === 'term:profilePasswordCacheSet': {
      const rpc = await invokeTerminalRpc('profilePasswordCacheSet', [
        args[0] ?? '',
        args[1] ?? '',
      ]);
      return rpc ?? { ok: false, error: 'terminal-rpc-unreachable' };
    }
    case channel === 'term:settingsSync': {
      const rpc = await invokeTerminalRpc('settingsSync', [args[0] ?? null]);
      // info 设置同步失败静默会导致配置漂移，平台环境显式失败；浏览器模式无同步目标
      return rpc ?? { ok: false, error: 'terminal-rpc-unreachable' };
    }
    case channel === 'term:sftpConnect': {
      const rpc = await invokeTerminalRpc('sftpConnect', [
        args[0] ?? null,
        args[1] ?? null,
      ]);
      return rpc ?? { ok: false, error: 'mock 环境不支持 SFTP 连接' };
    }
    case channel === 'term:sftpDisconnect': {
      const rpc = await invokeTerminalRpc('sftpDisconnect', [args[0] ?? '']);
      // info 断开失败静默会让会话显示已断开实际仍连接；浏览器模式无 SFTP 连接
      return rpc ?? { ok: false, error: 'terminal-rpc-unreachable' };
    }
    case channel === 'term:sftpList': {
      const rpc = await invokeTerminalRpc('sftpList', [
        args[0] ?? '',
        args[1] ?? '/',
      ]);
      return rpc ?? { ok: false, error: 'mock 环境不支持 SFTP' };
    }
    case channel === 'term:sftpRealPath': {
      const rpc = await invokeTerminalRpc('sftpRealPath', [
        args[0] ?? '',
        args[1] ?? '/',
      ]);
      return rpc ?? { ok: false, error: 'mock 环境不支持 SFTP' };
    }
    case channel === 'term:sftpStat': {
      const rpc = await invokeTerminalRpc('sftpStat', [
        args[0] ?? '',
        args[1] ?? '/',
      ]);
      return rpc ?? { ok: false, error: 'mock 环境不支持 SFTP' };
    }
    case channel === 'term:sftpMkdir': {
      const rpc = await invokeTerminalRpc('sftpMkdir', [
        args[0] ?? '',
        args[1] ?? '',
      ]);
      return rpc ?? { ok: false, error: 'mock 环境不支持 SFTP' };
    }
    case channel === 'term:sftpDelete': {
      const rpc = await invokeTerminalRpc('sftpDelete', [
        args[0] ?? '',
        args[1] ?? '',
        args[2] === true,
      ]);
      return rpc ?? { ok: false, error: 'mock 环境不支持 SFTP' };
    }
    case channel === 'term:sftpRename': {
      const rpc = await invokeTerminalRpc('sftpRename', [
        args[0] ?? '',
        args[1] ?? '',
        args[2] ?? '',
      ]);
      return rpc ?? { ok: false, error: 'mock 环境不支持 SFTP' };
    }
    case channel === 'term:sftpDownloadFile': {
      const rpc = await invokeTerminalRpc('sftpDownloadFile', [
        args[0] ?? '',
        args[1] ?? '',
        args[2] ?? '',
      ]);
      return rpc ?? { ok: false, error: 'mock 环境不支持 SFTP' };
    }
    case channel === 'term:sftpDownloadDirectory': {
      const rpc = await invokeTerminalRpc('sftpDownloadDirectory', [
        args[0] ?? '',
        args[1] ?? '',
        args[2] ?? '',
      ]);
      return rpc ?? { ok: false, error: 'mock 环境不支持 SFTP' };
    }
    case channel === 'term:sftpUploadFile': {
      const rpc = await invokeTerminalRpc('sftpUploadFile', [
        args[0] ?? '',
        args[1] ?? '',
        args[2] ?? '',
      ]);
      return rpc ?? { ok: false, error: 'mock 环境不支持 SFTP' };
    }
    case channel === 'term:sftpUploadDirectory': {
      const rpc = await invokeTerminalRpc('sftpUploadDirectory', [
        args[0] ?? '',
        args[1] ?? '',
        args[2] ?? '',
      ]);
      return rpc ?? { ok: false, error: 'mock 环境不支持 SFTP' };
    }
    case channel === 'term:sftpEditLocal': {
      const rpc = await invokeTerminalRpc('sftpEditLocal', [
        args[0] ?? '',
        args[1] ?? '',
        args[2] ?? {},
      ]);
      return rpc ?? { ok: false, error: 'mock 环境不支持 SFTP' };
    }

    // info 自动更新与模型发现
    case channel === 'auto-update:check':
      return { state: 'not-available' };
    case channel === 'auto-update:download':
      return { ok: false, error: 'mock 环境不支持下载更新' };
    case channel === 'browser:setConfig': {
      // info 平台环境：持久化 + 会话级应用（UA/代理/请求头/追踪拦截）；同窗事件同步保持不变。
      // info 等待 nodeServer 应用结果再返回：apply 失败（如代理规则非法）时 UI 不再假成功
      const config = (args[0] ?? {}) as Partial<BrowserSidebarSettingsConfig>;
      if (getPlatformElectron()) {
        writeBrowserConfig(config);
        const applied = await postNodeServer('/yuna/browser/session', {
          action: 'apply',
          config,
          yunaWinId: readYunaWinId(),
        }).catch(() => null);
        if (!applied?.ok) {
          return {
            ok: false,
            error: (applied?.error as string | undefined) ?? 'browser-apply-failed',
          };
        }
      }
      try {
        window.dispatchEvent(
          new CustomEvent(BROWSER_SIDEBAR_CONFIG_SYNC_EVENT, {
            detail: { config },
          }),
        );
      } catch {
        /* ignore */
      }
      return { ok: true };
    }
    case channel === 'mcp:getServers':
      return { servers: [] };
    case channel === 'mcp:listPrompts':
    case channel === 'mcp:listResources':
    case channel === 'mcp:getPrompt':
    case channel === 'mcp:readResource':
      // info 浏览器 mock：无宿主 MCP 运行时，取回入口诚实失败
      return { ok: false, error: 'mock 环境不支持 MCP 内容读取' };
    case channel === 'mcp:reauthServer':
    case channel === 'mcp:unauthorizeServer':
      // info 浏览器 mock：无 OAuth 凭据存储，授权治理诚实失败
      return { ok: false, status: 'error', error: 'mock 环境不支持 MCP 授权治理' };
    case channel === 'mcp:startServer':
    case channel === 'mcp:stopServer':
    case channel === 'mcp:restartServer':
    case channel === 'mcp:retryServer':
    case channel === 'mcp:setBuiltinEnabled':
    case channel === 'mcp:trustServer':
    case channel === 'mcp:deleteServer':
      // info 浏览器 mock：无宿主 MCP 运行时，操作显式失败（假成功会掩盖功能不可用）
      return { ok: false, error: 'mock 环境不支持 MCP 运行时操作' };
    case channel === 'mcp:ghAuthStart':
    case channel === 'mcp:ghAuthStatus':
      // info 浏览器 mock：无宿主 gh CLI 运行时，登录能力显式失败
      return { ok: false, error: 'mock 环境不支持 gh CLI 登录' };
    case channel === 'mcp:saveServer':
      // info 浏览器 mock：保存仅更新本地状态（getServers 恒空，保存无宿主真源），诚实失败
      return { ok: false, error: 'mock 环境不支持保存 MCP 配置' };
    case channel === 'mcp:getBuiltinSettings':
    case channel === 'mcp:setBuiltinSettings':
      // info 浏览器 mock：无宿主设置存储，自主安装设置读写诚实失败
      return { ok: false, error: 'mock 环境不支持 MCP 自主安装设置' };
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
    case channel === 'usageStats:rangeStop':
      return { ok: true };
    case channel === 'usageStats:get':
    case channel === 'usageStats:range':
      return { ok: false, reason: 'no-directory' };
    case channel === 'team:getBuiltinCatalog':
      return { ok: false, error: 'mock 环境无内置团队目录' };
    case channel === 'workspaceAgent:resetYunaDir':
      return { ok: false, error: 'mock 环境不支持重置数据目录' };

    // info 抓包核心/窗口状态上报：平台环境转发 nodeServer 抓包服务；浏览器模式兜底
    case channel.startsWith('browserCapture:'):
    case channel === 'browser:syncState':
    case channel === 'browser:commandResult':
      if (getPlatformElectron()) {
        return invokeBrowserCapture(channel, args);
      }
      if (channel === 'browserCapture:getState') {
        return { ok: true, state: null };
      }
      return { ok: true };
    case channel === 'browser:getActiveTabInfo': {
      // info @Browser 引用：平台环境查询独立浏览器窗活动标签页；浏览器模式诚实失败
      const rpc = await invokeBrowserRpc('getActiveTabInfo', []);
      if (rpc) {
        return rpc;
      }
      return { ok: false, error: 'browser-unavailable' };
    }

    // info 线程覆盖清理：浏览器 mock 无线程持久化，幂等无操作（避免每次落库同步产生告警噪音）
    case channel === 'threads:clearStaleModelOverrides': {
      return { ok: true, cleared: false };
    }
    // info 语音讨论 Brief 卡片：浏览器 mock 无宿主线程存储，幂等成功
    case channel === 'thread:appendVoiceBrief':
    case channel === 'thread:removeVoiceBrief': {
      return { ok: true };
    }

    default:
      // info browserCapture:* 与其余 browser:* channel 统一兜底：显式失败（假成功会掩盖
      // info 通道未接线的真实状态），调用方均按 result.ok 安全分支处理，不会崩溃
      if (
        channel.startsWith('browserCapture:') ||
        channel.startsWith('browser:')
      ) {
        return { ok: false, error: 'channel-not-implemented' };
      }
      // eslint-disable-next-line no-console
      console.warn(`[yunaShellMock] 未实现的 channel: ${channel}`);
      return null;
  }
};

/** 创建 yunaShell mock 实例 */
export const createYunaShellMock = () => ({
  invoke: invokeHandler,
  // info 未读徽标：不定义直接方法，强制调用方走 invoke('app:setUnreadBadgeCount') 真实通道
  // info（直接方法存在会遮蔽已接通 /yuna/window/manage 的 invoke 分支，导致徽标永久失效）
  getPathForFile: (file: File) => file.name,
  subscribeChat: (callback: (payload: unknown) => void) => {
    chatListeners.add(callback);
    // info 多订阅者共享单一平台 IPC 监听，避免每个订阅各注册一份 ide-chat:event 监听
    ensurePlatformChatBridge();
    return () => {
      chatListeners.delete(callback);
    };
  },
  // info 主进程窗口 resize/move 广播（浮层重定位消费方）
  subscribeLayout: (callback: () => void) =>
    subscribePlatformChannel('yuna-shell:layout', () => callback()),
  // info 主进程主题切换广播（多窗口主题跟随消费方）
  subscribeThemeMode: (callback: (payload: unknown) => void) =>
    subscribePlatformChannel('yuna-shell:themeMode', (payload) =>
      callback(payload),
    ),
  // info 主进程设置变更广播（cfg:// 写后设置面板重取回显）
  subscribeSettingsChanged: (callback: (payload: SettingsChangePayload) => void) =>
    subscribePlatformChannel('yuna-shell:settingsChanged', (payload) =>
      callback((payload ?? {}) as SettingsChangePayload),
    ),
  // info 主进程 IDE 打开参数推送（Dock 拖放项目路径，单例复用窗口时切换工作区）
  subscribeIdeOpenParams: (
    callback: (payload: { projectPath?: string; filePath?: string }) => void,
  ) =>
    subscribePlatformChannel('ide-window-open-params', (payload) =>
      callback(
        (payload ?? {}) as { projectPath?: string; filePath?: string },
      ),
    ),
  subscribeWorkspaceFileIndexReady: noopUnsubscribe,
  // info 主进程 workspaceFsWatcher 变更广播（资源管理器自动刷新；payload 带 rootKey 与相对变更路径）
  subscribeWorkspaceFsChanged: (
    callback: (payload: { rootKey?: string; paths?: string[] }) => void,
  ) =>
    subscribePlatformChannel('yuna-shell:workspaceFsChanged', (payload) =>
      callback((payload ?? {}) as { rootKey?: string; paths?: string[] }),
    ),
  // info 主进程参考项目增删广播（跨窗口同步资源管理器根清单）
  subscribeWorkspaceRefsChanged: (callback: () => void) =>
    subscribePlatformChannel('yuna-shell:workspaceRefsChanged', () => callback()),
  // info 主进程大文件导入进度广播（分片复制/校验阶段）
  subscribeWorkspaceTransferProgress: (callback: (payload: unknown) => void) =>
    subscribePlatformChannel('yuna-shell:workspaceTransferProgress', (payload) =>
      callback(payload ?? {}),
    ),
  // info 主进程用量统计版本变更广播（用量数据写入后版本递增；用量面板据此重取）
  subscribeUsageStatsChanged: (callback: (payload: { version?: number }) => void) =>
    subscribePlatformChannel('yuna-shell:usageStatsChanged', (payload) =>
      callback((payload ?? {}) as { version?: number }),
    ),
  // info 主进程会话变更广播（删除/新建/重命名/置顶写后通知；侧栏分组与其它窗口据此刷新）
  subscribeThreadsChanged: (
    callback: (payload: {
      reason?: 'created' | 'renamed' | 'deleted' | 'pinned' | 'model';
      threadId?: string;
      workspaceRoot?: string | null;
      sourceWinId?: string;
    }) => void,
  ) =>
    subscribePlatformChannel('yuna-shell:threadsChanged', (payload) =>
      callback(
        (payload ?? {}) as {
          reason?: 'created' | 'renamed' | 'deleted' | 'pinned' | 'model';
          threadId?: string;
          workspaceRoot?: string | null;
          sourceWinId?: string;
        },
      ),
    ),
  // info 主进程 LSP 诊断推送（语言服务器 publishDiagnostics 实时落 markers 消费方）
  subscribeLspDiagnostics: (
    callback: (payload: {
      uri?: string;
      diagnostics?: Array<{
        line?: number;
        character?: number;
        endLine?: number;
        endCharacter?: number;
        message?: string;
        severity?: string;
      }>;
    }) => void,
  ) =>
    // info 通道名与主进程 lspDiagnosticsPush.ts 的 LSP_DIAGNOSTICS_CHANNEL 一致，两处改动必须同步
    subscribePlatformChannel('yuna-shell:lspDiagnostics', (payload) =>
      callback(
        (payload ?? {}) as {
          uri?: string;
          diagnostics?: Array<{
            line?: number;
            character?: number;
            endLine?: number;
            endCharacter?: number;
            message?: string;
            severity?: string;
          }>;
        },
      ),
    ),
  // info 主进程 Git 命令开始/结束广播（SCM 进度条 + Git 日志实时流）
  subscribeGitCommand: (
    callback: (payload: {
      rootKey?: string;
      phase?: 'start' | 'end';
      command?: string;
      args?: string[];
      durationMs?: number;
      exitCode?: number | null;
      stdout?: string;
      stderr?: string;
      errorCode?: string;
      ok?: boolean;
      timestamp?: number;
    }) => void,
  ) =>
    subscribePlatformChannel('yuna-shell:gitCommand', (payload) =>
      callback(
        (payload ?? {}) as {
          rootKey?: string;
          phase?: 'start' | 'end';
          command?: string;
          args?: string[];
          durationMs?: number;
          exitCode?: number | null;
          stdout?: string;
          stderr?: string;
          errorCode?: string;
          ok?: boolean;
          timestamp?: number;
        },
      ),
    ),
  // info 主进程 pluginRpc 变更广播（跨窗口插件/技能刷新）
  subscribePluginsChanged: (callback: () => void) =>
    subscribePlatformChannel('yuna-shell:pluginsChanged', () => callback()),
  // info 主进程插件运行态失效广播（LLM 模型目录变化；通道名与主进程 pluginRuntimeService 的常量一致）
  subscribePluginRuntimeChanged: (callback: () => void) =>
    subscribePlatformChannel('yuna-shell:pluginRuntimeChanged', () => callback()),
  // info 扩展列表/状态变更广播（通道名与主进程 extensionsRpc.ts 的 EXTENSIONS_CHANGED_CHANNEL 一致，改动须同步）
  subscribeExtensionsChanged: (callback: (payload: unknown) => void) =>
    subscribePlatformChannel('yuna-shell:extensions:changed', (payload) => callback(payload)),
  // info 扩展安装进度广播（通道名与主进程 extensionsRpc.ts 的 EXTENSIONS_INSTALL_PROGRESS_CHANNEL 一致，改动须同步）
  subscribeExtensionsInstallProgress: (callback: (payload: unknown) => void) =>
    subscribePlatformChannel('yuna-shell:extensions:installProgress', (payload) => callback(payload)),
  // info 扩展设置变更广播（通道名与主进程 extensionsRpc.ts 的 EXTENSIONS_SETTINGS_CHANGED_CHANNEL 一致）
  subscribeExtensionsSettingsChanged: (callback: (payload: unknown) => void) =>
    subscribePlatformChannel('yuna-shell:extensions:settingsChanged', (payload) => callback(payload)),
  subscribeBrowserNewWindow: (
    callback: (payload: { url: string; disposition?: string }) => void,
  ) =>
    subscribePlatformChannel('yuna-shell:browserNewWindow', (payload) =>
      callback((payload ?? {}) as { url: string; disposition?: string }),
    ),
  // info 主进程 Google 登录强拦截通知（外开成功/失败，渲染层展示 notice）
  subscribeGoogleLoginExternal: (
    callback: (payload: { url?: string; error?: string | null }) => void,
  ) =>
    subscribePlatformChannel('yuna-shell:googleLoginExternal', (payload) =>
      callback((payload ?? {}) as { url?: string; error?: string | null }),
    ),
  subscribeBrowserControl: (callback: (payload: unknown) => void) =>
    subscribePlatformChannel('yuna-shell:browserControl', (payload) =>
      callback(payload),
    ),
  subscribeTerminalSessionData: (
    callback: (id: string, data: string, seq: number) => void,
  ) =>
    subscribePlatformChannel('term:data', (id, data, seq) =>
      callback(String(id), String(data), Number(seq) || 0),
    ),
  subscribeTerminalSessionAuthPrompt: (
    callback: (
      id: string,
      prompt: {
        prompt: string;
        kind: 'password' | 'passphrase';
        seq: number;
      } | null,
    ) => void,
  ) =>
    subscribePlatformChannel('term:authPrompt', (id, prompt) =>
      callback(
        String(id),
        (prompt ?? null) as {
          prompt: string;
          kind: 'password' | 'passphrase';
          seq: number;
        } | null,
      ),
    ),
  subscribeTerminalSessionExit: (
    callback: (id: string, code: unknown) => void,
  ) =>
    subscribePlatformChannel('term:exit', (id, code) =>
      callback(String(id), code),
    ),
  subscribeTerminalSessionListChanged: (callback: () => void) =>
    subscribePlatformChannel('term:listChanged', () => callback()),
  subscribeOpenSettingsNav: (callback: (nav: string) => void) =>
    subscribePlatformChannel('yuna-shell:openSettingsNav', (nav) =>
      callback(String(nav)),
    ),
  // info 主进程 browserRpc 草稿注入广播（浏览器窗口「发送到 Agent」）
  subscribeComposerAppendDraft: (
    callback: (payload: { text?: string } | string) => void,
  ) =>
    subscribePlatformChannel('yuna-shell:composerAppendDraft', (payload) =>
      callback((payload ?? {}) as { text?: string }),
    ),
  subscribeCaptureAnalysisDispatch: (
    callback: (payload: {
      prompt?: string;
      mode?: string;
      sourceUrl?: string;
      scope?: string;
    }) => void,
  ) =>
    subscribePlatformChannel('yuna-shell:captureAnalysisDispatch', (payload) =>
      callback(
        (payload ?? {}) as {
          prompt?: string;
          mode?: string;
          sourceUrl?: string;
          scope?: string;
        },
      ),
    ),
  // info 主进程托盘命令广播（新建对话/打开设置；主进程 yunaAppTray 发送）
  subscribeTrayCommand: (callback: (payload: { command?: string }) => void) =>
    subscribePlatformChannel('yuna-shell:trayCommand', (payload) =>
      callback((payload ?? {}) as { command?: string }),
    ),
  subscribeAutoUpdateStatus: (callback: (status: unknown) => void) =>
    subscribePlatformChannel('yuna-shell:autoUpdateStatusChanged', (status) =>
      callback(status),
    ),
});

/** 安装 mock：仅当 window.yunaShell 不存在时注入（Electron preload 优先） */
export const installYunaShellMock = (): void => {
  if (typeof window === 'undefined') return;
  if (window.yunaShell) return;
  window.yunaShell = createYunaShellMock() as unknown as Window['yunaShell'];
};

/**
 * 判定当前是否平台 Electron 环境（存在 window.electron 注入）
 * 供组件层区分真实数据源与浏览器 mock 行为
 */
export const hasPlatformElectron = (): boolean => getPlatformElectron() !== null;
