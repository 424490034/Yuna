/**
 * knowledgeWritebackPolicyCore — 回写路由、策略判定、敏感拒绝、重试与正文纯变换
 *
 * 职责：模型路由选择、严谨/主动策略门槛、敏感内容检测、幂等键/哈希、
 * 追加/修订正文纯函数与重试退避计算。不依赖数据库/模型/文件系统。
 */
import { createHash } from 'node:crypto';
import type {
  KnowledgeWritebackAction,
  KnowledgeWritebackModelMode,
  KnowledgeWritebackPolicy,
  KnowledgeWriteMode,
} from '../../../nodeServer/types/ai/knowledgeType';

// info 任务运行租约（毫秒）
export const WRITEBACK_LEASE_MS = 15 * 60 * 1000;

// info 直接写入的最低置信度门槛（按策略）
export const WRITEBACK_DIRECT_MIN_CONFIDENCE: Record<KnowledgeWritebackPolicy, number> = {
  conservative: 0.85,
  proactive: 0.7,
};

// info 提取模型路由
export interface ExtractionRoute {
  /** provider 标识（会话模型时可为空串，由解析器回退默认） */
  provider: string;
  /** 模型条目 ID */
  modelId: string;
}

// info 提取路由解析输入
export interface ResolveExtractionRouteInput {
  /** 全局回写模型模式 */
  mode: KnowledgeWritebackModelMode;
  /** 完成回答的会话模型路由 */
  sessionRoute: ExtractionRoute;
  /** 每库专用 provider（可选） */
  baseWritebackProvider?: string;
  /** 每库专用模型（可选） */
  baseWritebackModel?: string;
}

// info 候选处置结论
export type CandidateDisposition = 'direct' | 'candidate' | 'skip';

// info 重试/摘要工具从拆分模块转出，保持既有导入路径可用
export {
  computeNextRetryDelayMs,
  summarizeWritebackResult,
  WRITEBACK_BACKOFF_MS,
  WRITEBACK_MAX_ATTEMPTS,
  type WritebackBaseOutcomeSummary,
  type WritebackResultSummary,
} from './knowledgeWritebackSummaryCore';

/**
 * 解析回写策略：库级有效值优先，否则全局值，兜底 conservative
 * @param basePolicy 库级策略（可空）
 * @param globalPolicy 全局策略
 * @returns 生效策略
 */
export function resolveEffectiveWritebackPolicy(
  basePolicy: KnowledgeWritebackPolicy | undefined,
  globalPolicy: KnowledgeWritebackPolicy | undefined,
): KnowledgeWritebackPolicy {
  if (basePolicy === 'conservative' || basePolicy === 'proactive') {
    return basePolicy;
  }
  if (globalPolicy === 'conservative' || globalPolicy === 'proactive') {
    return globalPolicy;
  }
  return 'conservative';
}

/**
 * 解析本次提取使用的模型路由
 * @param input 模式、会话路由与库级专用路由
 * @returns 生效路由
 */
export function resolveExtractionRoute(input: ResolveExtractionRouteInput): ExtractionRoute {
  const baseProvider = (input.baseWritebackProvider ?? '').trim();
  const baseModel = (input.baseWritebackModel ?? '').trim();
  // info base-first 且成对配置 → 使用每库专用模型；否则跟随会话模型
  if (input.mode === 'base-first' && baseProvider && baseModel) {
    return { provider: baseProvider, modelId: baseModel };
  }
  return {
    provider: (input.sessionRoute.provider ?? '').trim(),
    modelId: (input.sessionRoute.modelId ?? '').trim(),
  };
}

// info 敏感内容模式（明显凭据/私钥）
const SENSITIVE_PATTERNS: readonly RegExp[] = [
  /sk-[A-Za-z0-9_-]{16,}/u,
  /\bBearer\s+[A-Za-z0-9._-]{16,}/iu,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/u,
  /\b(?:api[_-]?key|access[_-]?token|secret|password|passwd)\s*[:=]\s*["']?[A-Za-z0-9._\-/+]{12,}/iu,
];

/**
 * 检测文本是否包含明显凭据/私钥内容
 * @param text 待检测文本
 * @returns 命中返回 true
 */
export function containsSensitiveContent(text: string): boolean {
  if (!text) {
    return false;
  }
  return SENSITIVE_PATTERNS.some((pattern) => pattern.test(text));
}

/**
 * 计算正文 SHA-256 内容哈希
 * @param content 正文
 * @returns 十六进制哈希
 */
export function computeContentHash(content: string): string {
  return createHash('sha256').update(content, 'utf8').digest('hex');
}

/**
 * 判断新增 Markdown 块是否已存在于正文（去空白后包含判定）
 * @param body 现有正文
 * @param markdown 新内容
 * @returns 已存在返回 true
 */
export function isMarkdownAlreadyPresent(body: string, markdown: string): boolean {
  const compactMarkdown = markdown.replace(/\s+/gu, ' ').trim();
  if (!compactMarkdown) {
    return true;
  }
  return body.replace(/\s+/gu, ' ').includes(compactMarkdown);
}

/**
 * 判断 oldText 在正文中是否恰好出现一次
 * @param body 现有正文
 * @param oldText 锚点文本
 * @returns 唯一锚点返回 true
 */
export function isUniqueAnchor(body: string, oldText: string): boolean {
  if (!oldText) {
    return false;
  }
  const first = body.indexOf(oldText);
  if (first < 0) {
    return false;
  }
  return body.indexOf(oldText, first + oldText.length) === -1;
}

/**
 * 追加内容到正文末尾（保留原正文，仅追加）
 * @param body 现有正文
 * @param markdown 新增 Markdown
 * @returns 合并后的正文
 */
export function applyAppendContent(body: string, markdown: string): string {
  const trimmedMarkdown = markdown.trim();
  const trimmedBody = body.trimEnd();
  if (!trimmedBody) {
    return trimmedMarkdown;
  }
  return `${trimmedBody}\n\n${trimmedMarkdown}`;
}

// info 修订结果
export type ReviseContentResult =
  | { ok: true; content: string }
  | { ok: false; reason: string };

/**
 * 将正文中唯一的 oldText 替换为 revision
 * @param body 现有正文
 * @param oldText 唯一锚点
 * @param revision 替换内容
 * @returns 成功返回新正文，否则返回原因
 */
export function applyReviseContent(
  body: string,
  oldText: string,
  revision: string,
): ReviseContentResult {
  if (!isUniqueAnchor(body, oldText)) {
    return { ok: false, reason: '修订锚点已失效（在目标正文中不是唯一匹配）' };
  }
  const index = body.indexOf(oldText);
  const content = `${body.slice(0, index)}${revision.trim()}${body.slice(index + oldText.length)}`;
  return { ok: true, content };
}

/**
 * 决定候选处置方式（直接写入 / 待审核候选 / 跳过）
 * @param params 挂载写入模式、生效策略、置信度与动作
 * @returns 处置结论
 */
export function decideCandidateDisposition(params: {
  writeMode: KnowledgeWriteMode;
  policy: KnowledgeWritebackPolicy;
  confidence: number;
  action: KnowledgeWritebackAction;
}): CandidateDisposition {
  // info 仅召回挂载不参与回写
  if (params.writeMode === 'none') {
    return 'skip';
  }
  // info 冲突与审核模式一律进入待审核
  if (params.action === 'conflict' || params.writeMode === 'audit') {
    return 'candidate';
  }
  // info 直接写入需达到对应策略的置信度门槛，否则转审核
  const threshold = WRITEBACK_DIRECT_MIN_CONFIDENCE[params.policy];
  if (!Number.isFinite(params.confidence) || params.confidence < threshold) {
    return 'candidate';
  }
  return 'direct';
}


