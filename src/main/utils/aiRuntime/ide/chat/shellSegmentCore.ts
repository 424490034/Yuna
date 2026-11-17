/**
 * shell 命令分段审批分析纯核心。
 * 把复合命令拆成独立段，按段识别高危模式与需审批段，
 * 并给出审批范围（整条 / 指定段 / 无需审批）。
 * 结构化解析失败时一律按整条命令处理，不放宽既有安全边界。
 * 无 IO / 无事件，便于单测。
 */

import { detectCriticalShellCommand } from './commandCriticalGuard';
import { extractLiteralAndChainSegments } from './shellLiteralChainCore';
import { extractFlatShellCommandSegments } from './shellTokenizeCore';
import { hasShellControlSyntax } from './shellControlSyntaxCore';

/** shell 执行类工具名（含历史别名）：命令正文需分段裁决 */
export const SHELL_EXECUTION_TOOL_NAMES: ReadonlySet<string> = new Set([
  'run_command',
  'terminal',
  'Bash',
  'executeCommand',
  'openCmd',
  'openPowerShell',
  'openProjectTerminal',
]);

/** 判定工具名是否 shell 执行类 */
export function isShellExecutionToolName(toolName: string): boolean {
  return SHELL_EXECUTION_TOOL_NAMES.has(toolName);
}

/** 低风险命令白名单（单段判定；复合命令不参与整条免审） */
export function isSafeShellSegmentForAutoApprove(segment: string): boolean {
  const command = segment.trim();
  if (!command) return false;
  if (/^git\s+(status|diff|log|branch|show|remote\s+-v)\b/i.test(command)) return true;
  if (/^(npm|pnpm|yarn|bun)\s+(test|run\s+test|run\s+lint|run\s+build|version)\b/i.test(command)) {
    return true;
  }
  if (/^(npx|pnpm\s+dlx)\s+eslint\b/i.test(command)) return true;
  return false;
}

/** 判定文本是否命中高危模式（引号内文本按危险守卫口径屏蔽） */
export function matchesCriticalShellPattern(text: string): boolean {
  return detectCriticalShellCommand(text) !== null;
}

/** 分段结果 */
export interface ShellCommandSegment {
  /** 段原文（保留引号与转义） */
  text: string;
  /** 该段经管道承接上一段输出 */
  pipedStdin: boolean;
  /** 命中高危模式 */
  critical: boolean;
  /** 不在低风险白名单内（需审批候选） */
  risky: boolean;
}

/** 审批范围：none 无需；segment 指定段；whole 整条不可分 */
export type ShellApprovalScope = 'none' | 'segment' | 'whole';

/** 整条命令分段分析结论 */
export interface ShellCommandAnalysis {
  segments: ShellCommandSegment[];
  /** 含 shell 控制语法 */
  compound: boolean;
  /** 含控制语法但无法安全拆分 */
  unparseable: boolean;
  /** 可安全逐段判定的字面量 && 链 */
  literalChain: boolean;
  /** 命中高危模式 */
  critical: boolean;
  /** 命中高危模式的段下标 */
  criticalSegments: number[];
  /** 需审批的段下标 */
  riskySegments: number[];
  /** 高危说明（首个命中模式） */
  criticalReason?: string;
  approvalScope: ShellApprovalScope;
}

/** 空命令分析结论 */
function emptyAnalysis(): ShellCommandAnalysis {
  return {
    segments: [],
    compound: false,
    unparseable: false,
    literalChain: false,
    critical: false,
    criticalSegments: [],
    riskySegments: [],
    approvalScope: 'none',
  };
}

/** 构造单段分析结论 */
function singleSegmentAnalysis(
  text: string,
  critical: boolean,
  risky: boolean,
  compound: boolean,
  unparseable: boolean,
): ShellCommandAnalysis {
  return {
    segments: [{ text, pipedStdin: false, critical, risky }],
    compound,
    unparseable,
    literalChain: false,
    critical,
    criticalSegments: critical ? [0] : [],
    riskySegments: risky ? [0] : [],
    ...(critical ? { criticalReason: '命令包含高危模式' } : {}),
    approvalScope: critical || risky ? 'whole' : 'none',
  };
}

/**
 * 分析一条 shell 命令：
 * 单段命令按整条判定；复合命令逐段判定并标记高危/需审批段；
 * 无法拆分时保留整条判定，避免分段逻辑造成放行缺口。
 */
export function analyzeShellCommand(command: string): ShellCommandAnalysis {
  const text = command.trim();
  if (!text) return emptyAnalysis();
  const compound = hasShellControlSyntax(text);
  const wholeCriticalReason = detectCriticalShellCommand(text);
  const wholeCritical = wholeCriticalReason !== null;
  const wholeRisky = !isSafeShellSegmentForAutoApprove(text);

  if (!compound) {
    return singleSegmentAnalysis(text, wholeCritical, wholeRisky, false, false);
  }

  const flat = extractFlatShellCommandSegments(text);
  if (flat.length === 0) {
    // info 无法拆分（子 shell/命令替换/heredoc 等）：整条保留，仍按高危模式判定
    return singleSegmentAnalysis(text, wholeCritical, true, true, true);
  }

  const segments: ShellCommandSegment[] = flat.map((segment) => {
    const critical = matchesCriticalShellPattern(segment.text);
    // info 段内仍含控制语法（重定向/展开等）时不能视为低风险，必须整段审批
    const segmentSafe =
      isSafeShellSegmentForAutoApprove(segment.text) &&
      !hasShellControlSyntax(segment.text);
    return {
      text: segment.text,
      pipedStdin: segment.pipedStdin,
      critical,
      risky: !critical && !segmentSafe,
    };
  });
  const criticalSegments = segments.flatMap((segment, index) =>
    segment.critical ? [index] : [],
  );
  const riskySegments = segments.flatMap((segment, index) =>
    segment.risky ? [index] : [],
  );
  const critical = wholeCritical || criticalSegments.length > 0;
  return {
    segments,
    compound: true,
    unparseable: false,
    literalChain: extractLiteralAndChainSegments(text) !== null,
    critical,
    criticalSegments,
    riskySegments,
    ...(critical
      ? { criticalReason: wholeCriticalReason ?? '命令包含高危模式' }
      : {}),
    approvalScope:
      critical || riskySegments.length > 0
        ? 'segment'
        : 'none',
  };
}
