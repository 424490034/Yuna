// info 编程 CLI 域诊断检查（托管工具健康 / Claude 登录态）
// info 结论驱动设置页提示：用户可据此定位「工具装坏了」与「未登录」两类高频问题

import { BinaryManager } from '../../binary/BinaryManager';
import { isReportedVersionMismatch } from '../../binary/selfReportedVersion';
import { BinaryPreferenceStore } from '../../nodeServer/store/ai/binaryPreference';
import { CODE_CLI_TOOL_PRESETS } from '../../../../shared/data/presets/codeCliTools';
import type {
  CodeCliDoctorCheckResult,
  CodeCliDoctorReport,
} from '../../../../shared/types/codeCli';
import { checkClaudeLogin } from './claudeLogin';

// info 结论类型定义在共享层（渲染层与主进程共用）
export type {
  CodeCliDoctorCheckResult,
  CodeCliDoctorDetailVariant,
  CodeCliDoctorEvidence,
  CodeCliDoctorReport,
  CodeCliDoctorStatus,
} from '../../../../shared/types/codeCli';

// info 操作中的安装状态（安装/升级进行时不判定为损坏，避免误报）
const IN_FLIGHT_STATUSES = new Set(['installing', 'updating']);

/**
 * 检查托管工具的安装健康度。
 * 判定顺序：
 * 1. 存在状态未知的工具 → 清单不完整（fail）
 * 2. 存在安装/升级中的工具 → 操作仍在进行（warn）
 * 3. 存在应用事实为 broken 的工具 → 安装损坏（warn，可重装修复）
 * 4. 其余 → pass
 */
export async function checkManagedTools(): Promise<CodeCliDoctorCheckResult> {
  const snapshots = await BinaryManager.getToolSnapshots();
  const states = await BinaryPreferenceStore.getToolStates();
  const names = Object.keys(snapshots);

  // info 清单不完整：存在无法确认状态的工具，任何结论都不可靠
  const unknownTools = names.filter(
    (name) => snapshots[name]?.fact.status === 'unknown',
  );
  if (unknownTools.length > 0) {
    return {
      id: 'managed-tools',
      status: 'fail',
      detail: 'inventory-incomplete',
      message: '无法确认部分工具的安装状态，诊断结果不可靠',
      tools: unknownTools,
    };
  }

  // info 操作进行中：安装/升级未结束时不做损坏判定
  const inFlightTools = names.filter((name) => {
    const status = states[name]?.installStatus;
    return status !== undefined && IN_FLIGHT_STATUSES.has(status);
  });
  if (inFlightTools.length > 0) {
    return {
      id: 'managed-tools',
      status: 'warn',
      detail: 'operation-in-flight',
      message: '有工具正在安装或升级，请等待完成后再诊断',
      tools: inFlightTools,
    };
  }

  // info 安装损坏：应用事实为 broken（多版本残留 / 目标版本未命中）
  const brokenTools = names.filter(
    (name) => snapshots[name]?.fact.status === 'broken',
  );
  if (brokenTools.length > 0) {
    return {
      id: 'managed-tools',
      status: 'warn',
      detail: 'broken-install',
      message: `检测到 ${brokenTools.length} 个工具的安装不完整，建议重新安装`,
      tools: brokenTools,
      evidence: brokenTools.map((name) => ({
        key: name,
        value: snapshots[name]?.version ?? 'unknown',
      })),
    };
  }

  // info 版本不符：安装槽版本与二进制自报版本不一致（原生二进制被替换）
  const mismatchedTools = names.filter((name) => {
    const state = states[name];
    if (!state?.reportedVersion || !state.version) return false;
    return isReportedVersionMismatch(state.version, state.reportedVersion);
  });
  if (mismatchedTools.length > 0) {
    return {
      id: 'managed-tools',
      status: 'warn',
      detail: 'version-mismatch',
      message: `检测到 ${mismatchedTools.length} 个工具的实际版本与安装记录不一致，建议重新安装`,
      tools: mismatchedTools,
      evidence: mismatchedTools.map((name) => ({
        key: name,
        value: `记录 ${states[name]?.version} / 实际 ${states[name]?.reportedVersion}`,
      })),
    };
  }

  return {
    id: 'managed-tools',
    status: 'pass',
    message: '全部托管工具安装状态正常',
  };
}

/**
 * 检查 Claude Code 登录态。
 * 仅在 Claude Code 已安装（托管或系统安装）时检查：
 * 未安装不构成问题（用户可随时安装），已安装但未登录会导致启动后无法对话。
 */
export async function checkClaudeCodeLogin(): Promise<CodeCliDoctorCheckResult> {
  const preset = CODE_CLI_TOOL_PRESETS.find(
    (item) => item.id === 'claude-code',
  );
  if (!preset) {
    return {
      id: 'claude-login',
      status: 'pass',
      message: '未配置 Claude Code 工具',
    };
  }

  // info 已安装判定：应用事实为 applied 才需要检查登录态
  const snapshots = await BinaryManager.getToolSnapshots();
  const fact = snapshots[preset.id]?.fact;
  if (fact?.status !== 'applied') {
    return {
      id: 'claude-login',
      status: 'pass',
      message: '未检测到已安装的 Claude Code，无需检查登录态',
    };
  }

  const login = await checkClaudeLogin();
  if (login.loggedIn) {
    return {
      id: 'claude-login',
      status: 'pass',
      message: 'Claude Code 已登录',
      evidence: [{ key: 'source', value: login.source }],
    };
  }

  return {
    id: 'claude-login',
    status: 'warn',
    detail: 'not-logged-in',
    message: 'Claude Code 已安装但未登录，启动后可能无法对话',
    evidence: [{ key: 'source', value: login.source }],
  };
}

/** 执行全部 CLI 域诊断检查 */
export async function runCodeCliDoctor(): Promise<CodeCliDoctorReport> {
  const checks = await Promise.all([checkManagedTools(), checkClaudeCodeLogin()]);
  return { checkedAt: Date.now(), checks };
}
