// info 审批载荷可读化纯核心：MCP 工具、设备写审批与文件/目录目标审批的友好摘要
// info 替代原始 JSON dump：审批卡展示「提供商/工具名 + 参数摘要」与「设备名 + 写入目标」
// info 无 IO、无事件，供 ideChatService 审批门与单测共用

import * as os from 'node:os';

import { redactCredentials } from '../../core/credentialPatternsCore';
import { truncateSummaryText } from './capabilityActionLabels';
// info 审批目标键派生：文件/目录分流判定与目录一层清单（目录授权将放行什么）
import {
  approvalFolderListing,
  approvalTargetNamesFile,
  isReadableWebUrl,
  normalizeApprovalTargetUrl,
} from '../../core/tools/approvalTargets';

// info 摘要参数对数上限（防多参工具把审批卡撑爆）
const SUMMARY_PAIR_LIMIT = 6;

// info 摘要单值截断上限
const SUMMARY_VALUE_LIMIT = 60;

// info 摘要目标地址截断上限
const SUMMARY_URL_LIMIT = 160;

// info 敏感参数键（命中即隐藏取值，避免密钥/令牌进入审批卡）
const SENSITIVE_ARG_KEY =
  /(?:authorization|bearer|cookie|secret|passw(?:or)?d|pwd|token|credential|api[-_]?key|private[-_]?key|access[-_]?key|signature)/i;

// info 去掉 ANSI 转义序列（颜色/光标等），逐码点扫描避免控制字符正则
function stripAnsiEscapes(text: string): string {
  let out = '';
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    if (code !== 0x1b) {
      out += text[index];
      continue;
    }
    let cursor = index + 1;
    // info 仅处理 CSI 序列（ESC [ 参数 中间字节 终止字节），其余 ESC 直接丢弃
    if (text.charCodeAt(cursor) !== 0x5b) {
      continue;
    }
    cursor += 1;
    while (cursor < text.length) {
      const next = text.charCodeAt(cursor);
      if ((next >= 0x30 && next <= 0x3f) || (next >= 0x20 && next <= 0x2f)) {
        cursor += 1;
        continue;
      }
      break;
    }
    if (cursor < text.length) {
      cursor += 1;
    }
    index = cursor - 1;
  }
  return out;
}

// info 去掉控制字符（保留制表与换行），逐码点扫描避免控制字符正则
function stripControlChars(text: string): string {
  let out = '';
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    if (code === 0x09 || code === 0x0a) {
      out += char;
      continue;
    }
    const drop =
      (code >= 0x00 && code <= 0x08) ||
      (code >= 0x0b && code <= 0x1f) ||
      (code >= 0x7f && code <= 0x9f);
    if (!drop) {
      out += char;
    }
  }
  return out;
}
// info Bearer/Basic 凭据
const BEARER_SECRET = /\b(Bearer|Basic)\s+(?![\w.~+/-]+\s*=\s*")[^\s,;]+/gi;

// info 查询串凭据
const QUERY_SECRET =
  /([?&](?:access[-_]?token|refresh[-_]?token|id[-_]?token|token|api[-_]?key|key|secret|client[-_]?secret|password|code|code[-_]?verifier|state)=)[^&#\s]+/gi;

// info 键值凭据
const KEY_VALUE_SECRET =
  /((?:authorization|access[-_]?token|refresh[-_]?token|id[-_]?token|token|api[-_]?key|private[-_]?key|access[-_]?key|client[-_]?secret|secret|passw(?:or)?d|pwd|credential|authorization[-_]?code|code[-_]?verifier)\s*[:=]\s*)[^\s,;}]+/gi;

// info JSON 引号键凭据（嵌套对象序列化后的形态）
const JSON_QUOTED_SECRET =
  /("(?:authorization|access[-_]?token|refresh[-_]?token|id[-_]?token|token|api[-_]?key|private[-_]?key|access[-_]?key|client[-_]?secret|secret|passw(?:or)?d|pwd|credential|authorization[-_]?code|code[-_]?verifier)"\s*:\s*")[^"]*(")/gi;

// info 主目录原文（展示时折叠为 ~，避免暴露本机路径前缀）
const HOME_DIR = os.homedir();

/** 兼容低 lib 环境的 toWellFormed：存在则修复孤立代理项 */
function toWellFormedSafe(text: string): string {
  const candidate = text as string & { toWellFormed?: () => string };
  const repair = candidate.toWellFormed;
  return typeof repair === 'function' ? repair.call(text) : text;
}

/**
 * 审批文本清洗：去 ANSI/控制字符、清理孤立代理项、折叠主目录、脱敏凭据。
 * @param text 原始展示文本
 */
export function sanitizeApprovalText(text: string): string {
  let clean = stripAnsiEscapes(text).replace(/\r\n?/g, '\n');
  clean = toWellFormedSafe(clean).replace(/\uFFFD/g, '');
  clean = stripControlChars(clean);
  clean = clean
    .replace(JSON_QUOTED_SECRET, '$1[redacted]$2')
    .replace(BEARER_SECRET, '$1 [redacted]')
    .replace(QUERY_SECRET, '$1[redacted]')
    .replace(KEY_VALUE_SECRET, '$1[redacted]');
  clean = redactCredentials(clean, '[redacted]').text;
  if (HOME_DIR && HOME_DIR !== '/' && HOME_DIR !== '\\') {
    const homePosix = HOME_DIR.replace(/\\/g, '/');
    clean = clean.split(HOME_DIR).join('~').split(homePosix).join('~');
  }
  return clean;
}

// info MCP 工具可读化摘要入参
export interface McpApprovalSummaryInput {
  /** 提供商名（server.name） */
  serverName: string;
  /** 工具原始名（mcpTool.name） */
  toolName: string;
  /** 本次调用入参（可为空/非对象） */
  args: unknown;
}

// info 生成单值摘要（字符串清洗后截断，其余稳定序列化；非法值回退占位）
function summarizeArgValue(value: unknown): string {
  if (typeof value === 'string') {
    return truncateSummaryText(sanitizeApprovalText(value), SUMMARY_VALUE_LIMIT);
  }
  if (typeof value === 'number' || typeof value === 'boolean' || value === null) {
    return String(value);
  }
  try {
    return truncateSummaryText(sanitizeApprovalText(JSON.stringify(value) ?? ''), SUMMARY_VALUE_LIMIT);
  } catch {
    return '(不可序列化)';
  }
}

// info 生成参数对摘要（k=v 逗号连接；敏感键隐藏取值；空对象回退「无参数」）
function summarizeArgPairs(args: unknown): string {
  if (!args || typeof args !== 'object' || Array.isArray(args)) {
    return '无参数';
  }
  const pairs = Object.entries(args as Record<string, unknown>)
    .slice(0, SUMMARY_PAIR_LIMIT)
    .map(([key, value]) => {
      const safeKey = sanitizeApprovalText(key);
      // info 敏感键（token/key/secret/password 等）只展示键名，不展示取值
      return `${safeKey}=${SENSITIVE_ARG_KEY.test(key) ? '[redacted]' : summarizeArgValue(value)}`;
    });
  return pairs.length > 0 ? pairs.join(', ') : '无参数';
}

/**
 * 生成 MCP 工具审批的可读摘要（提供商/工具名 + 参数摘要，替代原始 JSON dump）。
 */
export function describeMcpApprovalDetail(input: McpApprovalSummaryInput): string {
  const server = sanitizeApprovalText((input.serverName ?? '').trim()) || '未知提供商';
  const tool = sanitizeApprovalText((input.toolName ?? '').trim()) || '未知工具';
  return `调用 MCP 工具 ${server}/${tool}（参数：${summarizeArgPairs(input.args)}）`;
}

/**
 * 生成 URL 写审批的可读摘要（设备名 + 写入目标，替代裸 policyKey）。
 * 设备键（xd://<device>）提取设备名；通用设备键与未知 scheme 按原样展示。
 */
export function describeUrlApprovalDetail(policyKey: string, url: string): string {
  const key = sanitizeApprovalText((policyKey ?? '').trim());
  const target = truncateSummaryText(sanitizeApprovalText((url ?? '').trim()) || key, SUMMARY_URL_LIMIT);
  if (key.startsWith('xd://')) {
    const device = key.slice('xd://'.length).trim();
    if (!device || device === '<device>') {
      return `设备写入（目标设备未指定）：${target}`;
    }
    return `设备 ${device} 写入：${target}`;
  }
  return `${key || '内部资源'} 写入：${target}`;
}

// info 目标审批详情的目录清单列举上限（审批卡只展示一层，巨目录截断计数）
const FOLDER_DETAIL_ENTRY_LIMIT = 20;

/**
 * 文件/目录目标审批详情（文件/目录分流展示）：
 * - 文件目标返回 undefined——审批卡路径展示已足够，无需附加清单；
 * - 目录目标返回一层清单摘要（目录授权就覆盖这么深，超出条目以计数省略）；
 * - 目录不可列举（竞态删除等）时返回目录形态标注，不阻塞审批流。
 * @param target 目标路径（本地文件系统路径；URL 类目标按文件口径归入 undefined 分支）
 */
export async function describeApprovalFolderTargetDetail(target: string): Promise<string | undefined> {
  // info URL 类目标（内部已注册 / 可读公网）与目录无涉，按文件口径不附清单
  if (normalizeApprovalTargetUrl(target) !== undefined || isReadableWebUrl(target)) {
    return undefined;
  }
  if (approvalTargetNamesFile(target)) {
    return undefined;
  }
  const listing = await approvalFolderListing(target, FOLDER_DETAIL_ENTRY_LIMIT);
  const safeTarget = sanitizeApprovalText(target);
  if (listing === undefined) {
    return `目录目标（内容不可列举）：${safeTarget}`;
  }
  const entries =
    listing.entries.length > 0
      ? listing.entries.map((entry) => sanitizeApprovalText(entry)).join(', ')
      : '(空目录)';
  const rest = listing.rest > 0 ? `（另有 ${listing.rest} 项未列出）` : '';
  return `目录目标（一层授权，共 ${listing.total} 项：${listing.folders} 个子目录、${listing.files} 个文件）：${entries}${rest}`;
}
