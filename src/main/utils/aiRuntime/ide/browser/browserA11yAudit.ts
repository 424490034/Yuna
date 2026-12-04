// info 浏览器可访问性审计核心：基于 CDP/Playwright 的 AX 快照做规则化归一与严重度摘要
// info 不引入 axe-core 等第三方依赖，全部规则以 AX 节点的角色/名称字段为准

import type { BrowserAxNode } from "./browserAxSnapshot";

/** 审计严重度（由高到低） */
export type BrowserA11ySeverity = "critical" | "serious" | "moderate" | "minor";

/** 审计规则标识 */
export type BrowserA11yRuleId =
  | "interactive-missing-name"
  | "empty-link"
  | "empty-heading"
  | "image-missing-alt"
  | "duplicate-landmark";

/** 截断原因 */
export type BrowserA11yTruncatedReason = "nodes" | "issues";

/** 规则元信息（严重度 + 可读标题） */
export interface BrowserA11yRuleMeta {
  /** 规则严重度 */
  severity: BrowserA11ySeverity;
  /** 规则可读标题 */
  title: string;
}

/** 规则表：规则标识 -> 元信息 */
export const BROWSER_A11Y_RULES: Record<BrowserA11yRuleId, BrowserA11yRuleMeta> = {
  "interactive-missing-name": { severity: "critical", title: "交互节点缺少可访问名称" },
  "empty-link": { severity: "serious", title: "链接缺少可访问名称" },
  "empty-heading": { severity: "moderate", title: "标题内容为空" },
  "image-missing-alt": { severity: "critical", title: "图片缺少替代文本（alt）" },
  "duplicate-landmark": { severity: "moderate", title: "重复的 landmark" },
};

/** 归一化后的 AX 节点 */
export interface BrowserA11yNode {
  /** 节点 id */
  nodeId: string;
  /** 角色名 */
  role: string;
  /** 可访问名称 */
  name: string;
  /** 是否被辅助技术忽略 */
  ignored: boolean;
  /** 是否为交互角色 */
  interactive: boolean;
}

/** 单条审计问题 */
export interface BrowserA11yIssue {
  /** 命中的规则 */
  ruleId: BrowserA11yRuleId;
  /** 严重度 */
  severity: BrowserA11ySeverity;
  /** 规则可读标题 */
  title: string;
  /** 问题描述 */
  message: string;
  /** 关联节点 id */
  nodeId: string;
  /** 节点角色名 */
  role: string;
  /** 节点可访问名称 */
  name: string;
}

/** 审计归一化入参 */
export interface BrowserA11yNormalizeInput {
  /** AX 节点数组 */
  nodes: readonly BrowserAxNode[];
  /** 参与审计的节点上限 */
  maxNodes?: number;
  /** 输出的问题条数上限 */
  maxIssues?: number;
}

/** 审计归一化结果 */
export interface BrowserA11yNormalizeResult {
  /** 归一化节点列表 */
  nodes: BrowserA11yNode[];
  /** 命中问题（已按严重度降序、同级保持节点顺序） */
  issues: BrowserA11yIssue[];
  /** 归一化节点数 */
  nodeCount: number;
  /** 问题总数（截断前） */
  issueCount: number;
  /** 按严重度统计 */
  severityCounts: Record<BrowserA11ySeverity, number>;
  /** 是否发生截断 */
  truncated: boolean;
  /** 截断原因（去重后按首次命中顺序） */
  truncatedReasons: BrowserA11yTruncatedReason[];
}

/** 摘要格式化选项 */
export interface BrowserA11ySummaryOptions {
  /** Top 问题展示条数上限 */
  maxTopIssues?: number;
}

/** 默认参与审计的节点上限 */
export const BROWSER_A11Y_DEFAULT_MAX_NODES = 5_000;

/** 默认输出问题条数上限 */
export const BROWSER_A11Y_DEFAULT_MAX_ISSUES = 500;

/** 默认 Top 问题展示条数 */
export const BROWSER_A11Y_DEFAULT_TOP_ISSUES = 10;

/** 问题名称在摘要中的最大字符数 */
export const BROWSER_A11Y_SUMMARY_NAME_CHARS = 80;

/** 严重度排序权重（数值越大越严重） */
const SEVERITY_RANK: Record<BrowserA11ySeverity, number> = {
  critical: 4,
  serious: 3,
  moderate: 2,
  minor: 1,
};

/** 交互角色集合（缺少名称时视为无障碍缺陷） */
const INTERACTIVE_ROLES = new Set<string>([
  "button",
  "checkbox",
  "combobox",
  "gridcell",
  "link",
  "listbox",
  "menuitem",
  "menuitemcheckbox",
  "menuitemradio",
  "option",
  "radio",
  "searchbox",
  "slider",
  "spinbutton",
  "switch",
  "tab",
  "textbox",
  "treeitem",
]);

/** landmark 角色集合（用于重复检测） */
const LANDMARK_ROLES = new Set<string>([
  "banner",
  "complementary",
  "contentinfo",
  "form",
  "main",
  "navigation",
  "region",
  "search",
]);

/** 把数值收敛到合法整数范围 */
function clampInt(
  value: number | undefined,
  min: number,
  max: number,
  fallback: number,
): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, Math.floor(value)));
}

/** 读取节点角色名 */
function readRole(node: BrowserAxNode): string {
  return typeof node.role?.value === "string" ? node.role.value : "";
}

/** 读取节点可访问名称 */
function readName(node: BrowserAxNode): string {
  return typeof node.name?.value === "string" ? node.name.value.trim() : "";
}

/** 裁剪摘要中的名称长度 */
function clampName(name: string): string {
  return name.length <= BROWSER_A11Y_SUMMARY_NAME_CHARS
    ? name
    : `${name.slice(0, BROWSER_A11Y_SUMMARY_NAME_CHARS)}…`;
}

/**
 * 归一化 AX 快照并产出可访问性问题
 * @param input 节点数组与预算
 */
export function normalizeA11yResult(
  input: BrowserA11yNormalizeInput,
): BrowserA11yNormalizeResult {
  const maxNodes = clampInt(
    input.maxNodes,
    1,
    50_000,
    BROWSER_A11Y_DEFAULT_MAX_NODES,
  );
  const maxIssues = clampInt(
    input.maxIssues,
    1,
    10_000,
    BROWSER_A11Y_DEFAULT_MAX_ISSUES,
  );
  const nodes: BrowserA11yNode[] = [];
  const issues: BrowserA11yIssue[] = [];
  const reasons: BrowserA11yTruncatedReason[] = [];
  // info landmark 重复检测表：角色 + 名称相同视为重复
  const landmarkCounts = new Map<string, number>();
  let nodeCount = 0;
  let issueCount = 0;
  let nodesTruncated = false;

  /** 记录截断原因（去重） */
  const markTruncated = (reason: BrowserA11yTruncatedReason): void => {
    if (!reasons.includes(reason)) {
      reasons.push(reason);
    }
  };

  /** 追加一条问题；超出问题预算时仅计数不落盘 */
  const pushIssue = (
    ruleId: BrowserA11yRuleId,
    nodeId: string,
    role: string,
    name: string,
    message: string,
  ): void => {
    const meta = BROWSER_A11Y_RULES[ruleId];
    issueCount += 1;
    if (issues.length >= maxIssues) {
      markTruncated("issues");
      return;
    }
    issues.push({
      ruleId,
      severity: meta.severity,
      title: meta.title,
      message,
      nodeId,
      role,
      name,
    });
  };

  for (const raw of input.nodes) {
    if (!raw || typeof raw.nodeId !== "string" || !raw.nodeId) {
      continue;
    }
    if (nodeCount >= maxNodes) {
      nodesTruncated = true;
      markTruncated("nodes");
      break;
    }
    nodeCount += 1;
    const role = readRole(raw);
    const name = readName(raw);
    // info 输出侧统一裁剪名称，避免超长文本撑爆工具结果；分组仍用完整名称
    const displayName = clampName(name);
    const ignored = raw.ignored === true;
    const interactive = INTERACTIVE_ROLES.has(role);
    nodes.push({ nodeId: raw.nodeId, role, name: displayName, ignored, interactive });
    // info 被辅助技术忽略的节点不暴露给用户，跳过规则判定
    if (ignored || role === "" || role === "none" || role === "presentation") {
      continue;
    }
    if (role === "link") {
      if (!name) {
        pushIssue("empty-link", raw.nodeId, role, displayName, "链接没有可访问名称。");
      }
      continue;
    }
    if (role === "heading") {
      if (!name) {
        pushIssue("empty-heading", raw.nodeId, role, displayName, "标题没有可读文本。");
      }
      continue;
    }
    if (role === "img" || role === "image") {
      if (!name) {
        pushIssue(
          "image-missing-alt",
          raw.nodeId,
          role,
          displayName,
          "图片没有替代文本（alt）。",
        );
      }
      continue;
    }
    if (interactive && !name) {
      pushIssue(
        "interactive-missing-name",
        raw.nodeId,
        role,
        displayName,
        `交互节点（${role}）缺少可访问名称。`,
      );
    }
    if (LANDMARK_ROLES.has(role)) {
      const key = `${role}\u0000${name}`;
      const count = (landmarkCounts.get(key) ?? 0) + 1;
      landmarkCounts.set(key, count);
      if (count > 1) {
        const label = name ? `“${displayName}”` : "（无名称）";
        pushIssue(
          "duplicate-landmark",
          raw.nodeId,
          role,
          displayName,
          `landmark ${role} ${label} 重复出现 ${count} 次。`,
        );
      }
    }
  }

  // info 汇总严重度统计
  const severityCounts: Record<BrowserA11ySeverity, number> = {
    critical: 0,
    serious: 0,
    moderate: 0,
    minor: 0,
  };
  for (const issue of issues) {
    severityCounts[issue.severity] += 1;
  }

  // info 稳定排序：严重度高在前，同级保持原始节点顺序
  issues.sort((a, b) => SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity]);

  return {
    nodes,
    issues,
    nodeCount,
    issueCount,
    severityCounts,
    truncated: nodesTruncated || reasons.length > 0,
    truncatedReasons: reasons,
  };
}

/**
 * 把归一化结果格式化为模型可读摘要
 * @param result 归一化结果
 * @param options 摘要选项
 */
export function formatA11ySummary(
  result: BrowserA11yNormalizeResult,
  options: BrowserA11ySummaryOptions = {},
): string {
  const maxTopIssues = clampInt(
    options.maxTopIssues,
    1,
    200,
    BROWSER_A11Y_DEFAULT_TOP_ISSUES,
  );
  const lines: string[] = [];
  lines.push(
    `Accessibility audit: ${result.issueCount} issue(s) across ${result.nodeCount} node(s).`,
  );
  lines.push(
    `Severity: critical ${result.severityCounts.critical}, serious ${result.severityCounts.serious}, ` +
      `moderate ${result.severityCounts.moderate}, minor ${result.severityCounts.minor}.`,
  );
  const top = result.issues.slice(0, maxTopIssues);
  if (top.length === 0) {
    lines.push("No accessibility issues found.");
  } else {
    lines.push(`Top ${top.length} issue(s):`);
    top.forEach((issue, index) => {
      const namePart = issue.name ? ` name="${clampName(issue.name)}"` : "";
      const rolePart = issue.role ? ` role=${issue.role}` : " role=unknown";
      lines.push(
        `${index + 1}. [${issue.severity}] ${issue.title} -${rolePart}${namePart} (node=${issue.nodeId})`,
      );
    });
  }
  if (result.issueCount > top.length) {
    lines.push(`... ${result.issueCount - top.length} more issue(s) omitted.`);
  }
  if (result.truncated) {
    lines.push(`... [truncated: ${result.truncatedReasons.join("+")}]`);
  }
  return lines.join("\n");
}
