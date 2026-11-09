/**
 * reviewResultCore — 审查结果解析与聚合纯核心（无 IO）。
 *
 * 负责解析单个审查代理的文本产出（结论行 + 逐条问题），
 * 合并多代理结果并按严重级门槛判定是否阻断。
 */

/** 问题优先级：0 阻断发布 / 1 下轮修复 / 2 后续修复 / 3 可选 */
export type ReviewFindingPriority = 0 | 1 | 2 | 3;

/** 单条审查问题 */
export interface ReviewFinding {
  /** 优先级 */
  priority: ReviewFindingPriority;
  /** 置信度（0-1） */
  confidence: number;
  /** 文件与行号范围（如 src/a.ts:10-20） */
  location: string;
  /** 标题 */
  title: string;
  /** 影响说明 */
  body: string;
}

/** 审查结论 */
export type ReviewVerdict = 'approved' | 'revision_needed' | 'unknown';

/** 单个审查代理的解析结果 */
export interface ReviewerResult {
  /** 结论 */
  verdict: ReviewVerdict;
  /** 问题列表 */
  findings: ReviewFinding[];
  /** 结论摘要 */
  summary: string;
}

/** 聚合后的审查结果 */
export interface ReviewResult extends ReviewerResult {
  /** 已归并的代理数量 */
  reviewerCount: number;
}

/** 逐条问题行格式：- P1 | 0.82 | src/a.ts:10-20 | 标题 | 影响说明 */
const FINDING_LINE_RE =
  /^\s*(?:[-*•]|\d+[.)])?\s*P([0-3])\s*\|\s*([^|]+?)\s*\|\s*([^|]+?)\s*\|\s*([^|]+?)\s*\|\s*(.+)$/i;

/** 优先级门槛 */
export type ReviewGate = 'P0' | 'P1' | 'P2' | 'P3';

/** 优先级门槛对应允许的最高优先级 */
const GATE_MAX_PRIORITY: Record<ReviewGate, ReviewFindingPriority> = {
  P0: 0,
  P1: 1,
  P2: 2,
  P3: 3,
};

/** 解析优先级字符为数字（非法返回 null） */
function parsePriority(raw: string): ReviewFindingPriority | null {
  const value = Number(raw);
  return value === 0 || value === 1 || value === 2 || value === 3 ? value : null;
}

/** 解析置信度并夹取到 0-1（非法返回 0.5） */
function parseConfidence(raw: string): number {
  const value = Number(raw);
  if (!Number.isFinite(value)) {
    return 0.5;
  }
  return Math.min(1, Math.max(0, value));
}

/** 解析结论行：锚定优先，未命中仅做 NEEDS_REVISION 宽松兜底 */
export function parseReviewerVerdict(text: string): ReviewVerdict {
  if (/(?:^|\n)\s*(?:>?\s*)?###\s*Verdict:\s*NEEDS_REVISION/im.test(text)) {
    return 'revision_needed';
  }
  if (/(?:^|\n)\s*(?:>?\s*)?###\s*Verdict:\s*APPROVED/im.test(text)) {
    return 'approved';
  }
  if (/NEEDS_REVISION/i.test(text)) {
    return 'revision_needed';
  }
  return 'unknown';
}

/** 判定问题是否达到阻断门槛 */
export function findingReachesGate(finding: ReviewFinding, gate: ReviewGate): boolean {
  return finding.priority <= GATE_MAX_PRIORITY[gate];
}

/** 解析单个审查代理输出 */
export function parseReviewerOutput(raw: string): ReviewerResult {
  const text = raw ?? '';
  const findings: ReviewFinding[] = [];
  const summaryLines: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    const match = FINDING_LINE_RE.exec(line);
    if (match) {
      const priority = parsePriority(match[1]);
      if (priority !== null) {
        findings.push({
          priority,
          confidence: parseConfidence(match[2]),
          location: match[3].trim(),
          title: match[4].trim(),
          body: match[5].trim(),
        });
      }
      continue;
    }
    // 结论行与标题行不进入摘要
    if (/^\s*(?:#+\s*)?verdict\s*:/i.test(line) || /^\s*#+\s*/.test(line)) {
      continue;
    }
    summaryLines.push(line);
  }
  const explicit = parseReviewerVerdict(text);
  const hasBlocking = findings.some((finding) => finding.priority <= 1);
  const verdict: ReviewVerdict = explicit === 'unknown' ? (hasBlocking ? 'revision_needed' : 'approved') : explicit;
  return {
    verdict,
    findings,
    summary: summaryLines.join('\n').trim().slice(0, 2_000),
  };
}

/** 问题指纹（用于跨代理去重） */
function findingKey(finding: ReviewFinding): string {
  return `${finding.location.toLowerCase()}|${finding.title.toLowerCase()}`;
}

/** 合并多个审查代理结果：按指纹去重，严重级升序、置信度降序 */
export function mergeReviewerResults(results: ReadonlyArray<ReviewerResult>): ReviewResult {
  const byKey = new Map<string, ReviewFinding>();
  for (const result of results) {
    for (const finding of result.findings) {
      const key = findingKey(finding);
      const existing = byKey.get(key);
      if (
        !existing ||
        finding.priority < existing.priority ||
        (finding.priority === existing.priority && finding.confidence > existing.confidence)
      ) {
        byKey.set(key, finding);
      }
    }
  }
  const findings = [...byKey.values()].sort(
    (left, right) => left.priority - right.priority || right.confidence - left.confidence,
  );
  const hasRevision = results.some((result) => result.verdict === 'revision_needed');
  const hasBlocking = findings.some((finding) => finding.priority <= 1);
  const verdict: ReviewVerdict = hasRevision || hasBlocking ? 'revision_needed' : 'approved';
  const summary = [...new Set(results.map((result) => result.summary).filter((item) => item.length > 0))]
    .join('\n\n')
    .slice(0, 4_000);
  return { verdict, findings, summary, reviewerCount: results.length };
}

/** 判定聚合结果是否达到阻断门槛 */
export function reviewFailsGate(result: ReviewResult, gate: ReviewGate): boolean {
  if (result.verdict === 'revision_needed' && result.findings.length === 0) {
    return true;
  }
  return result.findings.some((finding) => findingReachesGate(finding, gate));
}

/** 报告格式化的范围统计 */
export interface ReviewReportScope {
  /** 参与审查文件数 */
  fileCount: number;
  /** 新增行数 */
  totalAdded: number;
  /** 删除行数 */
  totalRemoved: number;
  /** 排除文件数 */
  excludedCount: number;
  /** 失败分片数（>0 时提示结论不完整） */
  failedGroups?: number;
}

/** 把聚合结果渲染为 Markdown 报告（失败时附修复确认提示） */
export function formatReviewReport(result: ReviewResult, scope: ReviewReportScope): string {
  const lines: string[] = [];
  lines.push(result.verdict === 'revision_needed' ? '### 审查结论：需修复' : '### 审查结论：通过');
  lines.push(
    `审查范围：${scope.fileCount} 个文件，+${scope.totalAdded}/-${scope.totalRemoved}；已排除 ${scope.excludedCount} 个无关文件。`,
  );
  if ((scope.failedGroups ?? 0) > 0) {
    lines.push(`注意：${scope.failedGroups} 个分片审查失败，结论可能不完整。`);
  }
  if (result.findings.length === 0) {
    lines.push('', '未发现阻断性问题。');
  } else {
    lines.push('');
    for (const finding of result.findings) {
      lines.push(
        `- [P${finding.priority}] ${finding.title}（${finding.location}，置信度 ${finding.confidence.toFixed(2)}）`,
      );
      if (finding.body) {
        lines.push(`  ${finding.body}`);
      }
    }
  }
  if (result.verdict === 'revision_needed') {
    lines.push('', '如需修复 P0/P1 问题，请回复「修复」。');
  }
  return lines.join('\n');
}

