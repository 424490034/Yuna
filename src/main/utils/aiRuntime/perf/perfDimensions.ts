/**
 * perfDimensions — 性能指标维度标签的有界归一化与分桶。
 *
 * 口径：
 * - 所有标签只来自固定枚举，未知输入统一折叠为 other，杜绝高基数标签；
 * - RPC 维度＝路由组 / IO 类别 / 是否流式；索引维度＝根规模；LSP 维度＝server / 操作 / 根规模；
 * - 下载与批量 Git 属于 IO 噪声维度，默认不进总览，避免拉高全局 P95；
 * - 维度计算为纯函数，异常输入回退安全默认值，不抛错、不影响主流程。
 */

/** RPC 路由组（取自路由首段，固定白名单） */
export const RPC_ROUTE_GROUPS = [
  'ai',
  'app',
  'aria2',
  'auth',
  'binary',
  'bluetooth',
  'clipboard',
  'common',
  'computer',
  'contextMenu',
  'desktop',
  'dlna',
  'download-bridge',
  'edge',
  'file',
  'filee',
  'ide',
  'listen',
  'ltc',
  'mcp',
  'message',
  'notepad',
  'nowPlaying',
  'openclaw',
  'performance',
  'powerShell',
  'project',
  'recorder',
  'remoteTerminal',
  'screenshot',
  'share',
  'skill-manager',
  'socket',
  'system',
  'systemFile',
  'taskbar',
  'terminal',
  'translate',
  'video',
  'wallpaper',
  'wlan',
  'yuna',
  'other',
] as const;

/** RPC 路由组类型 */
export type RpcRouteGroup = (typeof RPC_ROUTE_GROUPS)[number];

/** RPC IO 类别（普通交互 / 下载 / 批量 Git） */
export const RPC_IO_CLASSES = ['normal', 'download', 'git'] as const;

/** RPC IO 类别类型 */
export type RpcIoClass = (typeof RPC_IO_CLASSES)[number];

/** LSP server 桶 */
export const LSP_SERVER_BUCKETS = [
  'typescript',
  'python',
  'rust',
  'clang',
  'java',
  'gopls',
  'deno',
  'lua',
  'linter',
  'other',
] as const;

/** LSP server 桶类型 */
export type LspServerBucket = (typeof LSP_SERVER_BUCKETS)[number];

/** LSP 操作桶 */
export const LSP_OPERATION_BUCKETS = [
  'initialize',
  'completion',
  'hover',
  'definition',
  'references',
  'document-symbol',
  'workspace-symbol',
  'diagnostics',
  'code-action',
  'formatting',
  'rename',
  'signature-help',
  'other',
] as const;

/** LSP 操作桶类型 */
export type LspOperationBucket = (typeof LSP_OPERATION_BUCKETS)[number];

/** 根规模桶 */
export const ROOT_SCALE_BUCKETS = ['empty', 'small', 'medium', 'large'] as const;

/** 根规模桶类型 */
export type RootScaleBucket = (typeof ROOT_SCALE_BUCKETS)[number];

/** 索引根规模：small 上限文件数 */
export const ROOT_SCALE_FILE_SMALL_MAX = 500;

/** 索引根规模：medium 上限文件数 */
export const ROOT_SCALE_FILE_MEDIUM_MAX = 5_000;

/** LSP 根规模：small 上限根数量 */
export const ROOT_SCALE_ROOT_SMALL_MAX = 1;

/** LSP 根规模：medium 上限根数量 */
export const ROOT_SCALE_ROOT_MEDIUM_MAX = 3;

/** 指标维度标签集合（字段均来自固定枚举，缺失即安全默认值） */
export interface PerfSampleDimensions {
  /** RPC 路由组 */
  routeGroup?: RpcRouteGroup;
  /** RPC IO 类别 */
  ioClass?: RpcIoClass;
  /** RPC 是否流式 */
  stream?: boolean;
  /** LSP server 桶 */
  server?: LspServerBucket;
  /** LSP 操作桶 */
  operation?: LspOperationBucket;
  /** 根规模桶 */
  rootScale?: RootScaleBucket;
}

/** 构建 LSP 维度入参 */
export interface LspDimensionInput {
  /** server 标识（原始值，内部归一化） */
  serverId: string;
  /** LSP 方法名（原始值，内部归一化） */
  method: string;
  /** 根规模桶 */
  rootScale: RootScaleBucket;
}

/** 路由组白名单集合 */
const RPC_ROUTE_GROUP_SET = new Set<string>(RPC_ROUTE_GROUPS);

/** IO 类别白名单集合 */
const RPC_IO_CLASS_SET = new Set<string>(RPC_IO_CLASSES);

/** LSP server 白名单集合 */
const LSP_SERVER_SET = new Set<string>(LSP_SERVER_BUCKETS);

/** LSP 操作白名单集合 */
const LSP_OPERATION_SET = new Set<string>(LSP_OPERATION_BUCKETS);

/** 根规模白名单集合 */
const ROOT_SCALE_SET = new Set<string>(ROOT_SCALE_BUCKETS);

/** 下载类路由匹配（命中 download / downloads 段） */
const DOWNLOAD_ROUTE_PATTERN = /(^|\/)downloads?(\/|$)/i;

/** 批量 Git 路由匹配（命中 git 段） */
const GIT_ROUTE_PATTERN = /(^|\/)git(\/|$)/i;

/** 流式路由匹配（stream / events / sse） */
const STREAM_ROUTE_PATTERN = /(stream|events|sse)/i;

/** 从路由路径解析首段并归一化为有界路由组 */
export function normalizeRpcRouteGroup(path: string): RpcRouteGroup {
  // info 仅取首个非空段，避免整条路径成为标签
  const segment = String(path ?? '')
    .split('/')
    .find((part) => part.length > 0);
  const candidate = segment ?? '';
  return RPC_ROUTE_GROUP_SET.has(candidate as RpcRouteGroup)
    ? (candidate as RpcRouteGroup)
    : 'other';
}

/** 从路由路径判定 IO 类别 */
export function normalizeRpcIoClass(path: string): RpcIoClass {
  const target = String(path ?? '');
  if (DOWNLOAD_ROUTE_PATTERN.test(target)) {
    return 'download';
  }
  if (GIT_ROUTE_PATTERN.test(target)) {
    return 'git';
  }
  return 'normal';
}

/** 从路由路径判定是否流式 */
export function isRpcStreamPath(path: string): boolean {
  return STREAM_ROUTE_PATTERN.test(String(path ?? ''));
}

/** 构建 RPC 采样维度 */
export function buildRpcPerfDimensions(path: string): PerfSampleDimensions {
  return {
    routeGroup: normalizeRpcRouteGroup(path),
    ioClass: normalizeRpcIoClass(path),
    stream: isRpcStreamPath(path),
  };
}

/** 归一化 LSP server 标识为有界桶 */
export function normalizeLspServer(serverId: string): LspServerBucket {
  const target = String(serverId ?? '').toLowerCase();
  if (target.includes('typescript') || target.includes('tsserver')) {
    return 'typescript';
  }
  if (target.includes('pyright') || target.includes('python') || target.includes('pylsp')) {
    return 'python';
  }
  if (target.includes('rust')) {
    return 'rust';
  }
  if (target.includes('clang') || target.includes('cpp')) {
    return 'clang';
  }
  if (target.includes('jdtls') || target.includes('java')) {
    return 'java';
  }
  if (target.includes('gopls')) {
    return 'gopls';
  }
  if (target.includes('deno')) {
    return 'deno';
  }
  if (target.includes('lua')) {
    return 'lua';
  }
  if (target.includes('eslint') || target.includes('biome') || target.includes('lint')) {
    return 'linter';
  }
  return 'other';
}

/** 归一化 LSP 方法名为有界操作桶 */
export function normalizeLspOperation(method: string): LspOperationBucket {
  // info 去掉方法名中的 / 与 - 等分隔符，兼容 workspace/symbol、signatureHelp 等写法
  const target = String(method ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
  if (target.includes('initialize')) {
    return 'initialize';
  }
  if (target.includes('completion')) {
    return 'completion';
  }
  if (target.includes('hover')) {
    return 'hover';
  }
  if (target.includes('definition') || target.includes('declaration')) {
    return 'definition';
  }
  if (target.includes('references')) {
    return 'references';
  }
  if (target.includes('documentsymbol')) {
    return 'document-symbol';
  }
  if (target.includes('workspacesymbol')) {
    return 'workspace-symbol';
  }
  if (target.includes('diagnostic')) {
    return 'diagnostics';
  }
  if (target.includes('codeaction')) {
    return 'code-action';
  }
  if (target.includes('formatting') || target.includes('rangeformatting')) {
    return 'formatting';
  }
  if (target.includes('rename')) {
    return 'rename';
  }
  if (target.includes('signaturehelp')) {
    return 'signature-help';
  }
  return 'other';
}

/** 按文件数分桶根规模（索引） */
export function bucketRootScaleByFileCount(fileCount: number): RootScaleBucket {
  if (!Number.isFinite(fileCount) || fileCount <= 0) {
    return 'empty';
  }
  if (fileCount <= ROOT_SCALE_FILE_SMALL_MAX) {
    return 'small';
  }
  if (fileCount <= ROOT_SCALE_FILE_MEDIUM_MAX) {
    return 'medium';
  }
  return 'large';
}

/** 按根数量分桶根规模（LSP 多根工作区） */
export function bucketRootScaleByRootCount(rootCount: number): RootScaleBucket {
  if (!Number.isFinite(rootCount) || rootCount <= 0) {
    return 'empty';
  }
  if (rootCount <= ROOT_SCALE_ROOT_SMALL_MAX) {
    return 'small';
  }
  if (rootCount <= ROOT_SCALE_ROOT_MEDIUM_MAX) {
    return 'medium';
  }
  return 'large';
}

/** 构建 LSP 采样维度 */
export function buildLspPerfDimensions(input: LspDimensionInput): PerfSampleDimensions {
  return {
    server: normalizeLspServer(input.serverId),
    operation: normalizeLspOperation(input.method),
    rootScale: input.rootScale,
  };
}

/** 构建索引采样维度 */
export function buildIndexPerfDimensions(fileCount: number): PerfSampleDimensions {
  return { rootScale: bucketRootScaleByFileCount(fileCount) };
}

/** 归一化路由组标签，越界折叠为 other */
function safeRouteGroup(value: RpcRouteGroup | undefined): RpcRouteGroup {
  return value !== undefined && RPC_ROUTE_GROUP_SET.has(value) ? value : 'other';
}

/** 归一化 IO 类别标签，越界折叠为 normal */
function safeIoClass(value: RpcIoClass | undefined): RpcIoClass {
  return value !== undefined && RPC_IO_CLASS_SET.has(value) ? value : 'normal';
}

/** 归一化 LSP server 标签，越界折叠为 other */
function safeLspServer(value: LspServerBucket | undefined): LspServerBucket {
  return value !== undefined && LSP_SERVER_SET.has(value) ? value : 'other';
}

/** 归一化 LSP 操作标签，越界折叠为 other */
function safeLspOperation(value: LspOperationBucket | undefined): LspOperationBucket {
  return value !== undefined && LSP_OPERATION_SET.has(value) ? value : 'other';
}

/** 归一化根规模标签，越界折叠为 empty */
function safeRootScale(value: RootScaleBucket | undefined): RootScaleBucket {
  return value !== undefined && ROOT_SCALE_SET.has(value) ? value : 'empty';
}

/**
 * 生成有界维度键；不支持维度的指标返回 null。
 * @param metric 指标名（仅 rpc/index/lsp 产出维度键）
 * @param dimensions 维度标签
 */
export function formatDimensionKey(
  metric: string,
  dimensions: PerfSampleDimensions,
): string | null {
  if (metric === 'rpc') {
    const routeGroup = safeRouteGroup(dimensions.routeGroup);
    const ioClass = safeIoClass(dimensions.ioClass);
    const stream = dimensions.stream === true ? 1 : 0;
    return `rpc|routeGroup=${routeGroup}|ioClass=${ioClass}|stream=${stream}`;
  }
  if (metric === 'index') {
    return `index|rootScale=${safeRootScale(dimensions.rootScale)}`;
  }
  if (metric === 'lsp') {
    const server = safeLspServer(dimensions.server);
    const operation = safeLspOperation(dimensions.operation);
    const rootScale = safeRootScale(dimensions.rootScale);
    return `lsp|server=${server}|operation=${operation}|rootScale=${rootScale}`;
  }
  return null;
}

/**
 * 判断维度样本是否应从总览指标中排除。
 * 下载与批量 Git 只落维度窗口，避免拉高全局 P95；总览仍保留普通交互样本。
 * @param metric 指标名
 * @param dimensions 维度标签
 */
export function isOverviewExcluded(metric: string, dimensions: PerfSampleDimensions): boolean {
  if (metric !== 'rpc') {
    return false;
  }
  const ioClass = safeIoClass(dimensions.ioClass);
  return ioClass === 'download' || ioClass === 'git';
}
