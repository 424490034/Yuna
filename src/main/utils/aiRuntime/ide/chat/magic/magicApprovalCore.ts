/**
 * magicApprovalCore — 逐文件 magic 审批接线核心。
 *
 * 复用现有写类审批门与审批卡通道：每个文件先按 `edit_file` 权限规则判定，
 * 需要询问时经既有 `tool_approval_request` 卡片确认，拒绝只影响该文件。
 */

import type { MagicSection } from './magicSectionsCore';

/** 审批门结论（与 IDE 权限门同形） */
export interface MagicApprovalGateDecision {
  /** 放行 / 询问 / 拒绝 */
  action: 'pass' | 'ask' | 'reject';
}

/** 单文件审批输入 */
export interface MagicApprovalTarget {
  /** 载荷段落 */
  section: MagicSection;
  /** 受控绝对路径 */
  absolutePath: string;
  /** 工作区展示路径 */
  relativePath: string;
}

/** 审批卡请求（复用现有工具审批卡字段） */
export interface MagicApprovalCardRequest {
  /** 工具名（沿用写类审批卡片语义） */
  toolName: 'edit_file';
  /** 审批卡展示路径 */
  path: string;
  /** 可读动作摘要 */
  detail: string;
  /** 会话审批记忆键入参 */
  args: { path: string };
}

/** 逐文件审批依赖（由 IDE 工具装配层注入真实门与等待器） */
export interface MagicApprovalDeps {
  /** 权限门判定 */
  resolveGate: (toolName: 'edit_file', args: { path: string }) => MagicApprovalGateDecision;
  /** 现有审批等待器 */
  waitApproval: (request: MagicApprovalCardRequest) => Promise<boolean>;
  /** 规范文件键派生（approve-for-session 跨写法命中） */
  approvalKeyForPath: (absolutePath: string) => string;
  /** 续跑门一次性消费 */
  consumeResume?: () => boolean | undefined;
  /** 用户拒绝回调（计入连续失败） */
  onReject?: () => void;
}

/** 审批卡摘要最大长度 */
const DETAIL_MAX_CHARS = 180;

/**
 * 生成审批卡摘要：压缩空白并截断，避免整段自然语言撑爆卡片。
 * @param change 自然语言改动
 * @returns 单行摘要
 */
export function buildMagicApprovalDetail(change: string): string {
  const compact = change.replace(/\s+/g, ' ').trim();
  if (compact.length <= DETAIL_MAX_CHARS) {
    return `magic 改动：${compact}`;
  }
  return `magic 改动：${compact.slice(0, DETAIL_MAX_CHARS)}…`;
}

/**
 * 构造逐文件审批器：规则放行直接通过，拒绝直接拒绝，其余走现有审批卡。
 * @param deps 审批依赖
 * @returns 逐文件审批函数
 */
export function createMagicSectionApprover(
  deps: MagicApprovalDeps,
): (target: MagicApprovalTarget) => Promise<boolean> {
  return async (target) => {
    const gate = deps.resolveGate('edit_file', { path: target.relativePath });
    if (gate.action === 'pass') {
      return true;
    }
    if (gate.action === 'reject') {
      deps.onReject?.();
      return false;
    }
    const resumed = deps.consumeResume?.();
    if (resumed !== undefined) {
      if (!resumed) {
        deps.onReject?.();
      }
      return resumed;
    }
    const approved = await deps.waitApproval({
      toolName: 'edit_file',
      path: target.relativePath,
      detail: buildMagicApprovalDetail(target.section.change),
      args: { path: deps.approvalKeyForPath(target.absolutePath) },
    });
    if (!approved) {
      deps.onReject?.();
    }
    return approved;
  };
}
