// info 工具引擎包 pi-coding-agent 最小运行时契约声明（仅供 IDE 工具 worker 使用）
// info 完整类型以该引擎包为准（npm 发布 TS 源码）；此处仅覆盖 worker 实际调用面，
// info 避免主 package.json 引入该引擎依赖树（worker 依赖由 bundle 脚本独立安装）

declare module '@oh-my-pi/pi-coding-agent' {
  /** IDE 工具执行结果（POC 实测统一形态） */
  export interface IdeToolVendorToolResult {
    content: { type: string; text?: string }[];
    details?: unknown;
    isError?: boolean;
  }

  /** IDE 工具实例（description/parameters 为函数 getter，非 enumerable） */
  export interface IdeToolVendorTool {
    readonly name: string;
    readonly description: string;
    readonly parameters: unknown;
    execute(
      toolCallId: string,
      params: unknown,
      signal?: AbortSignal,
      onUpdate?: (partial: unknown) => void,
      context?: unknown,
    ): Promise<IdeToolVendorToolResult>;
  }

  /** IDE ToolSession 最小构造面（照官方 legacy-pi-coding-agent-shim 形态 + 模型分档挂点） */
  export interface IdeToolVendorToolSession {
    cwd: string;
    hasUI: boolean;
    getSessionFile(): null;
    getSessionSpawns(): null;
    settings: unknown;
    /** 内核 LSP 总开关（undefined 视为上游默认 true；lsp 工厂与 edit/write writethrough 共同读取） */
    enableLsp?: boolean;
    /** 延迟诊断入队（omp edit/write writethrough 延迟通道回推点；缺省时上游跳过延迟注入） */
    queueDeferredDiagnostics?(entry: unknown): void;
    /** 活跃模型名（IDE resolveEditMode/classifyModel 按此自动分档，如 deepseek→replace 回落） */
    getActiveModelString?(): string | undefined;
    /** 活跃模型提示（描述密度 editPromptVariant；未提供时 IDE 回退 full 描述） */
    getActiveModel?(): { editPromptVariant?: 'full' | 'compact' } | undefined;
    /** 后台作业管理器（eval 自动转后台与结果回推依赖；缺省时 eval 仅前台执行） */
    asyncJobManager?: import('@oh-my-pi/pi-coding-agent/async').AsyncJobManager;
    /** 代理标识（后台作业归属键） */
    getAgentId?(): string | undefined;
    /** eval 执行会话标识（跨调用保留内核状态） */
    getEvalSessionId?(): string | null;
    /** eval 内核归属标识（会话级内核清理） */
    getEvalKernelOwnerId?(): string | null;
  }

  /** 内置工具工厂表（官方注释明确支持外部直调 BUILTIN_TOOLS.read(session)） */
  export const BUILTIN_TOOLS: Record<string, (session: IdeToolVendorToolSession) => IdeToolVendorTool | null | Promise<IdeToolVendorTool | null>>;

  /** 隐藏工具工厂表（think 等不在 BUILTIN_TOOLS 中，worker 回退取用） */
  export const HIDDEN_TOOLS: Record<string, (session: IdeToolVendorToolSession) => IdeToolVendorTool | null | Promise<IdeToolVendorTool | null>>;

  /** IDE Settings；isolated() 返回与宿主配置隔离的设置实例（overrides 以点分键覆盖，如 'lsp.enabled'） */
  export const Settings: { isolated(overrides?: Readonly<Record<string, unknown>>): unknown };

  /** 确保 omp theme 全局就绪（未初始化时同步初始化；LspTool 等工具渲染面依赖，无头宿主须显式调用） */
  export function ensureTheme(): void;

  /** IDE 版本号（pi-utils re-export） */
  export const VERSION: string;
}

// info 后台作业管理器声明（worker 侧经 '@oh-my-pi/pi-coding-agent/async' 使用）
declare module '@oh-my-pi/pi-coding-agent/async' {
  /** 后台作业状态 */
  export type AsyncJobStatus = 'running' | 'completed' | 'failed' | 'cancelled';

  /** 后台作业快照（worker 结果回推所需最小面） */
  export interface AsyncJob {
    /** 作业 id */
    id: string;
    /** 作业类型 */
    type: string;
    /** 结算状态 */
    status: AsyncJobStatus;
    /** 开始时间 */
    startTime: number;
    /** 作业标签 */
    label: string;
  }

  /** 作业结算投递回调 */
  export type AsyncJobDeliverySink = (
    jobId: string,
    text: string,
    job?: AsyncJob,
  ) => void | Promise<void>;

  /** 管理器构造选项（worker 仅使用默认保留与并发策略） */
  export interface AsyncJobManagerOptions {
    /** 无归属作业的结算投递回调 */
    onJobComplete?: AsyncJobDeliverySink;
    /** 运行中作业上限 */
    maxRunningJobs?: number | (() => number);
    /** 结算后作业行保留时长 */
    retentionMs?: number;
  }

  /** 后台作业管理器（注册/结算/投递/释放） */
  export class AsyncJobManager {
    constructor(options?: AsyncJobManagerOptions);
    /** 按归属注册结算投递 sink；返回注销函数 */
    registerDeliverySink(ownerId: string, sink: AsyncJobDeliverySink): () => void;
    /** 关停并清理全部作业 */
    dispose(options?: { timeoutMs?: number }): Promise<boolean>;
  }
}

// info LSP 内核声明（omp lsp 子系统依赖集成；worker 侧经 '@oh-my-pi/pi-coding-agent/lsp' 使用）
declare module '@oh-my-pi/pi-coding-agent/lsp' {
  /** LSP 服务器状态（发现/预热/存活查询统一形状） */
  export interface IdeLspServerStatusLite {
    /** 服务器名称 */
    name: string;
    /** 生命周期状态（available/connecting/ready/error 等） */
    status: string;
    /** 服务文件类型 */
    fileTypes: readonly string[];
    /** 错误信息（status=error 时存在） */
    error?: string;
  }

  /** 文件诊断结果（writethrough/lsp 工具统一输出形状） */
  export interface IdeLspFileDiagnosticsLite {
    /** 服务器名称（存在时） */
    server?: string;
    /** 格式化诊断消息列表（file:line:col [severity] msg） */
    messages: string[];
    /** 汇总行（N error(s), M warning(s) / OK） */
    summary: string;
    /** 采集过程是否出错（出错时 messages 不可信） */
    errored: boolean;
    /** 格式化器名（formatOnWrite 生效时存在） */
    formatter?: string;
  }

  /** LSP 工具实例（omp LspTool 实现 IdeToolVendorTool 形状，BUILTIN_TOOLS.lsp 工厂产物） */
  export interface IdeLspTool {
    readonly name: string;
    readonly description: string;
    readonly parameters: unknown;
    execute(
      toolCallId: string,
      params: unknown,
      signal?: AbortSignal,
      onUpdate?: (partial: unknown) => void,
      context?: unknown,
    ): Promise<import('@oh-my-pi/pi-coding-agent').IdeToolVendorToolResult>;
  }

  /** 只读 action 集合（审批分级 read；其余 action 为 write） */
  export const LSP_READONLY_ACTIONS: ReadonlySet<string>;

  /** 发现当前工作区可用的 LSP 服务器（不启动进程，仅配置与命令解析） */
  export function discoverStartupLspServers(
    cwd: string,
    status?: Map<string, IdeLspServerStatusLite>,
  ): Promise<IdeLspServerStatusLite[]>;

  /** 并行预热 LSP 服务器（lazy=false 或显式预热时调用） */
  export function warmupLspServers(
    cwd: string,
    options?: { onConnecting?: (name: string) => void },
  ): Promise<{ servers: IdeLspServerStatusLite[] }>;

  /** 查询当前存活 LSP 客户端状态 */
  export function getLspStatus(): IdeLspServerStatusLite[];
}

// info 内核 LSP 客户端生命周期声明（关停/替换/失败负缓存与共享 mux 持有语义）
declare module '@oh-my-pi/pi-coding-agent/lsp/client' {
  /** 共享 mux 持有句柄（持有栈语义：后持有者生效，释放后回退上一持有者） */
  export interface IdeSharedLspHold {
    /** 跟随设置变化调整共享开关 */
    set(enabled: boolean): void;
    /** 释放持有（回退上一持有者；无持有者时关闭共享） */
    release(): void;
  }

  /** 是否启用共享 LSP（取持有栈顶；空栈为关闭） */
  export function isSharedLspEnabled(): boolean;

  /** 持有共享 LSP 模式（冷启动时生效；句柄需在会话结束时释放） */
  export function holdSharedLsp(enabled: boolean): IdeSharedLspHold;

  /** 订阅共享 LSP 模式变化（返回取消订阅） */
  export function onSharedLspChange(listener: (enabled: boolean) => void): () => void;

  /** 关停全部 LSP 客户端（worker 退出清理） */
  export function shutdownAll(): Promise<void>;

  /** 关停配置已被替换的旧客户端（identity-aware key 失配实例；返回被关停名称） */
  export function shutdownStaleClients(
    cwd: string,
    activeServers: Array<[string, unknown]>,
    signal?: AbortSignal,
  ): Promise<string[]>;

  /** 清理指定服务器的初始化失败负缓存（reload 后允许重试） */
  export function clearInitializationFailure(config: unknown, cwd: string): void;

  /** 同步当前存活客户端与空闲回收器状态 */
  export function reconcileIdleChecker(): void;
}

// info 内核 LSP 子路径声明（server/config/diagnostics 细分模块；能力域 sync/save 链使用）
declare module '@oh-my-pi/pi-coding-agent/lsp/servers' {
  /** 全文直写同步（didOpen/didChange）到匹配该文件的服务器 */
  export function syncFileContent(
    absolutePath: string,
    content: string,
    cwd: string,
    servers: Array<[string, unknown]>,
    signal?: AbortSignal,
    createMissing?: boolean,
  ): Promise<void>;
  /** 保存通知（didSave 扇出） */
  export function notifyFileSaved(
    absolutePath: string,
    cwd: string,
    servers: Array<[string, unknown]>,
    signal?: AbortSignal,
    createMissing?: boolean,
  ): Promise<void>;
}

declare module '@oh-my-pi/pi-coding-agent/lsp/config' {
  /** 读取 cwd 生效的 LSP 配置（defaults + 各级文件配置合并；带 per-cwd 缓存） */
  export function getConfig(cwd: string): unknown;
  /** 取匹配文件的服务器列表（按扩展名/文件名路由） */
  export function getServersForFile(config: unknown, filePath: string): Array<[string, unknown]>;
  /** 取配置内全部启用服务器（workspace 级操作用） */
  export function getLspServers(config: unknown): Array<[string, unknown]>;
  /** 按 cwd 缓存的配置表（reload 时删除对应键使磁盘变更可见） */
  export const configCache: Map<string, unknown>;
}

declare module '@oh-my-pi/pi-coding-agent/lsp/diagnostics' {
  /** 延迟诊断等待预算（max(12s, requestTimeout*1000)；冷启动慢服务器晚到而非丢弃） */
  export function deferredDiagnosticsWaitMs(requestTimeoutSec: number | undefined): number;

  /** 单文件诊断采集（内联等待预算内返回；无服务器时 undefined） */
  export function getDiagnosticsForFile(
    absolutePath: string,
    cwd: string,
    servers: Array<[string, unknown]>,
    options?: { timeoutMs?: number },
  ): Promise<
    | {
        server?: string;
        messages: string[];
        summary: string;
        errored: boolean;
      }
    | undefined
  >;

  /** LSP/CLI 格式化（isLinter 服务器优先；无 formatter 时 unsupported） */
  export function formatContent(
    absolutePath: string,
    content: string,
    cwd: string,
    servers: Array<[string, unknown]>,
    signal?: AbortSignal,
  ): Promise<{ content: string; failed: boolean; unsupported: boolean; formatter?: string }>;
}

// info 会话级诊断账本声明（按文件折叠已展示诊断，只回传新增）
declare module '@oh-my-pi/pi-coding-agent/lsp/diagnostics-ledger' {
  /** 会话级诊断账本（按文件记录已见诊断身份） */
  export class DiagnosticsLedger {
    /** 折叠已展示诊断（fresh 为新增加权消息；全空清账） */
    reduce(absPath: string, result: { server?: string; messages: string[]; summary: string; errored: boolean }): {
      server?: string;
      messages: string[];
      summary: string;
      errored: boolean;
    };
  }
}

// info 外置浏览器宿主能力声明（独立 Chromium 实例；上游为宿主动作桥，非语言内核）
declare module '@oh-my-pi/pi-coding-agent/tools/browser' {
  /** 外置浏览器宿主动作调用结果 */
  export interface IdeBrowserActionResult {
    content?: { type: string; text?: string; data?: string; mimeType?: string }[];
    details?: unknown;
    isError?: boolean;
  }

  /** 外置浏览器宿主能力调用上下文（上游 EvalPreludeContext 最小面） */
  export interface IdeCapabilityContext {
    /** 所属会话 */
    session: unknown;
    /** 本次宿主调用标识 */
    toolCallId: string;
    /** 中止信号 */
    signal?: AbortSignal;
  }

  /** 外置浏览器宿主能力句柄 */
  export interface IdeBrowserPrelude {
    /** 能力名 */
    name: string;
    /** 宿主动作调用（纯 JSON 入参） */
    invoke(parameters: unknown, context: IdeCapabilityContext): Promise<IdeBrowserActionResult>;
  }

  /** 创建外置浏览器宿主能力 */
  export function createBrowserPrelude(session: unknown): IdeBrowserPrelude;
}

// info 电脑操作宿主能力声明（本机桌面控制）
declare module '@oh-my-pi/pi-coding-agent/tools/computer' {
  /** 桌面会话快照（上游 ComputerSessionSnapshot 形状） */
  export interface IdeComputerSessionSnapshot {
    cwd: string;
    sessionId: string;
    captureMaxWidth: number;
    captureMaxHeight: number;
    display: string;
    readOnly: boolean;
  }

  /** 桌面会话运行输出（上游 ComputerRunOk 形状） */
  export interface IdeComputerRunOk {
    displays: { type: string; text?: string; data?: string; mimeType?: string }[];
    returnValue: unknown;
    screenshots: { path: string; width: number; height: number; target: string }[];
    capabilities?: unknown;
  }

  /** 桌面会话控制器（上游 ComputerController 最小面） */
  export interface IdeComputerController {
    run(
      code: string,
      timeoutMs: number,
      snapshot: IdeComputerSessionSnapshot,
      signal?: AbortSignal,
    ): Promise<IdeComputerRunOk>;
    capabilities(snapshot: IdeComputerSessionSnapshot, signal?: AbortSignal): Promise<unknown>;
    close(): Promise<void>;
  }

  /** 电脑操作宿主动作调用结果 */
  export interface IdeComputerActionResult {
    content?: { type: string; text?: string; data?: string; mimeType?: string }[];
    details?: unknown;
    isError?: boolean;
  }

  /** 电脑操作宿主能力句柄 */
  export interface IdeComputerPrelude {
    /** 能力名 */
    name: string;
    /** 宿主动作调用（纯 JSON 入参） */
    invoke(parameters: unknown, context: unknown): Promise<IdeComputerActionResult>;
  }

  /** 创建电脑操作宿主能力（可注入自定义桌面会话控制器） */
  export function createComputerPrelude(
    session: unknown,
    createController?: (session: unknown) => IdeComputerController,
  ): IdeComputerPrelude;
}

// info 桌面会话内核声明（进程内驱动：脚本运行时 + 桌面原生会话）
declare module '@oh-my-pi/pi-coding-agent/tools/computer/worker' {
  /** 桌面会话内核出站消息（上游 ComputerWorkerOutbound 最小面） */
  export type IdeComputerWorkerOutbound =
    | { type: 'ready' }
    | { type: 'pong'; id: string }
    | { type: 'result'; id: string; ok: true; payload: unknown }
    | { type: 'result'; id: string; ok: false; error: { message?: string } }
    | { type: 'capabilities'; id: string; ok: true; capabilities: unknown }
    | { type: 'capabilities'; id: string; ok: false; error: { message?: string } }
    | { type: 'tool-call'; id: string; runId: string; name: string; args: unknown }
    | { type: 'closed' };

  /** 桌面会话内核入站消息（上游 ComputerWorkerInbound 最小面） */
  export type IdeComputerWorkerInbound =
    | { type: 'ping'; id: string }
    | { type: 'run'; id: string; code: string; timeoutMs: number; session: unknown }
    | { type: 'capabilities'; id: string; session: unknown }
    | { type: 'abort'; id: string }
    | { type: 'tool-reply'; id: string; reply: unknown }
    | { type: 'close' };

  /** 桌面会话内核传输通道（上游 ComputerWorkerTransport 最小面） */
  export interface IdeComputerWorkerTransport {
    send(message: IdeComputerWorkerOutbound): void;
    onMessage(handler: (message: IdeComputerWorkerInbound) => void): () => void;
    close(): void;
  }

  /** 桌面会话内核（承载脚本运行时与桌面原生会话） */
  export class ComputerWorkerCore {
    constructor(transport: IdeComputerWorkerTransport, createSession?: unknown);
    handle(message: IdeComputerWorkerInbound): void;
  }
}

// info 上游 worker 宿主入口机制声明（自调度入口：使上游 spawn 点以本进程入口拉起独立 worker）
declare module '@oh-my-pi/pi-utils/worker-host' {
  /** 声明当前主模块为 worker 宿主入口（上游 spawn 点据此以本入口拉起 worker 线程） */
  export function declareWorkerHostEntry(): void;
  /** 在 worker 线程安装消息缓冲收件箱（避免父进程同步 init 在 handler 绑定前丢失） */
  export function installWorkerInbox(port: unknown): void;
  /** 判定 argv 值是否为 worker 宿主选择器 */
  export function isWorkerHostSelector(value: string | undefined): value is string;
}

// info 上游 JS 求值内核入口声明（求值即接管 worker 线程）
declare module '@oh-my-pi/pi-coding-agent/eval/js/worker-entry' {
  /** 无导出：模块求值即接管 worker 线程 */
  export {};
}

// info 上游标签页 worker 入口声明（模块副作用：求值即绑定父端口消息处理）
declare module '@oh-my-pi/pi-coding-agent/tools/browser/tab-worker-entry' {
  /** 无导出：模块求值即接管 worker 线程 */
  export {};
}

// info 上游电脑操作 worker 入口声明（独立进程承载原生桌面会话与脚本运行时）
declare module '@oh-my-pi/pi-coding-agent/tools/computer/worker-entry' {
  /** 启动电脑操作 worker（绑定父端口消息处理） */
  export function startComputerWorker(): void;
}

// info 上游电脑操作监督器声明（独立进程 + 启动/能力/关闭超时 + 崩溃重启）
declare module '@oh-my-pi/pi-coding-agent/tools/computer/supervisor' {
  /** 桌面会话控制器（上游实现：独立 worker 进程 + 崩溃重启） */
  export interface ComputerController {
    run(
      code: string,
      timeoutMs: number,
      snapshot: unknown,
      signal?: AbortSignal,
    ): Promise<unknown>;
    capabilities(snapshot: unknown, signal?: AbortSignal): Promise<unknown>;
    close(): Promise<void>;
  }

  /** 桌面监督器（拉起独立 worker 进程并监管其生命周期） */
  export class ComputerSupervisor implements ComputerController {
    constructor(
      session: unknown,
      createWorker?: unknown,
      timeouts?: unknown,
      callSessionTool?: unknown,
    );
    run(
      code: string,
      timeoutMs: number,
      snapshot: unknown,
      signal?: AbortSignal,
    ): Promise<unknown>;
    capabilities(snapshot: unknown, signal?: AbortSignal): Promise<unknown>;
    close(): Promise<void>;
  }
}

// info 上游标签页生命周期声明（回合冻结与空闲回收）
declare module '@oh-my-pi/pi-coding-agent/tools/browser/tab-supervisor' {
  /** 冻结指定 owner 的标签页（停止动画页 CPU/GPU 占用） */
  export function freezeTabsForOwner(ownerId: string): Promise<number>;
  /** 回收指定 owner 的空闲标签页 */
  export function releaseIdleTabsForOwner(
    ownerId: string,
    opts?: { idleMs: number },
  ): Promise<number>;
}

// info 上游统一 daemon 入口声明（唯一守护进程入口）
declare module '@oh-my-pi/pi-coding-agent/daemon/server' {
  /** 按 CLI worker 宿主注入的环境启动每用户守护进程 */
  export function startDaemonFromEnvironment(): Promise<void>;
}

// info 上游 Browser Relay 服务声明（Yuna 品牌 relay 在 IDE worker 内启动）
declare module '@oh-my-pi/pi-coding-agent/tools/browser/relay/server' {
  /** Relay 服务选项（与引擎版本一致） */
  export interface RelayServerOptions {
    /** 监听端口 */
    port: number;
    /** 仅接受原生消息通道的聊天 relay；主 relay 必须不传，否则 /ext 路由不开放 */
    chatOnly?: boolean;
    /** 引擎自更新请求重启回调；返回是否允许重启 */
    onRestart?(request: { version: string; idleOnly: boolean }): boolean;
    /** 标签分组外观 */
    group?: boolean | { title: string; color: string };
    /** 隔离的扩展安装注册表文件路径 */
    installRegistryFile?: string;
    /** 日志回调 */
    log?: (message: string, data?: Record<string, unknown>) => void;
  }

  /** 运行中的 relay 服务 */
  export interface RelayServer {
    /** 连接桥（CDP 与扩展链路） */
    bridge: unknown;
    /** 监听端口 */
    port: number;
    /** 停止服务 */
    stop(): void;
  }

  /** 启动 relay 服务（端口占用时抛错） */
  export function startRelayServer(options: RelayServerOptions): RelayServer;
}

// info 上游 Browser Relay CLI 声明（broker 以 browser-relay 子命令拉起）
declare module '@oh-my-pi/pi-coding-agent/cli/browser-relay-cli' {
  /** Relay CLI 动作 */
  export type BrowserRelayAction = 'serve' | 'install';

  /** Relay CLI 参数 */
  export interface BrowserRelayCommandArgs {
    /** 动作 */
    action: BrowserRelayAction;
    /** 端口 */
    port: number;
    /** 共享密钥 */
    token?: string;
    /** 安装目录 */
    dir?: string;
    /** 是否分组标签 */
    group?: boolean;
    /** 详细日志 */
    verbose?: boolean;
  }

  /** 执行 relay CLI */
  export function runBrowserRelayCommand(args: BrowserRelayCommandArgs): Promise<void>;
}

// info 上游 Browser Relay 扩展安装声明（Yuna 独立目录安装/更新用）
declare module '@oh-my-pi/pi-coding-agent/tools/browser/relay/extension-files' {
  /** 写出指定版本的扩展文件 */
  export function writeRelayExtension(dir: string, ompVersion: string): Promise<void>;
  /** 读取已安装扩展版本 */
  export function installedRelayExtensionVersion(dir: string): Promise<string>;
  /** 计算 unpacked 扩展 ID */
  export function unpackedExtensionId(dir: string): Promise<string | null>;
}

// info 上游引擎 relay 发现端点发布声明（~/.omp/browser-relay/endpoints/<pid>-<port> 空标记文件）
declare module '@oh-my-pi/pi-coding-agent/tools/browser/relay/discovery' {
  /** 发布引擎侧 relay 发现标记（进程存活校验用）；返回撤销函数 */
  export function publishRelayEndpoint(port: number): Promise<() => Promise<void>>;
}

// info 上游浏览器域设置声明（relay 端点运行时 override 注入面）
declare module '@oh-my-pi/pi-coding-agent/tools/browser/settings' {
  /** browser.relayUrl 设置句柄（get 读会话设置；override 写运行时层，不持久化） */
  export const cfgBrowserRelayUrl: {
    get(settings: unknown): string | undefined;
    override(settings: unknown, value: string | undefined): void;
  };
}

declare module '@oh-my-pi/pi-ai' {
  /**
   * 把 IDE 工具参数（ArkType 可调用校验器）转为 JSON wire schema（与 LLM 请求同源）
   */
  export function toolWireSchema(tool: { parameters: unknown }): Record<string, unknown>;
}

// info Bun 全局最小面（worker 仅在捆绑 Bun 下运行，Node 侧禁止 import 此文件）
declare const Bun: {
  version: string;
  env: Record<string, string | undefined>;
  stdin: { stream(): AsyncIterable<Uint8Array> };
  /** 进程 argv（worker 自调度入口按选择器派发） */
  argv: string[];
  /** 主模块路径（声明为 worker 宿主入口时供上游 spawn 点引用） */
  main: string;
  /** 毫秒级休眠 */
  sleep(ms: number): Promise<void>;
};
