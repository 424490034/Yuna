// info IDE 侧 IDE 工具适配：IDE 模式下把 IDE 文件套件（read/write/edit/grep/glob/ast_grep）接入 IDE agent 工具集
// info 模型契约与 IDE 官方一致（原名 + 描述 + 参数），执行经 IdeToolWorkerClient RPC
// info write/edit 复用 IDE 既有审批门（gate key 沿用 write_file/edit_file，权限规则存量兼容）+ 写前快照 + 触碰徽标

import { tool as aiTool } from 'ai';
import fs from 'node:fs/promises';
import path from 'node:path';

import {
  createIdeToolProxies,
  isDebugReadonlyAction,
  refreshIdeToolProxyDescriptions,
} from '../../../ai/tools/ide/proxy/ideToolProxies';
import type { IdeToolDescribeRefreshOptions } from '../../../ai/tools/ide/proxy/ideToolProxies';
import {
  getIdeToolWorkerClient,
  type IdeToolWorkerClient,
} from '../../../ai/tools/ide/IdeToolWorkerClient';
import type { AnyAgentTool, ToolExecutionContext } from '../../../ai/tools/_shared/toolTypes';
import { resolveToolInputSchema } from '../../../ai/tools/_shared/schemaResolver';
import { catalogPromptOverride } from '../../core/tools/builtins/catalogToolDesc';
import {
  GREP_FIND_HINT,
  findHintVisible,
  freezeToolDescription,
  renderToolInventory,
} from './tools/toolInventoryCore';
import { runWithRequestContext } from '../../core/requestContext';
import { IDE_PROMPT_SYNC_TOOLS } from '../prompts/idePromptSyncCore';
// info type-only 引用（编译期擦除，不产生对 ideChatService 的运行时依赖）
import type { IdeInteractionContext } from './ideChatService';
import { GREP_OUTPUT_MAX_BYTES, READ_DEFAULT_LIMIT, READ_MAX_COLUMN_BYTES, READ_OUTPUT_MAX_BYTES, isPathAllowedRead, isPathInsideRoot } from './workspaceToolsCore';
import { truncateLineBytes, truncateMiddle } from '../../core/toolOutputTruncateCore';
// info 防过期编辑门 seen 登记（read 读取 / write/edit 写成功后登记，edit 前校验）
import {
	clearToolConversationScopeReadResults,
	getCachedNativeReadResult,
	hasSeenCompleteVersion,
	invalidateCachedFileText,
	markFileSeen,
	nativeReadResultKey,
	recordNativeReadInFlightHit,
	setCachedNativeReadResult,
} from './ideReadFileCache';
// info 文件生命周期内存层：原生 write 的读前判断与结构化错误文本
import { evaluateWriteGuard, formatFileToolError } from './fileLifecycleCore';
import { guardWriteProjection, isTruncatedReadProjection } from './writeGuardCore';
import { getReadLoopTrackerForScope } from './readLoopGuardCore';
import { currentToolStateScopeKey } from './toolConversationScopeCore';
import { isSpeculativeReadScopeActive } from './speculativeReadScope';
import { detectCriticalShellCommand } from './commandCriticalGuard';
// info 每代理编辑日志：写前/写后快照登记（选择性提交的行归属数据源）
import { callLabel, readJournalSnapshot, type FileSnapshot } from './commit/changeJournalCore';
import { recordAgentCall, recordAgentChange } from './commit/changeJournalService';
import { getFileChangePrivacy, isPrivateFileChangePath } from './commit/fileChangePrivacy';
// info 内部 URL 分流（xd:// 设备 / skill:// / local:// 等协议路由；读分流装配 urlSession 后恒可用，写/edit 随开关激活）
import {
	executeInternalUrlRead,
	executeInternalUrlWriteContent,
	isIdeUrlTarget,
	parseIdeUrlFileWriteTarget,
	resolveInternalUrlEditTarget,
	searchInternalUrlScope,
	type IdeUrlWriteDispatchOptions,
} from './ideUrlDispatch';
import type { IdeUrlSessionShape } from './ideUrlContextCore';
import { IdeUrlRouter } from './ideUrlRouterCore';
// info conflict:// 冲突读支持（:conflicts 选择器前置 + read 结果尾部 footer 登记 + 误拼前缀归一）
import {
	buildConflictReadFooter,
	readConflictsSelector,
	recoverConflictUriPrefix,
	splitConflictsSelector,
} from './ideConflictUriCore';
// info 图片路径 ?q= 视觉问答剥离 + 不可内联时的视觉问法指引
import { formatImageQuestionGuidance, splitImageQuestionTarget } from './ideLocalUrlCore';
// info 原生检索截断说明：grep 总量上限 / glob 结果数上限的文本补注核心
import { appendNativeGlobLimitNote, appendNativeGrepTruncationNote } from './tools/nativeSearchNotesCore';
import {
	normalizeReadToolRenderDetails,
	normalizeToolRenderDetails,
	type ToolRenderDetails,
} from '../../../../../shared/ide/toolRenderDetails';
import {
	registerToolRenderDetails,
	resolveToolCallIdForDetails,
} from '../../../../../shared/ide/toolRenderDetailsChannel';
import { pushToolRenderDetailsEvent } from '../../../ai/tools/ide/proxy/toolRenderDetailsPush';
import {
  extractEditInputPath,
  extractEditInputPaths,
  rewriteEditInputPath,
  type EditInputPathOptions,
} from '../../../../../shared/ide/editInputPathCore';
import {
  applyEditPatchToFile,
  inspectEditPatchInput,
} from './tools/editPatchCore';
import { buildHashlineEditFailureHints, buildHashlineEditWarnings } from './tools/hashlineEditWarningsCore';
import { splitGrepTargetList } from './tools/grepTargetListCore';
// info read 的 JSON 查询形态在本地求值（原生 read 代理会剥掉 ?q= 查询串）
import { isJsonLikeName, opensLikeJson } from './tools/jsonQueryCore';
import {
	isJsonQueryPath,
	renderJsonQueryRead,
	resolveJsonReadRequest,
} from './tools/jsonReadIntegration';
// info read 的 PDF/归档目标：本地解析并回传文本，超大结果落临时文档
import { parseMediaReadTarget } from './tools/readMedia/mediaReadTargetCore';
import { readMediaTarget } from './tools/readMedia/readMediaIntegration';
// info 图片结果整形与大小约定（read 图片目标识别与 file-data 产出复用）
import {
	buildImageOversizeTextFallback,
	buildImageToolResultContent,
	IMAGE_OVERSIZE_TEXT_MARKER,
	isViewableImageExtension,
	VIEW_IMAGE_HEIF_MAX_SOURCE_BYTES,
	VIEW_IMAGE_MAX_BYTES,
} from './viewImageCore';
// info 工具结果多模态输出归一：content 形状原样交请求投影层，防 SDK 默认 json 包装泄漏图片 base64
import { resolveToolResultModelOutput } from '../../core/toolResultContentCore';
// info 图像文件头识别（扩展名无关）与 HEIF 外部解码、发送前整形
import { sniffImageHeader } from './imageFormatCore';
import { decodeHeifStillToJpeg } from './heifDecodeService';
import { preprocessImageForSend } from './imagePreprocessCore';
// info 图片读取的完整性探针与纯文本模型描述 sidecar
import { probeImageDecode } from './imageDecodeProbeService';
import { renderTextOnlyImageRead } from './imageDescriptionSidecarRuntime';
import type { ImageDescribeFn } from './imageDescriptionSidecarTypes';
// info bash 写操作 forge 缓存失效（gh 写命令执行前 + git push 执行后按 argv 精确解析）
import {
	invalidateForgeCacheForBashCommand,
	invalidateForgeCacheForBashResult,
} from './ideForgeCacheInvalidationCore';
// info 审批目标键派生（会话审批记忆键归一）与文件/目录审批提示数据
import {
	approvalKeyForFilePath,
} from '../../core/tools/approvalTargets';
// info 审批卡文件/目录分流详情（目录目标附一层清单）
import { describeApprovalFolderTargetDetail } from './approvalSummaryCore';
// info 分层档位类型（entry.loadMode 声明用；名单与兜底语义真源在 ideToolLoadModeCore）
import type { ToolLoadMode } from './ideToolLoadModeCore';
// info magic 编辑：自然语言逐文件段落 → 辅助模型逐行操作 → 真实文件原子替换
import { runMagicEditPayload } from './magic/magicEditToolRuntime';
import { createMagicSectionApprover } from './magic/magicApprovalCore';
import type { MagicSection } from './magic/magicSectionsCore';
import type { MagicCompleter, MagicNativeRunner } from './magic/magicTypes';

/** 分层灰度：显式声明 discoverable 档位的 IDE 原生工具（经 xd:// 设备承载） */
const IDE_DISCOVERABLE_TOOLS: ReadonlySet<string> = new Set(['debug']);

/** 原生 read 结果按 3000 行 / 50KB / 每行 512 字节收口。 */
function clampNativeReadProjection(text: string): string {
  if (text.includes('data:image/') || text.includes('file-data') || text.includes('"type":"image"')) {
    return text;
  }
  const lines = text.split('\n').map((line) => truncateLineBytes(line, READ_MAX_COLUMN_BYTES).text);
  const sliced = lines.length > READ_DEFAULT_LIMIT;
  const joined = lines.slice(0, READ_DEFAULT_LIMIT).join('\n');
  const limited = truncateMiddle(joined, {
    maxBytes: READ_OUTPUT_MAX_BYTES,
    maxLines: READ_DEFAULT_LIMIT,
  });
  if (!sliced && !limited.truncated) {
    return joined;
  }
  return `${limited.content}\n\n(read truncated to ${READ_DEFAULT_LIMIT} lines / ${Math.floor(READ_OUTPUT_MAX_BYTES / 1024)}KB; use offset/limit or narrow the range)`;
}

/** 原生 grep 结果按 50KB 字节 / 3000 行收口，超出时保留头尾并标注。 */
function clampNativeGrepProjection(text: string): string {
  const limited = truncateMiddle(text, {
    maxBytes: GREP_OUTPUT_MAX_BYTES,
    maxLines: READ_DEFAULT_LIMIT,
  });
  if (!limited.truncated) {
    return text;
  }
  return `${limited.content}\n\n(grep output truncated to ${Math.floor(GREP_OUTPUT_MAX_BYTES / 1024)}KB / ${READ_DEFAULT_LIMIT} lines; narrow the pattern or paths)`;
}

/** 原生 read 只在用途去重时共享；同一轮相同调用同走一个 worker 执行。 */
const nativeReadInFlight = new Map<string, Promise<string>>();

/** 取当前工具会话作用域的 read 环路 tracker（主轮/子代理/advisor 各自独立计数） */
function getReadLoopTracker(threadId: string | undefined) {
	return getReadLoopTrackerForScope(currentToolStateScopeKey(threadId));
}

/** IDE 侧 IDE 工具交互面（从 IdeInteractionContext 提取的最小结构） */
export interface IdeNativeToolInteraction {
  /** 轮次中止信号 */
  signal?: AbortSignal;
  /** 线程 id */
  threadId?: string;
  /** 子任务 id */
  agentId?: string;
  /** 目标 IDE 窗口 id（渲染细节事件投递用） */
  yunaWinId?: string;
}

/** IDE IDE 工具条目（aiTool 产物的最小使用面） */
export interface IdeNativeToolEntry {
  /** 工具描述（aiTool 声明为可选，构建时恒传入） */
  description?: unknown;
  /** 工具执行（模型入参 → 模型可见文本；options 携带 SDK 工具调用 id） */
  execute: (input: unknown, options?: { toolCallId?: string }) => Promise<unknown>;
  /** 显式分层档位（装配侧 declaredModes 收集源；缺省按名单兜底） */
  loadMode?: ToolLoadMode;
  /** 按需文档主题（xd://<tool>/<topic> 路由；read 暴露 sources/urls） */
  docTopics?: Record<string, string>;
}

/** 工具门决策（与 ideChatService.resolveToolGateDecision 返回形状一致） */
export interface IdeToolGateDecision {
  action: 'pass' | 'ask' | 'reject';
  reason?: string;
}

/** magic 编辑运行选项（存在即把 edit 工具切换为 magic 模式） */
export interface IdeMagicEditOptions {
  /** 辅助模型完成器（真实 provider；未配置时应抛出明确错误） */
  complete: MagicCompleter;
  /** 辅助模型名称（错误信息展示） */
  modelName: string;
  /** 辅助模型上下文窗口 */
  contextWindow?: number;
  /** magic 专用可写额外根 */
  writableExtraRoots?: string[];
  /** 逐文件审批（缺省时由 IDE 工具装配层接入现有审批卡；absolute 为受控路径） */
  approve?: (section: MagicSection, absolutePath: string) => Promise<boolean>;
  /** 语法校验覆盖 */
  parses?: (code: string, path: string) => Promise<boolean>;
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
    args: { path?: string; command?: string; cwd?: string },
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
  /** magic 编辑运行选项（存在即切换 edit 工具为 magic 模式；缺省保持上游行为） */
  magicEdit?: IdeMagicEditOptions;
  /** PTY 通道开关（native bash pty；显式 false 时拒绝） */
  ptyEnabled?: boolean;
  /** 持久服务开关（native bash name/ready；未显式开启时拒绝） */
  serviceEnabled?: boolean;
  /** 可写额外根（多根工作区参考项目根，referencesEditable 放行语义） */
  writableExtraRoots?: string[];
  /** 只读额外根（skill/command 资源根） */
  extraReadableRoots?: string[];
  /** 内部 URL 分流上下文（装配侧编译；缺省时 URL 分流不激活，走原文件管道） */
  urlSession?: IdeUrlSessionShape;
  /** 写/edit URL 分流开关（装配侧读取 agent.xdevTools 设置；仅门控变更类分流，读分流不受限） */
  urlDispatchEnabled?: boolean;
  /** 只读模式（plan/ask）：workspace 类别 URL 写拒绝（sandbox/device 放行） */
  urlReadonlyMode?: boolean;
  /** URL 写审批回调（注入 ideChatService 审批卡链；缺省时 write/exec 档拒绝） */
  requestUrlApproval?: IdeUrlWriteDispatchOptions['requestApproval'];
  /** 目标模型不支持图片输入：图片读取改为内容寻址描述（不内联原图） */
  imageTextOnly?: boolean;
  /** 图片描述生成器（纯文本模型读图用；缺省走本机图片转文字） */
  describeImage?: ImageDescribeFn;
}

/** 文件变更隐私根本地缓存：进程内惰性构建一次 */
let cachedFileChangePrivacy: ReturnType<typeof getFileChangePrivacy> | undefined;

/** 取文件变更隐私根（惰性构建后复用） */
function fileChangePrivacyRoots(): ReturnType<typeof getFileChangePrivacy> {
  if (!cachedFileChangePrivacy) {
    cachedFileChangePrivacy = getFileChangePrivacy();
  }
  return cachedFileChangePrivacy;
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

/**
 * magic 载荷自带逐文件审批与工作区校验，主进程顶层不按单一路径提取/改写，
 * 避免多文件段落只处理首段造成审批或快照语义错位。
 */
const MAIN_EDIT_INPUT_PATH_OPTIONS: EditInputPathOptions = { allowMagic: false };

/**
 * 从 edit 参数提取路径候选：path 字段优先；input 形态经共享核心解析首个文件头。
 * @param params edit 工具原始参数
 * @returns 路径候选；无法识别返回 undefined
 */
function extractPathCandidate(params: Record<string, unknown>): string | undefined {
  const direct = extractMainPath(params);
  if (direct) return direct;
  const input = params.input;
  if (typeof input !== 'string') return undefined;
  const parsed = extractEditInputPath(input, MAIN_EDIT_INPUT_PATH_OPTIONS);
  return parsed ? parsed : undefined;
}

/**
 * 以真实落盘路径重写 edit 参数（path 字段 / 首个 input 文件头按方言替换）。
 * @param params 原始 edit 参数
 * @param located 路由解析出的真实路径
 * @returns 重写后的新参数对象
 */
function rewriteEditPathCandidate(params: Record<string, unknown>, located: string): Record<string, unknown> {
  if (extractMainPath(params)) {
    return { ...params, path: located };
  }
  const input = params.input;
  if (typeof input === 'string') {
    const rewritten = rewriteEditInputPath(input, located, MAIN_EDIT_INPUT_PATH_OPTIONS);
    if (rewritten !== input) {
      return { ...params, input: rewritten };
    }
  }
  return { ...params, path: located };
}

/**
 * 将 read 的 `rev` 参数翻译为 `git://show/<rev>:<path>` 路径。
 * 仅对相对、非内部 URL 路径生效；尾部读选择器留在 URL 末尾由路由剥离。
 * @param pathValue 原始 path 参数
 * @param rev Git 修订标识
 * @returns 翻译后的路径；不适用时 undefined
 */
export function translateReadRevPath(pathValue: string, rev: string): string | undefined {
  if (!rev || !pathValue) return undefined;
  if (pathValue.includes('://') || path.isAbsolute(pathValue)) return undefined;
  return `git://show/${rev}:${pathValue}`;
}

/** IDE 结果转模型可见文本（content[].text 拼接；isError 结果原样返回错误文本） */
function ideToolResultToText(result: unknown): string {
  const shaped = result as { content?: Array<{ text?: string }> } | null;
  return (shaped?.content ?? [])
    .map((block) => block.text ?? '')
    .filter((part) => part !== '')
    .join('\n');
}

/** 默认 edit 的补丁输入提示：明确整体补丁、单文件边界与审阅写入语义 */
const EDIT_PATCH_DESCRIPTION_HINT =
  'Patch input is supported directly in input: pass one complete unified diff (`--- a/path`, `+++ b/path`, `@@ -... +... @@`) or one Codex patch (`*** Begin Patch`, `*** Update File: path`, hunks, `*** End Patch`). Send exactly one file per call. The patch path selects the target, and the host applies it as one reviewed operation with version protection, a pre-write snapshot, and atomic publication. Use this for patch requests instead of manual line edits or shell `patch` / `git apply`.';

/** edit 结果附真实 unified diff 的围栏语言（渲染层按此标记提取 diff 展示修改卡） */
const EDIT_RESULT_DIFF_FENCE_LANG = 'yuna-edit-diff';

/** edit 附 diff 的单文件长度上限（超大 diff 截断，防上下文膨胀；渲染预览无需完整原文） */
const EDIT_RESULT_DIFF_MAX_CHARS = 16_000;

/**
 * 从 edit 工具 worker 结果提取真实 unified diff（details.diff，单文件时聚合值）。
 * worker 的 EditToolDetails 含 diff/perFileResults[].diff；缺失或非字符串返回 null。
 */
function extractEditResultDiffFromOutput(result: unknown): string | null {
  const shaped = result as
    | {
        details?: {
          diff?: unknown;
          perFileResults?: Array<{ diff?: unknown }>;
        };
      }
    | null;
  const details = shaped?.details;
  if (typeof details?.diff === 'string' && details.diff.trim()) {
    return details.diff;
  }
  const perFile = details?.perFileResults ?? [];
  const joined = perFile
    .map((file) => (typeof file.diff === 'string' ? file.diff : ''))
    .filter((diff) => diff.trim())
    .join('\n');
  return joined.trim() ? joined : null;
}

/**
 * edit 成功回执附加真实 diff 围栏（```yuna-edit-diff）：
 * 模型可读的正文保持原样，diff 仅附在尾部供渲染层提取展示修改卡；
 * 超长 diff 截断（尾部标注截断）；无 diff（异常/聚合为空）时返回原文本。
 */
function appendEditResultDiff(text: string, result: unknown): string {
  const rawDiff = extractEditResultDiffFromOutput(result);
  if (!rawDiff) {
    return text;
  }
  const diff =
    rawDiff.length > EDIT_RESULT_DIFF_MAX_CHARS
      ? `${rawDiff.slice(0, EDIT_RESULT_DIFF_MAX_CHARS)}\n... (diff truncated)`
      : rawDiff;
  return `${text}\n\`\`\`${EDIT_RESULT_DIFF_FENCE_LANG}\n${diff}\n\`\`\``;
}

/**
 * 从 edit 结果提取结构化 errorKind（缺失返回 undefined）。
 * @param result worker 结果
 * @returns 错误类型标识
 */
function extractEditErrorKind(result: unknown): string | undefined {
  const shaped = result as { details?: { errorKind?: unknown } } | null;
  const kind = shaped?.details?.errorKind;
  return typeof kind === 'string' && kind.trim() ? kind.trim() : undefined;
}

/**
 * edit 失败回执补充结构化错误码与恢复提示（成功路径不调用）。
 * @param text 原始错误文本
 * @param result worker 结果
 * @returns 补充后的错误文本
 */
function appendEditErrorHints(text: string, result: unknown): string {
  const kind = extractEditErrorKind(result);
  let next = text;
  if (kind && !next.includes(`[errorKind: ${kind}]`)) {
    next += `\n[errorKind: ${kind}]`;
  }
  // info hashline 失败可重试上下文：按错误分类或正文关键词补一行自包含的恢复指引
  const failureHints = buildHashlineEditFailureHints(next);
  for (const hint of failureHints) {
    next += `\n${hint}`;
  }
  // info 兜底：未命中具体分类时保留通用的“先读再改”指引（不重复追加）
  if (failureHints.length === 0 && /never displayed|anchors to lines/i.test(next) && !/Hint: read the target/i.test(next)) {
    next +=
      '\nHint: read the target lines (or read with :raw) before editing. Gap paste (PUT <N @name / PUT >N @name) only requires the anchor line; range/block paste requires every target line to have been displayed.';
  }
  return next;
}

/** 图片文件入参剥查询串（`a.png?q=x` → `a.png`；read 图片目标统一按真实路径判定） */
function stripImagePathQuery(value: string): string {
  const cut = value.search(/[?#]/);
  return cut >= 0 ? value.slice(0, cut) : value;
}

/** hashline 快照头（read 输出首行 `[path#hash]`；path 被模型带成该形态时剥内层） */
const HASHLINE_PATH_PREFIX_PATTERN = /^\s*\[([^\][\n#]+)#[^\][\n]+\]/;

/**
 * 剥离 path 参数上的 hashline 展示前缀（`[path#hash]` → 内层 path）。
 * 仅内层确为内部 URL 时剥离（普通本地文件路径零影响）。
 * @param value path 参数原串
 * @returns 剥离后的路径/URL；无前缀或内层非 URL 时原样返回
 */
export function unwrapHashlineDisplayPath(value: string): string {
  if (isIdeUrlTarget(value)) return value;
  const wrapped = HASHLINE_PATH_PREFIX_PATTERN.exec(value)?.[1]?.trim();
  if (wrapped && isIdeUrlTarget(wrapped)) return wrapped;
  return value;
}

/** 从 IDE 参数提取主路径字段（read/write 用 path；带 hashline 展示前缀时剥内层防 URL 分流被绕过） */
function extractMainPath(params: Record<string, unknown>): string | undefined {
  const value = params.path;
  return typeof value === 'string' && value !== '' ? unwrapHashlineDisplayPath(value) : undefined;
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
  ast_edit: 'edit_file',
  bash: 'run_command',
};

/**
 * debug（DAP）审批载荷调试摘要：action + 关键参数（program/adapter/file:line/expression/pid）。
 * 纯空格分隔 token 形态（无括号修饰），与「始终允许」落库的 ruleContent 同构。
 * @param params 工具调用参数
 */
function debugApprovalSummary(params: Record<string, unknown>): string {
  const action = typeof params.action === 'string' ? params.action : 'unknown';
  const parts: string[] = [action];
  if (typeof params.program === 'string' && params.program !== '') {
    parts.push(String(params.program));
    if (typeof params.adapter === 'string' && params.adapter !== '') {
      parts.push(String(params.adapter));
    }
  } else if (typeof params.file === 'string' && params.file !== '') {
    parts.push(
      typeof params.line === 'number' ? `${params.file}:${params.line}` : String(params.file),
    );
  } else if (typeof params.expression === 'string' && params.expression !== '') {
    parts.push(String(params.expression));
  } else if (typeof params.pid === 'number') {
    parts.push(`pid:${params.pid}`);
  }
  return parts.join(' ');
}

/** grep/glob 的 URL 作用域匹配器构建（与自建工具语义一致：grep 内容正则 / glob 路径通配）
 *  模式非法（正则编译失败）时返回 null 走原管道，由原管道给出自己的诊断
 *  @param toolName 工具名（grep / glob）
 *  @param params 工具调用入参（pattern 必备；grep 可带 case 开关）
 *  @returns 匹配器；模式非法 null
 */
function buildInternalUrlScopeMatcher(
  toolName: string,
  params: Record<string, unknown>,
): ((url: string, content: string) => boolean) | null {
  const pattern = typeof params.pattern === 'string' ? params.pattern : '';
  if (toolName === 'grep') {
    // info grep 语义：内容正则（case 缺省敏感，与自建工具一致）
    try {
      const re = new RegExp(pattern, params.case === false ? 'i' : '');
      return (_url, content) => re.test(content);
    } catch {
      return null;
    }
  }
  // info glob 语义：路径通配转正则（** 跨目录 / * 单段 / ? 单字符），编译失败回退包含判定
  const escaped = pattern
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*\*/g, '⟪GLOBSTAR⟫')
    .replace(/\*/g, '[^/]*')
    .replace(/\?/g, '.')
    .replace(/⟪GLOBSTAR⟫/g, '.*');
  let globRe: RegExp | null;
  try {
    globRe = new RegExp(`^${escaped}$`, 'i');
  } catch {
    globRe = null;
  }
  return (url) => (globRe !== null && globRe.test(url)) || url.includes(pattern);
}

/** magic 模式 edit 工具参数 schema（仅 input：逐文件段落） */
const MAGIC_EDIT_PARAMETERS: Record<string, unknown> = {
  type: 'object',
  properties: {
    input: {
      type: 'string',
      description: 'One section per file: the file, then the changes to it in words.',
    },
  },
  required: ['input'],
  additionalProperties: false,
};

/** magic 模式 edit 工具描述 */
const MAGIC_EDIT_DESCRIPTION =
  'Edit one or more files from a described change. Put one `# path` section per file followed by the changes in words; an auxiliary model applies each section through a bounded draft tool loop and commits atomically per file.';

/**
 * 构造 magic 逐文件审批器：复用现有写类权限门与审批卡，仅在有交互 UI 时启用。
 * @param options IDE 工具构建选项
 * @returns 逐文件审批函数（无交互时缺省）
 */
function createMagicEditApprover(
  options: IdeNativeToolOptions,
): ((section: MagicSection, absolutePath: string) => Promise<boolean>) | undefined {
  const interaction = options.interaction;
  const resolveGate = options.resolveGate;
  if (interaction === undefined || resolveGate === undefined) {
    return undefined;
  }
  const interactionContext = interaction as IdeInteractionContext;
  const approve = createMagicSectionApprover({
    resolveGate: (toolName, args) => resolveGate(interactionContext, toolName, args),
    waitApproval: async (request) =>
      await options.waitApproval({
        threadId: interaction.threadId ?? options.threadId ?? '',
        signal: interaction.signal ?? NEVER_ABORTED_SIGNAL,
        emit: options.emitApproval,
        toolName: request.toolName,
        path: request.path,
        detail: request.detail,
        args: request.args,
      }),
    approvalKeyForPath: approvalKeyForFilePath,
    consumeResume: () => options.consumeResume?.(interactionContext),
    onReject: () => interactionContext.notifyUserRejection?.(),
  });
  return async (section, absolutePath) =>
    await approve({
      section,
      absolutePath,
      relativePath: toRelativePath(absolutePath, options.workspaceRoot),
    });
}

/**
 * 探测 worker 引擎版本（原生 magic 能力判定输入）。
 * @param options IDE 工具构建选项
 * @returns 版本或探测失败原因
 */
async function probeMagicWorkerEngine(
  options: IdeNativeToolOptions,
): Promise<{ engineVersion?: string; probeError?: string }> {
  try {
    const client = options.client ?? getIdeToolWorkerClient();
    const version = await client.getEngineVersion();
    return version.trim() !== '' ? { engineVersion: version } : {};
  } catch (error) {
    return { probeError: error instanceof Error ? error.message : String(error) };
  }
}

/**
 * 执行 magic 编辑并整理为与 worker edit 结果兼容的形状。
 * @param input 模型载荷
 * @param magic magic 运行选项
 * @param options IDE 工具构建选项
 * @param nativeRunner worker 原生 magic 入口（缺省仅本地完成器）
 * @returns worker 形状结果（content/details/isError）
 */
async function executeMagicEdit(
  input: string,
  magic: IdeMagicEditOptions,
  options: IdeNativeToolOptions,
  nativeRunner?: MagicNativeRunner,
): Promise<unknown> {
  if (input.trim() === '') {
    return {
      content: [
        {
          type: 'text',
          text: 'error: magic edit needs at least one `# path` section with the described change.',
        },
      ],
      details: { diff: '', perFileResults: [] },
      isError: true,
    };
  }
  try {
    const workerProbe = nativeRunner !== undefined ? await probeMagicWorkerEngine(options) : {};
    const approve = magic.approve ?? createMagicEditApprover(options);
    const result = await runMagicEditPayload(input, {
      workspaceRoot: options.workspaceRoot,
      complete: magic.complete,
      modelName: magic.modelName,
      ...(magic.contextWindow !== undefined ? { contextWindow: magic.contextWindow } : {}),
      ...(options.interaction?.signal !== undefined ? { signal: options.interaction.signal } : {}),
      ...(approve !== undefined ? { approve } : {}),
      ...(magic.parses !== undefined ? { parses: magic.parses } : {}),
      ...(nativeRunner !== undefined
        ? { worker: { ...workerProbe, runNative: nativeRunner } }
        : {}),
      writableExtraRoots: [
        ...(magic.writableExtraRoots ?? []),
        ...(options.writableExtraRoots ?? []),
      ],
    });
    return {
      content: result.content,
      details: result.details,
      ...(result.isError ? { isError: true } : {}),
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      content: [{ type: 'text', text: `error: ${message}` }],
      details: {
        diff: '',
        perFileResults: [{ path: '', diff: '', isError: true, errorText: message }],
      },
      isError: true,
    };
  }
}

/** 构建单个 IDE 工具的 IDE aiTool 包装 */
function buildIdeNativeTool(
  proxyTool: AnyAgentTool,
  options: IdeNativeToolOptions,
  inventory: { scopeKey: string; findVisible: boolean },
): IdeNativeToolEntry {
  // info 写类 + 命令执行类（bash）：走审批门；其余只读工具走只读白名单
  const isMutating =
    proxyTool.name === 'write' ||
    proxyTool.name === 'edit' ||
    proxyTool.name === 'ast_edit' ||
    proxyTool.name === 'bash';
  const workspaceHint = ` Workspace root: ${options.workspaceRoot.replace(/\\/g, '/')}. Relative paths resolve inside it.`;
  // info 设置面板 tool.ide* 覆盖优先：命中用户覆盖时以覆盖文本替换描述，
  // info 未覆盖时保留 describe 分档动态值（getter 每次求值），避免静态默认覆盖模型适配变体
  const overrideKey = IDE_TOOL_PROMPT_KEY[proxyTool.name];
  // info magic 模式：edit 工具切换为逐文件段落输入，参数与描述由本地提供
  const magic = proxyTool.name === 'edit' ? options.magicEdit : undefined;
  const baseDescription = magic
    ? MAGIC_EDIT_DESCRIPTION
    : (overrideKey ? catalogPromptOverride(overrideKey) : null) ?? proxyTool.description;
  const parameters = magic ? MAGIC_EDIT_PARAMETERS : proxyTool.parameters;
  // info grep 的 find 提示按冻结清单决定，find 不可见时不再硬编码误导
  const findHint = proxyTool.name === 'grep' && inventory.findVisible ? `\n\n${GREP_FIND_HINT}` : '';
  const editPatchHint = proxyTool.name === 'edit' && !magic ? `\n\n${EDIT_PATCH_DESCRIPTION_HINT}` : '';
  const description = freezeToolDescription(
    inventory.scopeKey,
    proxyTool.name,
    `${baseDescription}${findHint}${editPatchHint}${workspaceHint}`,
  );
  return aiTool({
    description,
    inputSchema: resolveToolInputSchema(parameters) as Parameters<
      typeof aiTool
    >[0]['inputSchema'],
    // info 结果输出归一：read 的多模态 content 块原样下发，禁止 SDK 默认 json 包装把图片 base64 写入工具正文
    toModelOutput: ({ output }) => resolveToolResultModelOutput(output),
    execute: async (
      rawParams: Record<string, unknown>,
      sdkOptions?: { toolCallId?: string },
    ) => {
      // info 编辑日志身份：主代理统一 main，子代理使用任务 id 且父代理为 main
      const journalAgent = options.interaction?.agentId ?? 'main';
      const journalParent = options.interaction?.agentId ? 'main' : undefined;
      // info jsonSchema() 包装产生 lazy 结构，模型入参经 validate 归一（失败时按原样使用）
      // info 路径候选含 edit hashline input 首行快照头（防 hashline 形态绕过白名单）
      // info params/rawPath 可重绑定：edit 的 file-backed URL 目标解析为真实路径后重写走原管道
      let params = rawParams;
      let rawPath = extractPathCandidate(params);
      // info 默认 edit 补丁识别：整份 unified diff / Codex patch 走本地版本保护文件操作链
      const patchEdit = proxyTool.name === 'edit' && !magic && typeof params.input === 'string'
        ? inspectEditPatchInput(params.input)
        : null;
      // info 补丁头优先作为目标路径参与白名单、审批与快照绑定
      if (patchEdit?.targetPath !== undefined) {
        rawPath = patchEdit.targetPath;
      }
      // info 混合目标列表的 URL 检索段（grep 本地结果前置合并）
      let urlSectionPrefix = '';
      // info URL 检索段与本地结果的合并
      const withUrlSection = (value: string): string =>
        urlSectionPrefix ? `${urlSectionPrefix}\n\n${value}` : value;
      // info read rev 兼容：修订读取改写为 git://show/<rev>:<path>（URL 分流可用时），并去掉 rev 参数
      if (
        proxyTool.name === 'read' &&
        options.urlSession &&
        typeof params.rev === 'string' &&
        typeof params.path === 'string'
      ) {
        const translated = translateReadRevPath(params.path, params.rev.trim());
        if (translated) {
          const next = { ...params };
          delete next.rev;
          next.path = translated;
          params = next;
          rawPath = translated;
        }
      }
      // info native bash 能力开关：与 run_command 同口径设置，关闭时显式拒绝（不静默忽略）
      if (proxyTool.name === 'bash') {
        const bashParams = params as {
          pty?: unknown;
          name?: unknown;
          ready?: unknown;
        };
        if (bashParams.pty === true && options.ptyEnabled === false) {
          return 'error: pty 通道能力未启用（设置项 agent.ptyChannelEnabled 已关闭）。';
        }
        if (
          (bashParams.name !== undefined || bashParams.ready !== undefined) &&
          options.serviceEnabled !== true
        ) {
          return 'error: 持久服务通道能力未启用（设置项 agent.serviceChannelEnabled 已关闭）。';
        }
      }
      // info read 的 JSON 查询形态：必须在剥离视觉问法参数前本地求值，
      // info 否则 `?q=` 会被当成图片问法剥掉后读回整份文件
      if (
        proxyTool.name === 'read' &&
        rawPath &&
        !rawPath.includes('://') &&
        isJsonQueryPath(rawPath)
      ) {
        const request = resolveJsonReadRequest(rawPath);
        if (request) {
          const jsonAbs = path.isAbsolute(request.jsonPath)
            ? request.jsonPath
            : path.resolve(options.workspaceRoot, request.jsonPath);
          if (!isPathAllowedRead(jsonAbs, options.workspaceRoot, options.extraReadableRoots)) {
            return `error: path is outside the workspace (${toRelativePath(request.jsonPath, options.workspaceRoot)})`;
          }
          try {
            const stat = await fs.stat(jsonAbs);
            if (stat.isFile() && stat.size <= 2 * 1024 * 1024) {
              const text = await fs.readFile(jsonAbs, 'utf8');
              if (isJsonLikeName(jsonAbs) || opensLikeJson(text)) {
                const rendered = renderJsonQueryRead({
                  text,
                  filePath: request.jsonPath,
                  request,
                });
                return rendered.error ?? rendered.text;
              }
            }
          } catch {
            // info 读取失败/非 JSON 目标：保持原管道（worker 给出自己的诊断）
          }
        }
      }
      // info read 图片路径分流：声明 imageQuestion 的 scheme（local://、attachment://）与
      // info 普通文件路径剥离 `?q=` 视觉问答参数（剥离后路径接管后续分流）
      if (proxyTool.name === 'read' && rawPath) {
        const split = splitImageQuestionTarget(rawPath, (scheme) =>
          IdeUrlRouter.instance().specs().get(scheme)?.imageQuestion === true,
        );
        if (split.path !== rawPath) {
          params = { ...params, path: split.path };
          rawPath = split.path;
        }
      }
      // info `<file>:conflict://N` 误拼前缀归一（read/write/edit 的 URL 识别入口）：
      // info 剥前缀还原裸 conflict://N 再进后续分流，附剥离说明供模型自修复
      let conflictPrefixNote: string | undefined;
      if (
        (proxyTool.name === 'read' || proxyTool.name === 'write' || proxyTool.name === 'edit') &&
        rawPath &&
        rawPath.includes('conflict://')
      ) {
        const recovered = recoverConflictUriPrefix(rawPath);
        if (recovered.path !== rawPath) {
          conflictPrefixNote = recovered.note;
          params = rewriteEditPathCandidate(params, recovered.path);
          rawPath = recovered.path;
        }
      }
      // info 前缀归一说明附加（成功结果尾部提示；未发生归一时原样返回）
      const withConflictPrefixNote = (text: string): string =>
        conflictPrefixNote !== undefined ? `${text}\n${conflictPrefixNote}` : text;
      // info `:conflicts` 读选择器（本地文件前置拦截：整文件扫描 + 紧凑冲突索引；URL 目标不适用）
      if (proxyTool.name === 'read' && rawPath && !isIdeUrlTarget(rawPath)) {
        const { filePath, conflicts } = splitConflictsSelector(rawPath);
        if (conflicts) {
          const conflictsAbs = path.isAbsolute(filePath)
            ? filePath
            : path.resolve(options.workspaceRoot, filePath);
          return await readConflictsSelector(
            options.threadId ?? '',
            conflictsAbs,
            toRelativePath(filePath, options.workspaceRoot),
          );
        }
      }
      // info grep/glob 的 URL 作用域搜索：path 为内部 URL（ide:// / skill:// 等）时
      // info 经 enumerate 展开通配/正则匹配（与自建工具语义一致；非 URL 或 scheme
      // info 不可枚举时返回 null 走原管道，原管道给出自己的诊断）
      if (
        (proxyTool.name === 'grep' || proxyTool.name === 'glob') &&
        rawPath &&
        isIdeUrlTarget(rawPath) &&
        options.urlSession
      ) {
        const matcher = buildInternalUrlScopeMatcher(proxyTool.name, params);
        if (matcher !== null) {
          const session = options.urlSession;
          // info grep 目标列表可能混合内部 URL 与本地路径：逐个 URL 检索后把本地目标交回 worker
          const grepTargets = proxyTool.name === 'grep' ? splitGrepTargetList(rawPath) : null;
          const urlTargets = grepTargets
            ? grepTargets
                .filter((target) => target.kind === 'internal-url')
                .map((target) => target.value)
            : [rawPath];
          const localTargets = grepTargets
            ? grepTargets
                .filter((target) => target.kind === 'local-path')
                .map((target) => target.value)
            : [];
          const urlSections: string[] = [];
          const unresolvedUrlTargets: string[] = [];
          // info 查询描述透传：远端 scheme 据此走单条 rg/find exec（无模式时回退 enumerate）
          const searchPattern = typeof params.pattern === 'string' ? params.pattern : '';
          const searchQuery =
            searchPattern.length === 0
              ? undefined
              : proxyTool.name === 'grep'
                ? {
                    kind: 'grep' as const,
                    pattern: searchPattern,
                    caseSensitive: params.case !== false,
                  }
                : { kind: 'glob' as const, pattern: searchPattern };
          for (const target of urlTargets) {
            const urlScope = await searchInternalUrlScope(target, matcher, {
              cwd: session.workspaceRoot,
              ...(session.threadId !== undefined ? { sessionId: session.threadId } : {}),
              ...(searchQuery ? { searchQuery } : {}),
            });
            if (urlScope === null) {
              unresolvedUrlTargets.push(target);
            } else {
              urlSections.push(urlScope);
            }
          }
          // info 全部目标均为可枚举内部 URL：直接返回 URL 检索结果
          if (localTargets.length === 0 && unresolvedUrlTargets.length === 0) {
            return urlSections.join('\n\n');
          }
          // info 混合目标：URL 段前置，本地目标（含不可枚举回退）交回 worker 原管道
          urlSectionPrefix = urlSections.join('\n\n');
          const localPathInput = [...localTargets, ...unresolvedUrlTargets].join(';');
          params = { ...params, path: localPathInput };
          rawPath = localPathInput;
        }
      }
      // info 内部 URL 分流（xd:// 设备 / skill:// / local:// 等）：仅 URL 形态目标，
      // 白名单校验之前承接（URL 命名空间与本地文件路径隔离；非 URL 返回 null 走原管道；
      // 读分流恒可用，写/edit 分流随 urlDispatchEnabled 门控）
      if (rawPath && isIdeUrlTarget(rawPath) && options.urlSession) {
        const session = options.urlSession;
        // info edit 的 file-backed URL 目标：解析为落盘路径后重写参数走原 edit 管道
        // info （仅 fileWritable scheme 可编辑；handler 写/只读 scheme 报模型可读拒绝；
        // info edit 属变更类：随写分流开关门控）
        if (proxyTool.name === 'edit' && options.urlDispatchEnabled === true) {
          const resolution = await resolveInternalUrlEditTarget(rawPath, {
            cwd: session.workspaceRoot,
            sessionId: session.threadId,
            skills: session.skills,
            rules: session.rules,
            session: { threadId: session.threadId, xdevState: session.xdevSessionState },
          });
          if (resolution.error !== null) return resolution.error;
          if (resolution.path !== null) {
            // info 以真实路径重写参数（path 字段 / hashline 快照头）后落到原 edit 执行管道
            // info （审批门/防过期编辑门/快照/触碰链路全保留）
            params = rewriteEditPathCandidate(params, resolution.path);
            rawPath = resolution.path;
          }
        }
        // info 暂存预览决议：xd://resolve / xd://reject 直达 worker 队列，应用 ast_edit 等预览
        if (proxyTool.name === 'write') {
          const resolveDevice = /^xd:\/\/(resolve|reject)\/?$/i.exec(rawPath.trim());
          if (resolveDevice) {
            try {
              const result = await (options.client ?? getIdeToolWorkerClient()).resolvePending({
                sessionKey: session.threadId ?? options.threadId ?? 'IDE-shared',
                cwd: session.workspaceRoot ?? options.workspaceRoot,
                action: resolveDevice[1].toLowerCase() === 'resolve' ? 'apply' : 'discard',
                reason: typeof params.content === 'string' ? params.content : '',
              });
              const text = ideToolResultToText(result);
              return text || `ok: ${resolveDevice[1].toLowerCase() === 'resolve' ? 'applied' : 'discarded'} pending preview`;
            } catch (error) {
              return `error: ${error instanceof Error ? error.message : String(error)}`;
            }
          }
        }
        // info 会话身份字段穿线（signal/线程/技能/规则/附件/local 根映射）
        if (proxyTool.name === 'write') {
          const urlResult = await executeInternalUrlWriteContent(
            rawPath,
            typeof params.content === 'string' ? params.content : '',
            {
              enabled: options.urlDispatchEnabled === true,
              context: {
                cwd: session.workspaceRoot,
                sessionId: session.threadId,
                sessionFile: session.sessionFile,
                skills: session.skills,
                rules: session.rules,
                attachments: session.attachments,
                localProtocolOptions: session.localProtocolOptions,
                settingsApproval: session.settingsApproval,
                alwaysAllow: session.alwaysAllow,
                taskDepth: session.taskDepth,
              },
              writeContext: {
                signal: options.interaction?.signal ?? session.signal,
                session: { threadId: session.threadId, xdevState: session.xdevSessionState },
                toolCall: { id: `ide-url-write-${proxyTool.name}`, context: {} },
                // info 设置写门字段（cfg:// handler 从写上下文读取）
                settingsApproval: session.settingsApproval,
                alwaysAllow: session.alwaysAllow,
                taskDepth: session.taskDepth,
              },
              readonlyMode: options.urlReadonlyMode === true,
              requestApproval: options.requestUrlApproval,
            },
          );
          if (urlResult !== null) {
            // info 文本块用于写入标记解析与纯文本输出
            const urlText = urlResult.content
              .map((block) => (block.type === 'text' ? block.text : ''))
              .filter(Boolean)
              .join('\n');
            // info via=file 写标记：拿落盘路径走文件写管道（保持写前快照/触碰/seen 链路）
            const fileWriteTarget = parseIdeUrlFileWriteTarget(urlText);
            if (fileWriteTarget) {
              await fs.writeFile(fileWriteTarget, typeof params.content === 'string' ? params.content : '', 'utf8');
              return withConflictPrefixNote(
                `Successfully wrote ${Buffer.byteLength(String(params.content ?? ''), 'utf-8')} bytes to ${fileWriteTarget}`,
              );
            }
            // info 图片块透传：截图类设备经 xd:// 写入也能把图片内容块直接交给模型
            const images = urlResult.content.filter(
              (block): block is { type: 'image'; data: string; mimeType?: string } => block.type === 'image',
            );
            if (images.length > 0) {
              return {
                type: 'content',
                value: [
                  ...(urlText.length > 0 ? [{ type: 'text', text: urlText }] : []),
                  ...images.map((image) => ({
                    type: 'file-data',
                    data: image.data,
                    mediaType: image.mimeType ?? 'image/png',
                  })),
                ],
              };
            }
            return withConflictPrefixNote(urlResult.isError ? `error: ${urlText}` : urlText);
          }
        } else {
          // info 读分流不设开关门（skill:// 等读协议始终可路由；技能数据源走进程级注册兜底）
          const urlResult = await executeInternalUrlRead(rawPath, {
            context: {
              cwd: session.workspaceRoot,
              sessionId: session.threadId,
              sessionFile: session.sessionFile,
              signal: options.interaction?.signal ?? session.signal,
              skills: session.skills,
              rules: session.rules,
              attachments: session.attachments,
              localProtocolOptions: session.localProtocolOptions,
              settingsApproval: session.settingsApproval,
              alwaysAllow: session.alwaysAllow,
              taskDepth: session.taskDepth,
              // info history://current/* 数据源与实验门禁：装配侧注入，缺失会把已开启能力误判为关闭
              getSessionBranch: session.getSessionBranch,
              experimentalContextManagement: session.experimentalContextManagement,
              // info 只读聚焦会话：源工件目录穿线（受限作用域）
              ...(session.seanceSourceArtifactsDir
                ? { seanceSourceArtifactsDir: session.seanceSourceArtifactsDir }
                : {}),
              // info 会话绑定（xd:// 设备状态等会话资源读路径必需）
              session: {
                threadId: session.threadId,
                xdevState: session.xdevSessionState,
                // info help:// 文档主题解析（不依赖 xd 设备是否启用）
                getToolDocTopics: (name) => session.toolDocTopics?.[name],
              },
            },
          });
          if (urlResult !== null) {
            // info URL 图片目标：超限回退文本原样透出；上限内回注 ?q= 问法指引（内容经文本管道，不内联原图）
            if (proxyTool.name === 'read' && isViewableImageExtension(rawPath)) {
              if (urlResult.includes(IMAGE_OVERSIZE_TEXT_MARKER)) {
                return withConflictPrefixNote(urlResult);
              }
              return withConflictPrefixNote(`${urlResult}\n${formatImageQuestionGuidance(rawPath)}`);
            }
            return withConflictPrefixNote(urlResult);
          }
        }
      }
      // info file:// URI 归一为本地路径参与判定（传给 worker 的 params 保持原样，维持 IDE 原生行为）
      let guardPath =
        rawPath && /^file:\/\//i.test(rawPath) ? fileUriToLocalPath(rawPath) : rawPath;
      // info read 媒体目标（PDF 文本 / 归档清单 / 归档成员）：本地路径由本地层解析，
      // info 归档成员后缀先剥离再参与白名单校验与路径换算，避免把 `:member` 当成文件名
      let mediaTargetPath: string | null = null;
      if (proxyTool.name === 'read' && guardPath && !isIdeUrlTarget(guardPath)) {
        const mediaTarget = parseMediaReadTarget(guardPath);
        if (mediaTarget) {
          mediaTargetPath = guardPath;
          params = { ...params, path: mediaTarget.filePath };
          rawPath = mediaTarget.filePath;
          guardPath = mediaTarget.filePath;
        }
      }
      // info 本地绝对路径统一换算（白名单校验 / 防过期编辑门 / seen 登记共用）
      const abs =
        guardPath && !isNonLocalPath(guardPath)
          ? path.isAbsolute(guardPath)
            ? guardPath
            : path.resolve(options.workspaceRoot, guardPath)
          : undefined;
      // info 默认 edit 补丁只允许落盘到工作区内的本地文件
      if (patchEdit !== null && patchEdit.error === undefined && abs === undefined) {
        return 'error: 默认 edit 的补丁输入仅支持工作区内的本地文件';
      }
      // info edit 多文件载荷全量白名单校验：防后续段落路径越界绕过工作区边界
      if (proxyTool.name === 'edit' && isMutating && typeof params.input === 'string') {
        for (const candidate of extractEditInputPaths(params.input, MAIN_EDIT_INPUT_PATH_OPTIONS)) {
          const localCandidate =
            candidate && /^file:\/\//i.test(candidate) ? fileUriToLocalPath(candidate) : candidate;
          if (!localCandidate || isNonLocalPath(localCandidate)) continue;
          const candidateAbs = path.isAbsolute(localCandidate)
            ? localCandidate
            : path.resolve(options.workspaceRoot, localCandidate);
          const inMainRoot = isPathInsideRoot(path.resolve(options.workspaceRoot), candidateAbs);
          const inExtraRoot = (options.writableExtraRoots ?? []).some(
            (root) => root && isPathInsideRoot(path.resolve(root), candidateAbs),
          );
          if (!inMainRoot && !inExtraRoot) {
            return withUrlSection(
              `error: path is outside the workspace (${toRelativePath(localCandidate, options.workspaceRoot)})`,
            );
          }
        }
      }
      // info 补丁契约错误在白名单检查后返回，优先拦出工作区的文件路径
      if (patchEdit?.error !== undefined) {
        return `error: ${patchEdit.error}`;
      }
      // info 只读工具白名单校验（write/edit 走可写白名单）
      if (abs && guardPath) {
        if (isMutating) {
          const inMainRoot = isPathInsideRoot(path.resolve(options.workspaceRoot), abs);
          const inExtraRoot = (options.writableExtraRoots ?? []).some(
            (root) => root && isPathInsideRoot(path.resolve(root), abs),
          );
          if (!inMainRoot && !inExtraRoot) {
            return withUrlSection(
              `error: path is outside the workspace (${toRelativePath(guardPath, options.workspaceRoot)})`,
            );
          }
        } else if (
          !isPathAllowedRead(abs, options.workspaceRoot, options.extraReadableRoots)
        ) {
          return withUrlSection(
            `error: path is outside the workspace (${toRelativePath(guardPath, options.workspaceRoot)})`,
          );
        }
      }
      // info 媒体目标读取（命中白名单后执行）：PDF 文本 / 归档清单 / 归档成员
      if (mediaTargetPath) {
        const mediaOut = await readMediaTarget({
          workspaceRoot: options.workspaceRoot,
          targetPath: mediaTargetPath,
        });
        if (mediaOut !== null) {
          if (typeof mediaOut === 'string') {
            return withUrlSection(withConflictPrefixNote(mediaOut));
          }
          // info 图像类媒体结果（如 PDF 页图）直接返回多模态 content，不走文本前缀管道
          return mediaOut;
        }
      }
      // info 本地图片目标（read 命中白名单后）：按文件头识别（不依赖扩展名），
      // info 位图直接内联、HEIF 经 ffmpeg 有界解码后内联、PDF 页图走媒体管道
      if (proxyTool.name === 'read' && guardPath) {
        // info 剥查询串（?q= 视觉问法形态）得到真实目标；仅本地文件路径内联（attachment/local 等文本管道走兜底指引）
        const imageTarget = stripImagePathQuery(guardPath);
        if (!isNonLocalPath(imageTarget)) {
          const imageAbs = path.isAbsolute(imageTarget)
            ? imageTarget
            : path.resolve(options.workspaceRoot, imageTarget);
          const displayPath = toRelativePath(imageTarget, options.workspaceRoot);
          try {
            const imageStat = await fs.stat(imageAbs);
            if (imageStat.isFile() && imageStat.size > 0) {
              // info 只读文件头 1KB 做格式嗅探（避免为判定格式读取整文件）
              const headerHandle = await fs.open(imageAbs, 'r');
              let header: Buffer;
              try {
                const headerBuffer = Buffer.alloc(1024);
                const { bytesRead } = await headerHandle.read(headerBuffer, 0, headerBuffer.length, 0);
                header = headerBuffer.subarray(0, bytesRead);
              } finally {
                await headerHandle.close();
              }
              const sniffed = sniffImageHeader(header);
              if (sniffed?.kind === 'raster') {
                // info 超限回退文本（沿用图片查看工具的大小约定）：不内联、不抛错
                if (imageStat.size > VIEW_IMAGE_MAX_BYTES) {
                  return withConflictPrefixNote(
                    buildImageOversizeTextFallback(displayPath, imageStat.size),
                  );
                }
                const buf = await fs.readFile(imageAbs);
                // info 解码探针：损坏/截断图片明确报错，不静默当成功
                const probe = await probeImageDecode({
                  bytes: buf,
                  declaredMimeType: sniffed.mimeType,
                });
                if (!probe.ok) {
                  return withConflictPrefixNote(
                    `error: 图片解码失败（${probe.kind}: ${probe.reason}）；文件可能损坏或截断，请重新导出后重试`,
                  );
                }
                // info 纯文本模型：改为内容寻址描述，未命中/失败时降级为指引文本
                if (options.imageTextOnly === true) {
                  return withConflictPrefixNote(
                    await renderTextOnlyImageRead({
                      filePath: imageAbs,
                      bytes: buf,
                      mimeType: probe.mimeType,
                      width: probe.width,
                      height: probe.height,
                      displayPath,
                      ...(options.describeImage ? { describe: options.describeImage } : {}),
                    }),
                  );
                }
                // info 结构化图片结果原样返回（文本前缀管道仅收 string，不适用于多模态 content）
                return buildImageToolResultContent(displayPath, buf.toString('base64'), {
                  sourceMediaType: sniffed.mimeType,
                  mediaPath: imageAbs,
                  displayTargets: [displayPath],
                });
              }
              if (sniffed?.kind === 'heif') {
                if (imageStat.size > VIEW_IMAGE_HEIF_MAX_SOURCE_BYTES) {
                  return withConflictPrefixNote(
                    buildImageOversizeTextFallback(displayPath, imageStat.size),
                  );
                }
                const decoded = await decodeHeifStillToJpeg({
                  filePath: imageAbs,
                  maxBytes: VIEW_IMAGE_MAX_BYTES,
                });
                if (!decoded.ok) {
                  return `error: ${decoded.message}`;
                }
                // info 解码结果同样走完整性探针（尺寸供内容寻址键与描述使用）
                const heifProbe = await probeImageDecode({
                  bytes: decoded.jpeg,
                });
                if (!heifProbe.ok) {
                  return `error: 图片解码失败（${heifProbe.kind}: ${heifProbe.reason}）；文件可能损坏或截断，请重新导出后重试`;
                }
                if (options.imageTextOnly === true) {
                  const heifBytes = await fs.readFile(imageAbs);
                  return withConflictPrefixNote(
                    await renderTextOnlyImageRead({
                      filePath: imageAbs,
                      bytes: heifBytes,
                      mimeType: sniffed.mimeType,
                      width: heifProbe.width,
                      height: heifProbe.height,
                      displayPath,
                      ...(options.describeImage ? { describe: options.describeImage } : {}),
                    }),
                  );
                }
                const pre = await preprocessImageForSend(decoded.jpeg);
                if (!pre.ok) {
                  return `error: 图片解码后整形失败（${pre.kind}: ${pre.detail}），请转换为 PNG/JPEG 后重试`;
                }
                return buildImageToolResultContent(displayPath, pre.buffer.toString('base64'), {
                  sourceMediaType: sniffed.mimeType,
                  displayMediaType: pre.mimeType,
                  mediaPath: imageAbs,
                  displayTargets: [displayPath],
                });
              }
              if (sniffed?.kind === 'pdf' && !imageTarget.toLowerCase().endsWith('.pdf')) {
                return (
                  `error: ${displayPath} 是 PDF 文档（按文件头识别）。` +
                  '请使用 read ' + `${displayPath} 读取文本，或用 ${displayPath}:page-N 读取指定页图像。`
                );
              }
            }
          } catch {
            // info stat/read 失败走原 worker 管道（错误语义由原管道统一给出）
          }
        }
      }
      const relPath = guardPath ? toRelativePath(guardPath, options.workspaceRoot) : '';
      // info 读投影回声守卫（write）：内容以读截断/列宽通知结尾时拒绝回写。
      // info 列宽投影无论长度一律拒绝；分页投影仅在短于现文件时拒绝（新建文件放行）。
      if (proxyTool.name === 'write' && abs && typeof params.content === 'string') {
        try {
          const targetStat = await fs.stat(abs);
          if (targetStat.isFile()) {
            let existingLength = targetStat.size;
            try {
              existingLength = (await fs.readFile(abs, 'utf8')).length;
            } catch {
              // info 读取失败时退化为字节长度上界（仍可拦截列宽投影与明显更短的投影）
            }
            const projectionGuard = guardWriteProjection(params.content, existingLength);
            if (projectionGuard.blocked) {
              return projectionGuard.reason;
            }
          }
        } catch {
          // info 目标不存在/不可 stat：交由 worker 新建文件路径处理
        }
      }
      // info 写类工具审批门：gate key 沿用 write_file/edit_file（权限规则存量兼容）
      // info magic 模式无单一目标路径，审批改由逐文件审批器承担，避免空路径审批卡
      if (isMutating && !magic && options.interaction && options.resolveGate) {
        // info 审批门 key 映射：edit→edit_file / write→write_file / bash→run_command（复用存量权限规则）
        const gateKey = IDE_TOOL_GATE_KEY[proxyTool.name] ?? 'write_file';
        // info bash：命令正文必须进入门（三档策略/命令内容规则/审批卡展示）；此前仅传 path 致 shell 策略被跳过
        const command = proxyTool.name === 'bash' ? String(params.command ?? '') : undefined;
        // info bash 自报工作目录同样进入受限目录判定（未携带时按会话工作区回落）
        const callCwd = typeof params.cwd === 'string' ? params.cwd : undefined;
        const gate = options.resolveGate(options.interaction as IdeInteractionContext, gateKey, {
          path: relPath,
          ...(command !== undefined ? { command } : {}),
          ...(callCwd !== undefined ? { cwd: callCwd } : {}),
        });
        // info CRITICAL 危险命令命中强制提权审批：权限规则放行也降级 ask，由用户在审批卡兜底
        const criticalReason = command !== undefined ? detectCriticalShellCommand(command) : null;
        const effectiveGate =
          criticalReason && gate.action === 'pass'
            ? { action: 'ask' as const, reason: `危险命令（${criticalReason}）需要用户确认` }
            : gate;
        // info 文件目标审批详情分流：目录目标附一层清单（目录授权将放行什么），文件目标不附（路径展示已足够）
        const approvalFolderDetail =
          command === undefined && abs !== undefined
            ? await describeApprovalFolderTargetDetail(abs)
            : undefined;
        const approved =
          effectiveGate.action !== 'ask'
            ? effectiveGate.action === 'pass'
            : (options.consumeResume?.(options.interaction as IdeInteractionContext) ??
              (await options.waitApproval({
                threadId: options.interaction.threadId ?? options.threadId ?? '',
                signal: options.interaction.signal ?? NEVER_ABORTED_SIGNAL,
                emit: options.emitApproval,
                toolName: gateKey,
                ...(command ? { command } : { path: relPath }),
                ...(approvalFolderDetail !== undefined ? { detail: approvalFolderDetail } : {}),
                // info 会话审批记忆键归一：write/edit 以规范文件键（绝对化 + symlink 穿越 +
                // info 大小写折叠）覆盖记忆键的 path 字段——审批卡仍展示 relPath，
                // info 相对/绝对/symlink/大小写异写法同文件同键，approve-for-session 跨写法命中
                ...(command === undefined && abs !== undefined
                  ? { args: { path: approvalKeyForFilePath(abs) } }
                  : {}),
              })));
        if (!approved) {
          return `error: ${effectiveGate.reason ?? '用户未批准此次文件写入。'}`;
        }
      }
      // info debug（DAP）按 action 分级审批门（与写类门相同两级判定）：
      // info ① 权限规则（「始终允许」落 ruleContent=action，放行后同类 action 不再弹卡）
      // info ② 审批等待（command 字段携带调试摘要 action+program/adapter，供审批卡展示）
      if (proxyTool.name === 'debug' && options.interaction && !isDebugReadonlyAction(params.action)) {
        const gate = options.resolveGate
          ? options.resolveGate(
              options.interaction as IdeInteractionContext,
              'debug',
              { command: typeof params.action === 'string' ? params.action : undefined },
            )
          : ({ action: 'ask' as const });
        const approved =
          gate.action !== 'ask'
            ? gate.action === 'pass'
            : (options.consumeResume?.(options.interaction as IdeInteractionContext) ??
              (await options.waitApproval({
                threadId: options.interaction.threadId ?? options.threadId ?? '',
                signal: options.interaction.signal ?? NEVER_ABORTED_SIGNAL,
                emit: options.emitApproval,
                toolName: 'debug',
                command: debugApprovalSummary(params),
              })));
        if (!approved) {
          return `error: 调试操作（${debugApprovalSummary(params)}）未获用户批准。`;
        }
      }
      // info 防过期整文件写门：write 校验读过当前版本；
      // info edit 由 IDE hashline 快照头在 worker 内校验内容新鲜度，外层不再用 seen 拦截，
      // info 避免推测读/外部格式化导致的外层误判引发“读→edit 失败→再读”循环
      if (proxyTool.name === 'write' && abs) {
        try {
          const currentStat = await fs.stat(abs);
          // info 既有文件未读当前版本时返回结构化 read_required（与 write_file 同口径）
          const writeGuard = evaluateWriteGuard({
            targetExists: currentStat.isFile(),
            seenCurrentVersion: currentStat.isFile()
              ? hasSeenCompleteVersion(abs, currentStat)
              : false,
            isNewFile: !currentStat.isFile(),
          });
          if (!writeGuard.ok) {
            return formatFileToolError(writeGuard);
          }
        } catch {
          // info stat 失败（新文件/归档成员/SQLite 目标等）交由 worker 原路径处理
        }
      }
      // info 写前快照登记（首写为准；失败不阻塞写入，与 IDE 自建 write_file 管线一致）
      if (isMutating && options.threadId && relPath) {
        await options.registerSnapshot?.(options.threadId, relPath, options.workspaceRoot);
      }
      // info bash 执行前失效 forge 缓存：gh 写命令命中按编号/仓库分派（无 gh 零副作用，
      // info 写后 issue:// / pr:// 读取立即反映新状态而不是软 TTL 陈旧快照）
      if (proxyTool.name === 'bash') {
        invalidateForgeCacheForBashCommand(String(params.command ?? ''));
      }
      // info 原生 read 结果缓存（按线程 + 路径 + 选择器 + 版本）：同轮重复读取直接复用，
      // info 避免再次进入 worker 与二次冲突扫描；写/编辑成功后主动失效。
      // info 仅缓存普通本地文件读取（URL/JSON 查询/conflicts 已在前面分流），图片读取保持原管道。
      let readStat: { mtimeMs: number; size: number } | undefined;
      let readCacheKey: string | undefined;
      if (
        proxyTool.name === 'read' &&
        abs &&
        !isNonLocalPath(abs) &&
        guardPath &&
        !isViewableImageExtension(guardPath)
      ) {
        try {
          const stat = await fs.stat(abs);
          if (stat.isFile()) {
            readStat = { mtimeMs: stat.mtimeMs, size: stat.size };
            readCacheKey = nativeReadResultKey(
              options.threadId ?? '',
              abs,
              guardPath,
              readStat,
            );
            // info 在途去重：同键并发读取（模型一步内重复发 read）共享同一次 worker 执行
            const inFlight = nativeReadInFlight.get(readCacheKey);
            if (inFlight !== undefined) {
              const text = await inFlight;
              recordNativeReadInFlightHit();
              if (!isSpeculativeReadScopeActive()) {
                // info 分页/截断读只登记为已读，不满足整文件回写的完整可见要求
                markFileSeen(abs, readStat, { complete: !isTruncatedReadProjection(text) });
              }
              const loopNotice = getReadLoopTracker(options.threadId ?? '').record(
                options.threadId ?? '',
                relPath,
                text,
              );
              return withConflictPrefixNote(
                loopNotice ? `${text}\n\n${loopNotice}` : text,
              );
            }
            const cached = getCachedNativeReadResult(readCacheKey);
            if (cached !== undefined) {
              if (!isSpeculativeReadScopeActive()) {
                // info 缓存命中同样按缓存文本判定是否为完整投影
                markFileSeen(abs, readStat, { complete: !isTruncatedReadProjection(cached) });
              }
              const loopNotice = getReadLoopTracker(options.threadId ?? '').record(
                options.threadId ?? '',
                relPath,
                cached,
              );
              return withConflictPrefixNote(
                loopNotice ? `${cached}\n\n${loopNotice}` : cached,
              );
            }
          }
        } catch {
          // info stat/缓存失败：走原 worker 管道（缓存为纯加速，正确性不依赖它）
        }
      }
      // info 在途去重登记：必须在 worker 执行前建 Promise，后到的同键读取直接 await 本 Promise
      const readInFlightHandle: {
        resolve?: (text: string) => void;
        reject?: (error: unknown) => void;
      } = {};
      if (readCacheKey) {
        nativeReadInFlight.set(
          readCacheKey,
          new Promise<string>((resolve, reject) => {
            readInFlightHandle.resolve = resolve;
            readInFlightHandle.reject = reject;
          }),
        );
      }
      // info edit 前读取原文：用于 hashline 范围告警（省略保留行 / Markdown 结构边界）
      let editPreText: string | undefined;
      if (proxyTool.name === 'edit' && abs && !isNonLocalPath(abs)) {
        try {
          editPreText = await fs.readFile(abs, 'utf8');
        } catch {
          // info 读取失败静默：告警缺失不影响编辑主流程
        }
      }
      // info 编辑日志写前快照：仅写类文件工具登记（bash 用调用时间窗归因）
      let journalBefore: FileSnapshot | undefined;
      const journalsFileTool = proxyTool.name === 'write' || proxyTool.name === 'edit' || proxyTool.name === 'ast_edit';
      // info 隐私边界：敏感路径不读快照、不落编辑日志（按路径位置判定，工作区外普通文本仍记录）
      const journalPathPrivate = journalsFileTool && abs
        ? isPrivateFileChangePath(abs, fileChangePrivacyRoots())
        : false;
      if (journalsFileTool && options.threadId && abs && !journalPathPrivate) {
        journalBefore = await readJournalSnapshot(abs);
      }
      // info bash 调用时间窗起点：脚本类改动落在窗口内时归因到该代理
      const journalCallStart = proxyTool.name === 'bash' ? Date.now() : 0;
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
      let result: unknown;
      // info magic 原生入口：能力探测通过后把单文件段落交给 worker edit 原生 magic
      const nativeMagicRunner: MagicNativeRunner | undefined = magic
        ? async (nativeInput, signal) =>
            await runWithRequestContext<unknown>(
              { modelId: options.model, conversationId: options.threadId },
              async () =>
                await proxyTool.executeWithContext?.(
                  { input: nativeInput },
                  signal !== undefined ? { ...context, signal } : context,
                ),
            )
        : undefined;
      try {
        // info magic 模式：优先 worker 原生 magic，能力不可用时回退本地完成器
        result = magic
          ? await executeMagicEdit(
              typeof params.input === 'string' ? params.input : '',
              magic,
              options,
              nativeMagicRunner,
            )
          : patchEdit !== null && abs !== undefined
            ? await applyEditPatchToFile({
                targetPath: abs,
                displayPath: relPath,
                patchText: patchEdit.patchText,
                workspaceRoot: options.workspaceRoot,
                ...(options.interaction?.signal !== undefined
                  ? { signal: options.interaction.signal }
                  : {}),
              })
            : await runWithRequestContext<unknown>(
                { modelId: options.model, conversationId: options.threadId },
                async () => await proxyTool.executeWithContext?.(params, context),
              );
      } catch (error) {
        if (readCacheKey && readInFlightHandle.reject) {
          readInFlightHandle.reject(error);
          nativeReadInFlight.delete(readCacheKey);
        }
        throw error;
      }
      // info 编辑日志落记录：写类工具成功后登记写前/写后快照，bash 登记调用时间窗
      const journalResult = result as { isError?: boolean } | null;
      if (!journalResult?.isError && journalsFileTool && !journalPathPrivate && journalBefore !== undefined && options.threadId && abs) {
        const afterSnapshot = await readJournalSnapshot(abs);
        if (afterSnapshot !== undefined) {
          recordAgentChange(options.threadId, {
            agent: journalAgent,
            ...(journalParent !== undefined ? { parent: journalParent } : {}),
            tool: proxyTool.name,
            path: abs,
            before: journalBefore.text,
            after: afterSnapshot.text,
            ...(journalBefore.mtimeMs !== undefined ? { beforeMtimeMs: journalBefore.mtimeMs } : {}),
          });
        }
      }
      if (proxyTool.name === 'bash' && options.threadId) {
        recordAgentCall(options.threadId, {
          agent: journalAgent,
          ...(journalParent !== undefined ? { parent: journalParent } : {}),
          tool: 'bash',
          start: journalCallStart,
          end: Date.now(),
          label: callLabel(params),
        });
      }
      // info 写类成功后触碰登记（侧栏文件数徽标；采用 IDE 自建 write_file/edit_file）
      if (isMutating && relPath) {
        options.onFileTouch?.(relPath);
      }
      // info seen 登记（防过期编辑门数据源）：write/edit 写成功登记写后版本为完整可见
      // info 推测读作用域内跳过登记（提交时刻由认领链路补登，丢弃保持未读）
      if (abs && !isSpeculativeReadScopeActive()) {
        try {
          const shapedResult = result as { isError?: boolean } | null;
          const succeeded = !shapedResult?.isError;
          if (succeeded && isMutating) {
            markFileSeen(abs, await fs.stat(abs));
          }
        } catch {
          // info stat 失败静默：seen 缺失时后续 edit 门引导重读
        }
      }
      let text = ideToolResultToText(result);
      const resultShaped = result as { isError?: boolean } | null;
      // info 原生 read 进入上下文前统一三限，避免 worker 口径随版本漂移
      if (!resultShaped?.isError && proxyTool.name === 'read') {
        text = clampNativeReadProjection(text);
      }
      // info read 成功才按最终投影登记：截断/分页投影不是完整可见，不能支撑整文件回写
      if (
        !resultShaped?.isError &&
        proxyTool.name === 'read' &&
        abs &&
        !isSpeculativeReadScopeActive()
      ) {
        try {
          markFileSeen(abs, await fs.stat(abs), { complete: !isTruncatedReadProjection(text) });
        } catch {
          // info stat 失败静默：seen 缺失时后续 edit 门引导重读
        }
      }
      // info 错误标志在代理层被转成纯文本：补 error: 前缀，供失败判定与 supersede 保护识别
      if (resultShaped?.isError && !/^\s*error[:：]/i.test(text)) {
        text = `error: ${text}`;
      }
      // info edit 失败：补结构化 errorKind 与 unseen-lines 恢复提示（成功+警告口径，不改变失败语义）
      if (resultShaped?.isError && proxyTool.name === 'edit' && patchEdit === null) {
        text = appendEditErrorHints(text, result);
      }
      // info edit 成功：回执尾部附真实 unified diff 围栏（渲染层提取展示修改卡；模型正文不受影响）
      // info 并追加 hashline 范围告警（body 漏写保留行 / Markdown 跨结构边界），不阻断写入
      if (!resultShaped?.isError && proxyTool.name === 'edit') {
        text = appendEditResultDiff(text, result);
        // info magic 载荷不是 hashline 微语言，跳过 hashline 范围告警避免误报
        if (!magic && patchEdit === null) {
          const editWarnings = buildHashlineEditWarnings({
            input: typeof params.input === 'string' ? params.input : '',
            filePath: relPath ?? abs ?? '',
            preText: editPreText,
          });
          if (editWarnings.length > 0) {
            text += `\n\n${editWarnings.join('\n')}`;
          }
        }
      }
      // info 原生检索截断说明：grep 总量上限与 glob 结果数上限在原生文本中可能无提示
      if (!resultShaped?.isError && proxyTool.name === 'grep') {
        text = appendNativeGrepTruncationNote(text);
        text = clampNativeGrepProjection(text);
      }
      if (!resultShaped?.isError && proxyTool.name === 'glob') {
        text = appendNativeGlobLimitNote(
          text,
          (result as { details?: { resultLimitReached?: unknown; fileCount?: unknown } } | null)
            ?.details,
        );
      }
      // info read 结果尾部冲突 footer：扫描本地文件冲突并登记（模型据此经 conflict:// 解析）
      if (!resultShaped?.isError && proxyTool.name === 'read' && abs && !isNonLocalPath(abs)) {
        const footer = await buildConflictReadFooter(options.threadId ?? '', abs, readStat);
        if (footer) {
          text += `\n${footer}`;
        }
      }
      // info 兜底：非本地图片目标（attachment://、local:// 等文本管道）仍附视觉问法指引；本地目标已在白名单后内联短路
      if (
        !resultShaped?.isError &&
        proxyTool.name === 'read' &&
        guardPath &&
        isNonLocalPath(stripImagePathQuery(guardPath))
      ) {
        text += `\n${formatImageQuestionGuidance(guardPath)}`;
      }
      // info 写/编辑成功：正文缓存与原生 read 结果缓存同步失效（双保险）
      if (!resultShaped?.isError && isMutating && abs) {
        invalidateCachedFileText(abs);
      }
      // info bash 成功后精确失效 forge 缓存：按 argv 逐段解析 git push 目标仓库
      // info （含 -C/远端名/pushurl 解析），命中即失效其 PR 行——写后的 pr:// 读取
      // info 立即反映新基线；解析失败按不过度失效处理（一次陈旧优于误清他仓）
      // info 与执行前失效链路（invalidateForgeCacheForBashCommand）互不替代
      if (!resultShaped?.isError && proxyTool.name === 'bash') {
        // info bash 可能修改任意文件：清空本线程原生 read 结果缓存
        clearToolConversationScopeReadResults(currentToolStateScopeKey(options.threadId));
        void invalidateForgeCacheForBashResult(
          String(params.command ?? ''),
          options.workspaceRoot,
          { exitCode: 0 },
        ).catch(() => undefined);
      }
      // info read 成功：写入原生 read 结果缓存，并按输出指纹注入重读环路提示
      if (
        !resultShaped?.isError &&
        proxyTool.name === 'read' &&
        readCacheKey &&
        readStat &&
        abs &&
        guardPath
      ) {
        setCachedNativeReadResult(
          readCacheKey,
          options.threadId ?? '',
          abs,
          guardPath,
          readStat,
          text,
        );
        // info 先以基础文本结算在途 Promise（并发等待者各自追加环路提示，避免提示重复叠加）
        if (readInFlightHandle.resolve) {
          readInFlightHandle.resolve(text);
          nativeReadInFlight.delete(readCacheKey);
        }
        const loopNotice = getReadLoopTracker(options.threadId ?? '').record(
          options.threadId ?? '',
          relPath,
          text,
        );
        if (loopNotice) {
          text += `\n\n${loopNotice}`;
        }
      } else if (readCacheKey && readInFlightHandle.resolve) {
        // info 失败读同样结算在途等待者（共享同一错误文本），避免 Promise 悬挂
        readInFlightHandle.resolve(text);
        nativeReadInFlight.delete(readCacheKey);
      }
      // info 可渲染细节（edit notice/checkoutNotice、bash access/changes）走旁路通道；
      // info 模型文本不携带标记，19.4.0 worker 不产出这些字段时不生成任何细节
      const renderable =
        proxyTool.name === 'read' ||
        proxyTool.name === 'edit' ||
        proxyTool.name === 'write' ||
        proxyTool.name === 'ast_edit' ||
        proxyTool.name === 'bash';
      const rawDetails = (result as { details?: unknown } | null)?.details;
      const renderDetails = renderable
        ? proxyTool.name === 'read'
          ? normalizeReadToolRenderDetails(rawDetails)
          : normalizeToolRenderDetails(rawDetails)
        : null;
      const finalText = withUrlSection(withConflictPrefixNote(text));
      if (renderDetails) {
        const key = resolveToolCallIdForDetails(sdkOptions?.toolCallId ?? '', proxyTool.name);
        if (key) {
          registerToolRenderDetails(key, renderDetails);
          pushToolRenderDetailsEvent({
            toolCallId: key,
            toolName: proxyTool.name,
            details: renderDetails,
            yunaWinId: options.interaction?.yunaWinId,
            threadId: options.interaction?.threadId ?? options.threadId,
          });
        } else if (proxyTool.name === 'read') {
          // info 原生 read 执行阶段拿不到 toolCallId，按结果文本暂存，step 结束时补发
          rememberNativeReadDetails(finalText, renderDetails);
        }
      }
      return finalText;
    },
    // info aiTool 产物类型面过宽（execute 双参签名），使用面收敛为 IdeNativeToolEntry
  }) as unknown as IdeNativeToolEntry;
}

/** describe 分档结果缓存（键=模型裸名 + 工具名；同模型跨轮直用免 worker IPC） */
const ideDescribeCache = new Map<string, { description: string; parameters: unknown }>();

/** 清空 describe 分档缓存（设置/覆盖变更联动；下一轮重新向 worker 刷新） */
export function clearIdeNativeDescribeCache(): void {
  ideDescribeCache.clear();
}

/**
 * describe 缓存键（模型裸名 + 工具名，制表符分隔避免拼接歧义）。
 * @param tool 工具名
 * @param model 模型裸名（缺省走 default 档）
 * @returns 缓存键
 */
function describeCacheKey(tool: string, model?: string): string {
  return `${model ?? ''}\u0001${tool}`;
}

/**
 * 带缓存的 describe 分档刷新：命中缓存的工具直接回填（免 IPC），
 * 未命中工具向 worker 刷新并在成功时落缓存（失败 fail-open 不落缓存，下一轮重试）。
 * @param proxies 代理工具集（原地修改 description/parameters）
 * @param options 刷新选项（model/client/toolNames/timeoutMs）
 */
async function refreshIdeToolProxyDescriptionsCached(
  proxies: ReturnType<typeof createIdeToolProxies>,
  options?: IdeToolDescribeRefreshOptions,
): Promise<void> {
  const targets = options?.toolNames ?? ['edit'];
  const uncached: (typeof targets)[number][] = [];
  for (const tool of targets) {
    const proxyTool = proxies.find((candidate) => candidate.name === tool);
    if (!proxyTool) continue;
    const cached = ideDescribeCache.get(describeCacheKey(tool, options?.model));
    if (cached) {
      proxyTool.description = cached.description;
      proxyTool.parameters = cached.parameters as typeof proxyTool.parameters;
    } else {
      uncached.push(tool);
    }
  }
  if (uncached.length === 0) {
    return;
  }
  const result = await refreshIdeToolProxyDescriptions(proxies, { ...options, toolNames: uncached });
  for (const tool of result.refreshed) {
    const proxyTool = proxies.find((candidate) => candidate.name === tool);
    if (proxyTool) {
      ideDescribeCache.set(describeCacheKey(tool, options?.model), {
        description: proxyTool.description,
        parameters: proxyTool.parameters,
      });
    }
  }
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
/** 原生 read 缺少 toolCallId 时暂存细节（按结果文本关联，短 TTL 清理） */
const pendingNativeReadDetails = new Map<string, { details: ToolRenderDetails; at: number }>();
const NATIVE_READ_DETAILS_TTL_MS = 5 * 60 * 1000;
const NATIVE_READ_DETAILS_MAX_ENTRIES = 128;

/** 清理过期的原生 read 细节暂存 */
function pruneNativeReadDetails(now: number): void {
	for (const [text, item] of pendingNativeReadDetails) {
		if (now - item.at <= NATIVE_READ_DETAILS_TTL_MS) {
			break;
		}
		pendingNativeReadDetails.delete(text);
	}
	while (pendingNativeReadDetails.size > NATIVE_READ_DETAILS_MAX_ENTRIES) {
		const oldest = pendingNativeReadDetails.keys().next().value;
		if (typeof oldest !== 'string') {
			break;
		}
		pendingNativeReadDetails.delete(oldest);
	}
}

/** 暂存原生 read 的渲染细节，等待 step 结束时按真实 toolCallId 补发 */
export function rememberNativeReadDetails(text: string, details: ToolRenderDetails): void {
	const now = Date.now();
	pruneNativeReadDetails(now);
	pendingNativeReadDetails.set(text, { details, at: now });
}

/** 按工具结果文本取走原生 read 渲染细节 */
export function takeNativeReadDetails(text: string): ToolRenderDetails | undefined {
	const item = pendingNativeReadDetails.get(text);
	if (!item) {
		return undefined;
	}
	pendingNativeReadDetails.delete(text);
	if (Date.now() - item.at > NATIVE_READ_DETAILS_TTL_MS) {
		return undefined;
	}
	return item.details;
}

/** 构建 IDE 原生工具条目 */
export async function buildIdeNativeToolEntries(
  options: IdeNativeToolOptions,
): Promise<Record<string, IdeNativeToolEntry>> {
  const proxies = createIdeToolProxies({ client: options.client });
  // info IDE describe 分档刷新（IDE 原生机制）：edit 描述/参数 schema 按活跃模型动态产出
  // info 结果按模型键缓存（同模型跨轮直用免 IPC）；fail-open：worker 未就绪/超时时保留 catalog 静态值
  await refreshIdeToolProxyDescriptionsCached(proxies, { model: options.model, client: options.client });
  // info 工具清单与 find 可见性在会话首轮冻结，后续轮次沿用同一前缀
  const scopeKey = `${options.workspaceRoot}\u0000${options.threadId ?? ''}\u0000${options.model ?? ''}`;
  const toolNames = proxies.map((proxyTool) => proxyTool.name);
  const findVisible = findHintVisible(scopeKey, toolNames);
  const entries: Record<string, IdeNativeToolEntry> = {};
  for (const proxyTool of proxies) {
    const entry = buildIdeNativeTool(proxyTool, options, { scopeKey, findVisible });
    // info 分层灰度：档表登记的 discoverable 工具在条目上显式声明（装配侧 declaredModes 收集源）
    if (IDE_DISCOVERABLE_TOOLS.has(proxyTool.name)) {
      entry.loadMode = 'discoverable';
    }
    entries[proxyTool.name] = entry;
  }
  renderToolInventory(
    scopeKey,
    Object.entries(entries).map(([name, entry]) => ({
      name,
      description: String(entry.description),
    })),
  );
  return entries;
}
