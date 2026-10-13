// info IDE 侧 IDE 工具适配：IDE 模式下把 IDE 文件套件（read/write/edit/grep/glob/ast_grep）接入 IDE agent 工具集
// info 模型契约与 IDE 官方一致（原名 + 描述 + 参数），执行经 IdeToolWorkerClient RPC
// info write/edit 复用 IDE 既有审批门（gate key 沿用 write_file/edit_file，权限规则存量兼容）+ 写前快照 + 触碰徽标

import { tool as aiTool } from 'ai';
import fs from 'node:fs/promises';
import path from 'node:path';

import { getAiToolsMode } from '../../../ai/tools/ide/ideToolsConfig';
import { createIdeToolProxies, refreshIdeToolProxyDescriptions } from '../../../ai/tools/ide/proxy/ideToolProxies';
import type { IdeToolWorkerClient } from '../../../ai/tools/ide/IdeToolWorkerClient';
import type { AnyAgentTool, ToolExecutionContext } from '../../../ai/tools/_shared/toolTypes';
import { resolveToolInputSchema } from '../../../ai/tools/_shared/schemaResolver';
import { catalogPromptOverride } from '../../core/tools/builtins/catalogToolDesc';
import { runWithRequestContext } from '../../core/requestContext';
import { IDE_PROMPT_SYNC_TOOLS } from '../prompts/idePromptSyncCore';
// info type-only 引用（编译期擦除，不产生对 ideChatService 的运行时依赖）
import type { IdeInteractionContext } from './ideChatService';
import { isPathAllowedRead, isPathInsideRoot } from './workspaceToolsCore';
// info 防过期编辑门 seen 登记（read 读取 / write/edit 写成功后登记，edit 前校验）
import { hasSeenCurrentVersion, markFileSeen } from './ideReadFileCache';

/** IDE 侧 IDE 工具交互面（从 IdeInteractionContext 提取的最小结构） */
export interface IdeNativeToolInteraction {
  /** 轮次中止信号 */
  signal?: AbortSignal;
  /** 线程 id */
  threadId?: string;
  /** 子任务 id */
  agentId?: string;
}

/** IDE IDE 工具条目（aiTool 产物的最小使用面） */
export interface IdeNativeToolEntry {
  /** 工具描述（aiTool 声明为可选，构建时恒传入） */
  description?: unknown;
  /** 工具执行（模型入参 → 模型可见文本） */
  execute: (input: unknown) => Promise<unknown>;
}

/** 工具门决策（与 ideChatService.resolveToolGateDecision 返回形状一致） */
export interface IdeToolGateDecision {
  action: 'pass' | 'ask' | 'reject';
  reason?: string;
}

/** IDE 工具构建选项（审批/触碰管线由调用方注入，避免反向依赖大文件） */
export interface IdeNativeToolOptions {
  /** 工作区根（IDE 会话 cwd 与白名单主根） */
  workspaceRoot: string;
  /** 线程 id（IDE sessionKey + 快照登记归属） */
  threadId?: string;
  /** 交互上下文（存在时写类工具走审批门；透传 signal 与线程身份） */
  interaction?: IdeNativeToolInteraction;
  /** 审批门决策回调（注入 ideChatService.resolveToolGateDecision） */
  resolveGate?: (
    interaction: IdeInteractionContext,
    toolName: string,
    args: { path?: string },
  ) => IdeToolGateDecision;
  /** 续跑注入审批消费回调（注入 ideChatService.consumeGateResumeApproval） */
  consumeResume?: (interaction: IdeInteractionContext) => boolean | undefined;
  /** 审批等待回调（必传：调用方组装 pushIdeChatEvent emit，保证审批卡渲染） */
  waitApproval: typeof import('./agentInteractionCore').waitToolApproval;
  /** 审批请求发射回调（必传：推送 tool_approval_request 到渲染层，缺省将导致审批永久挂起） */
  emitApproval: (req: unknown) => void;
  /** 写类触碰回调（侧栏文件徽标） */
  onFileTouch?: (relPath: string) => void;
  /** 写前快照登记回调（注入 registerSnapshotBeforeWrite；保持本模块零重依赖） */
  registerSnapshot?: (
    threadId: string,
    relPath: string,
    root?: string,
  ) => Promise<{ ok: boolean; error?: string }>;
  /** IDE worker 客户端（测试注入 mock，缺省走进程单例） */
  client?: IdeToolWorkerClient;
  /** 本轮活跃模型名（IDE describe 分档：edit hashline/replace 变体按模型产出） */
  model?: string;
  /** 可写额外根（多根工作区参考项目根，referencesEditable 放行语义） */
  writableExtraRoots?: string[];
  /** 只读额外根（skill/command 资源根） */
  extraReadableRoots?: string[];
}

/** 判定路径值是否为非本地路径（内部 URI/URL 放行白名单，本地路径才校验） */
function isNonLocalPath(value: string): boolean {
  if (value.startsWith('attachment://') || value.startsWith('local://')) return true;
  // info file:// 是本地路径的 URI 形式而非内部资源：转本地路径走白名单（防工作区外读取绕过）
  if (/^file:\/\//i.test(value)) return false;
  return /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(value);
}

/** file:// URI 转本地路径（file:///D:/x → D:/x；解码失败按原始串处理） */
function fileUriToLocalPath(uri: string): string {
  let rest = uri.replace(/^file:\/\//i, '');
  const queryCut = rest.search(/[?#]/);
  if (queryCut >= 0) rest = rest.slice(0, queryCut);
  try {
    rest = decodeURIComponent(rest);
  } catch {
    // info 解码失败按原始串处理
  }
  const driveMatch = /^\/([a-zA-Z]:[\\/].*)$/.exec(rest);
  return driveMatch ? driveMatch[1] : rest;
}

/** edit hashline input 首行快照头：[path#hash]（path 不含 ] [ 换行 #） */
const EDIT_INPUT_PATH_PATTERN = /^\s*\[([^\][\n#]+)#[^\][\n]+\]/;

/** 从 edit 参数提取路径候选：path 字段优先；hashline 形态路径嵌在 input 首行快照头 */
function extractPathCandidate(params: Record<string, unknown>): string | undefined {
  const direct = extractMainPath(params);
  if (direct) return direct;
  const input = params.input;
  if (typeof input !== 'string') return undefined;
  return EDIT_INPUT_PATH_PATTERN.exec(input)?.[1]?.trim();
}

/** IDE 结果转模型可见文本（content[].text 拼接；isError 结果原样返回错误文本） */
function ideToolResultToText(result: unknown): string {
  const shaped = result as { content?: Array<{ text?: string }> } | null;
  return (shaped?.content ?? [])
    .map((block) => block.text ?? '')
    .filter((part) => part !== '')
    .join('\n');
}

/** 从 IDE 参数提取主路径字段（read/write 用 path；grep/glob 用 path 可选） */
function extractMainPath(params: Record<string, unknown>): string | undefined {
  const value = params.path;
  return typeof value === 'string' && value !== '' ? value : undefined;
}

/** 相对路径换算（供快照登记/LSP/触碰使用；绝对路径转工作区相对，非本地路径原样） */
function toRelativePath(rawPath: string, workspaceRoot: string): string {
  if (isNonLocalPath(rawPath)) return rawPath;
  const abs = path.isAbsolute(rawPath) ? rawPath : path.resolve(workspaceRoot, rawPath);
  const rel = path.relative(path.resolve(workspaceRoot), abs);
  return rel.replace(/\\/g, '/');
}

/** 审批等待兜底信号（无轮次 signal 时使用，永不中止） */
const NEVER_ABORTED_SIGNAL = new AbortController().signal;

/** IDE 工具名 → 提示词目录 key 映射（源自同步清单，供 tool.ide* 覆盖生效解析） */
const IDE_TOOL_PROMPT_KEY: Record<string, string> = Object.fromEntries(
  IDE_PROMPT_SYNC_TOOLS.map((mapping) => [mapping.tool, mapping.key]),
);

/** IDE 工具名 → 审批门 key 映射（复用 IDE 存量权限规则：edit_file/write_file/run_command） */
const IDE_TOOL_GATE_KEY: Record<string, string> = {
  write: 'write_file',
  edit: 'edit_file',
  bash: 'run_command',
};

/** 构建单个 IDE 工具的 IDE aiTool 包装 */
function buildIdeNativeTool(
  proxyTool: AnyAgentTool,
  options: IdeNativeToolOptions,
): IdeNativeToolEntry {
  // info 写类 + 命令执行类（bash）：走审批门；其余只读工具走只读白名单
  const isMutating = proxyTool.name === 'write' || proxyTool.name === 'edit' || proxyTool.name === 'bash';
  const workspaceHint = ` Workspace root: ${options.workspaceRoot.replace(/\\/g, '/')}. Relative paths resolve inside it.`;
  // info 设置面板 tool.ide* 覆盖优先：命中用户覆盖时以覆盖文本替换描述，
  // info 未覆盖时保留 describe 分档动态值（getter 每次求值），避免静态默认覆盖模型适配变体
  const overrideKey = IDE_TOOL_PROMPT_KEY[proxyTool.name];
  const baseDescription =
    (overrideKey ? catalogPromptOverride(overrideKey) : null) ?? proxyTool.description;
  return aiTool({
    description: `${baseDescription}${workspaceHint}`,
    inputSchema: resolveToolInputSchema(proxyTool.parameters) as Parameters<
      typeof aiTool
    >[0]['inputSchema'],
    execute: async (params: Record<string, unknown>) => {
      // info jsonSchema() 包装产生 lazy 结构，模型入参经 validate 归一（失败时按原样使用）
      // info 路径候选含 edit hashline input 首行快照头（防 hashline 形态绕过白名单）
      const rawPath = extractPathCandidate(params);
      // info file:// URI 归一为本地路径参与判定（传给 worker 的 params 保持原样，维持 IDE 原生行为）
      const guardPath =
        rawPath && /^file:\/\//i.test(rawPath) ? fileUriToLocalPath(rawPath) : rawPath;
      // info 本地绝对路径统一换算（白名单校验 / 防过期编辑门 / seen 登记共用）
      const abs =
        guardPath && !isNonLocalPath(guardPath)
          ? path.isAbsolute(guardPath)
            ? guardPath
            : path.resolve(options.workspaceRoot, guardPath)
          : undefined;
      // info 只读工具白名单校验（write/edit 走可写白名单）
      if (abs && guardPath) {
        if (isMutating) {
          const inMainRoot = isPathInsideRoot(path.resolve(options.workspaceRoot), abs);
          const inExtraRoot = (options.writableExtraRoots ?? []).some(
            (root) => root && isPathInsideRoot(path.resolve(root), abs),
          );
          if (!inMainRoot && !inExtraRoot) {
            return `error: path is outside the workspace (${toRelativePath(guardPath, options.workspaceRoot)})`;
          }
        } else if (
          !isPathAllowedRead(abs, options.workspaceRoot, options.extraReadableRoots)
        ) {
          return `error: path is outside the workspace (${toRelativePath(guardPath, options.workspaceRoot)})`;
        }
      }
      const relPath = guardPath ? toRelativePath(guardPath, options.workspaceRoot) : '';
      // info 写类工具审批门：gate key 沿用 write_file/edit_file（权限规则存量兼容）
      if (isMutating && options.interaction && options.resolveGate) {
        // info 审批门 key 映射：edit→edit_file / write→write_file / bash→run_command（复用存量权限规则）
        const gateKey = IDE_TOOL_GATE_KEY[proxyTool.name] ?? 'write_file';
        const gate = options.resolveGate(options.interaction as IdeInteractionContext, gateKey, { path: relPath });
        const approved =
          gate.action !== 'ask'
            ? gate.action === 'pass'
            : (options.consumeResume?.(options.interaction as IdeInteractionContext) ??
              (await options.waitApproval({
                threadId: options.interaction.threadId ?? options.threadId ?? '',
                signal: options.interaction.signal ?? NEVER_ABORTED_SIGNAL,
                emit: options.emitApproval,
                toolName: gateKey,
                path: relPath,
              })));
        if (!approved) {
          return `error: ${gate.reason ?? '用户未批准此次文件写入。'}`;
        }
      }
      // info 防过期编辑门（与 IDE enforceSeenLines 一致）：edit 校验模型读过当前版本，
      // info 未读过或读到的是旧版（文件被命令/外部修改）时拒绝并指引重读
      if (proxyTool.name === 'edit' && abs) {
        try {
          const currentStat = await fs.stat(abs);
          if (currentStat.isFile() && !hasSeenCurrentVersion(abs, currentStat)) {
            return (
              `error: ${relPath} has changed since your last read (or was never read). ` +
              `Read it first, then retry the edit matching the current content.`
            );
          }
        } catch {
          // info stat 失败（文件不存在等）交由 worker 原路径给出精确错误
        }
      }
      // info 写前快照登记（首写为准；失败不阻塞写入，与 IDE 自建 write_file 管线一致）
      if (isMutating && options.threadId && relPath) {
        await options.registerSnapshot?.(options.threadId, relPath, options.workspaceRoot);
      }
      // info 经 IDE 代理执行（会话键=threadId，cwd=工作区根，超时/中止由代理工具统一处理）
      const context: ToolExecutionContext = {
        toolCallId: `ide-IDE-${proxyTool.name}`,
        runId: options.threadId ?? 'IDE-ide',
        sessionKey: options.threadId ?? 'IDE-ide',
        workspaceDir: options.workspaceRoot,
        signal: options.interaction?.signal,
        timestamp: Date.now(),
      };
      // info 执行态分档挂点：IDE call 帧经 requestContext.modelId 读活跃模型（IDE 无全局轮次上下文，就地注入）
      const result = await runWithRequestContext<unknown>(
        { modelId: options.model, conversationId: options.threadId },
        async () => await proxyTool.executeWithContext?.(params, context),
      );
      // info 写类成功后触碰登记（侧栏文件数徽标；采用 IDE 自建 write_file/edit_file）
      if (isMutating && relPath) {
        options.onFileTouch?.(relPath);
      }
      // info seen 登记（防过期编辑门数据源）：read 成功登记当前版本；write/edit 写成功登记写后版本
      if (abs) {
        try {
          const shapedResult = result as { isError?: boolean } | null;
          const succeeded = !shapedResult?.isError;
          if (succeeded && (isMutating || proxyTool.name === 'read')) {
            markFileSeen(abs, await fs.stat(abs));
          }
        } catch {
          // info stat 失败静默：seen 缺失时后续 edit 门引导重读
        }
      }
      return ideToolResultToText(result);
    },
    // info aiTool 产物类型面过宽（execute 双参签名），使用面收敛为 IdeNativeToolEntry
  }) as unknown as IdeNativeToolEntry;
}

/** 判定 IDE 是否处于 IDE 文件工具模式（未启用时 IDE 自建五件保持原样） */
export function isIdeNativeToolMode(): boolean {
  return getAiToolsMode() === 'ide';
}

/** IDE 分档模型名解析：渲染层条目 id（或缺省默认条目）换裸请求模型名（IDE classifyModel 仅识别裸模型名） */
export function resolveOmpTierModelName(
  threadModelId: string | undefined,
  resolve: (modelId?: string) => {
    ok: boolean;
    config?: { modelId: string; accountId: string };
  },
): string | undefined {
  const resolution = resolve(threadModelId);
  if (!resolution.ok || !resolution.config) return threadModelId;
  // info 未显式选模型时走默认条目：直接取其裸请求名；显式指定时须精确命中条目 id 才换名（防裸名被误解析到别的条目）
  if (!threadModelId || resolution.config.accountId === threadModelId) {
    return resolution.config.modelId;
  }
  return threadModelId;
}

/** 构建 IDE 侧 IDE 工具集（IDE 原名：read/write/edit/grep/glob/ast_grep；edit 描述按活跃模型分档刷新） */
export async function buildIdeNativeToolEntries(
  options: IdeNativeToolOptions,
): Promise<Record<string, IdeNativeToolEntry>> {
  const proxies = createIdeToolProxies({ client: options.client });
  // info IDE describe 分档刷新（IDE 原生机制）：edit 描述/参数 schema 按活跃模型动态产出
  // info fail-open：worker 未就绪/超时时保留 catalog 静态值（full 密度 hashline 变体），不阻塞工具集构建
  await refreshIdeToolProxyDescriptions(proxies, { model: options.model, client: options.client });
  const entries: Record<string, IdeNativeToolEntry> = {};
  for (const proxyTool of proxies) {
    entries[proxyTool.name] = buildIdeNativeTool(proxyTool, options);
  }
  return entries;
}
