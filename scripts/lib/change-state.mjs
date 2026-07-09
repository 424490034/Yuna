/**
 * 变更状态文件（.change.yaml）读写工具
 *
 * 轻量状态文件，借鉴 impetus `.impetus.yaml`，用于支持断点恢复和自动化阶段流转。
 * 与 impetus 的 23 字段状态机相比，本项目精简为 7 个核心字段：
 *   phase          - 当前阶段（proposing/designing/awaiting-review/developing/verifying/done）
 *   governance     - 治理模式（auto/hybrid/manual），控制是否走人工评审门控
 *   complexity     - 任务复杂度（low/medium/high），影响 governance 推荐
 *   review_profile - 评审门禁档位（standard/strict/security/architecture），控制 PR 评审检查项
 *   updated_at     - 最后更新日期（YYYY-MM-DD）
 *   verified       - 是否已通过功能验收
 *   archived       - 是否已归档（归档后从活跃列表移除）
 *
 * 治理模式说明：
 *   auto   - 全自动流转，CI 门控仅覆盖 lint/typecheck/test/docs:lint，跳过人工评审
 *   hybrid - 关键节点人工确认（design→dev, dev→verify），其余自动
 *   manual - 完整五角色评审门控（当前默认模式，用于高风险变更）
 *
 * 评审门禁说明（借鉴 impetus review_profile）：
 *   standard    - 标准评审（必须审查人通过 + 无阻塞评论）
 *   strict      - 严格评审（2+ 审查人通过 + 所有建议闭环 + 覆盖率达标）
 *   security    - 安全评审（standard + 安全检查清单）
 *   architecture - 架构评审（standard + 架构检查清单）
 *
 * 状态文件位于每个变更目录下：openspec/changes/{变更名}/.change.yaml
 */

import { readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { parse, stringify } from 'yaml';

/* 状态文件名 */
const STATE_FILE = '.change.yaml';

/* 合法阶段枚举（按生命周期顺序） */
export const VALID_PHASES = [
  'proposing',        // 提案中（proposal.md 撰写阶段）
  'designing',        // 设计中（design.md / specs/ 撰写阶段）
  'awaiting-review',  // 待评审门控（设计文档齐全，等待用户评审）
  'developing',       // 开发中（按 tasks.md 执行）
  'verifying',        // 验证中（功能验收/集成验收）
  'done',             // 已完成（验收通过，未归档）
];

/* 合法治理模式枚举 */
export const VALID_GOVERNANCE = ['auto', 'hybrid', 'manual'];

/* 合法复杂度枚举 */
export const VALID_COMPLEXITIES = ['low', 'medium', 'high'];

/* 合法评审门禁枚举 */
export const VALID_REVIEW_PROFILES = ['standard', 'strict', 'security', 'architecture'];

/* 治理模式说明 */
export const GOVERNANCE_LABELS = {
  auto: '全自动（仅 CI 门控，跳过人工评审）',
  hybrid: '混合（关键节点人工确认，其余自动）',
  manual: '人工评审（完整五角色门控 + 评审签字）',
};

/* 评审门禁说明 */
export const REVIEW_PROFILE_LABELS = {
  standard: '标准评审（必须审查人通过 + 无阻塞评论）',
  strict: '严格评审（2+ 审查人通过 + 所有建议闭环 + 覆盖率达标）',
  security: '安全评审（standard + 安全检查清单）',
  architecture: '架构评审（standard + 架构检查清单）',
};

/* 默认值 */
export const DEFAULT_PHASE = 'proposing';
export const DEFAULT_GOVERNANCE = 'auto';
export const DEFAULT_COMPLEXITY = 'medium';
export const DEFAULT_REVIEW_PROFILE = 'standard';

/**
 * 根据复杂度推荐治理模式
 * @param {'low'|'medium'|'high'} complexity
 * @returns {'auto'|'hybrid'|'manual'} 推荐模式
 */
export function suggestGovernance(complexity) {
  switch (complexity) {
    case 'low': return 'auto';
    case 'medium': return 'hybrid';
    case 'high': return 'manual';
    default: return 'auto';
  }
}

/**
 * 读取变更状态文件
 * @param {string} changeDir - 变更目录绝对路径
 * @returns {Promise<{
 *   phase: string,
 *   governance: string,
 *   complexity: string,
 *   review_profile: string,
 *   updated_at: string,
 *   verified: boolean,
 *   archived: boolean
 * } | null>}
 *   解析成功返回状态对象；文件不存在或解析失败返回 null
 */
export async function readChangeState(changeDir) {
  const filePath = join(changeDir, STATE_FILE);
  if (!existsSync(filePath)) return null;

  try {
    const content = await readFile(filePath, 'utf8');
    const data = parse(content);
    if (!data || typeof data !== 'object') return null;

    /* 校验 phase 合法性 */
    if (data.phase && !VALID_PHASES.includes(data.phase)) {
      console.warn(`\x1b[33m[change-state] 警告：${STATE_FILE} 的 phase "${data.phase}" 不合法，忽略。\x1b[0m`);
      return null;
    }

    /* 校验 governance 合法性 */
    if (data.governance && !VALID_GOVERNANCE.includes(data.governance)) {
      console.warn(`\x1b[33m[change-state] 警告：${STATE_FILE} 的 governance "${data.governance}" 不合法，回退 auto。\x1b[0m`);
    }

    /* 校验 complexity 合法性 */
    if (data.complexity && !VALID_COMPLEXITIES.includes(data.complexity)) {
      console.warn(`\x1b[33m[change-state] 警告：${STATE_FILE} 的 complexity "${data.complexity}" 不合法，回退 low。\x1b[0m`);
    }

    /* 校验 review_profile 合法性 */
    if (data.review_profile && !VALID_REVIEW_PROFILES.includes(data.review_profile)) {
      console.warn(`\x1b[33m[change-state] 警告：${STATE_FILE} 的 review_profile "${data.review_profile}" 不合法，回退 standard。\x1b[0m`);
    }

    return {
      phase: data.phase || DEFAULT_PHASE,
      governance: VALID_GOVERNANCE.includes(data.governance) ? data.governance : DEFAULT_GOVERNANCE,
      complexity: VALID_COMPLEXITIES.includes(data.complexity) ? data.complexity : DEFAULT_COMPLEXITY,
      review_profile: VALID_REVIEW_PROFILES.includes(data.review_profile) ? data.review_profile : DEFAULT_REVIEW_PROFILE,
      updated_at: data.updated_at || '',
      verified: Boolean(data.verified),
      archived: Boolean(data.archived),
    };
  } catch (err) {
    console.warn(`\x1b[33m[change-state] 警告：${STATE_FILE} 解析失败 — ${err.message}\x1b[0m`);
    return null;
  }
}

/**
 * 写入变更状态文件（全量覆盖）
 * @param {string} changeDir - 变更目录绝对路径
 * @param {Partial<{
 *   phase: string,
 *   governance: string,
 *   complexity: string,
 *   review_profile: string,
 *   updated_at: string,
 *   verified: boolean,
 *   archived: boolean
 * }>} partial
 *   传入需要更新的字段，其余字段保留原值（文件不存在则创建）
 * @returns {Promise<void>}
 */
export async function writeChangeState(changeDir, partial) {
  /* 读取现有状态作为基底 */
  const existing = await readChangeState(changeDir);
  const today = new Date().toISOString().slice(0, 10);

  /* 合并字段 */
  const next = {
    phase: partial.phase || existing?.phase || DEFAULT_PHASE,
    governance: partial.governance || existing?.governance || DEFAULT_GOVERNANCE,
    complexity: partial.complexity || existing?.complexity || DEFAULT_COMPLEXITY,
    review_profile: partial.review_profile || existing?.review_profile || DEFAULT_REVIEW_PROFILE,
    updated_at: partial.updated_at || today,
    verified: partial.verified !== undefined ? partial.verified : existing?.verified || false,
    archived: partial.archived !== undefined ? partial.archived : existing?.archived || false,
  };

  /* 校验 phase 合法性 */
  if (!VALID_PHASES.includes(next.phase)) {
    throw new Error(`非法 phase 值："${next.phase}"，合法值：${VALID_PHASES.join(' / ')}`);
  }

  /* 校验 governance 合法性 */
  if (next.governance && !VALID_GOVERNANCE.includes(next.governance)) {
    throw new Error(`非法 governance 值："${next.governance}"，合法值：${VALID_GOVERNANCE.join(' / ')}`);
  }

  /* 校验 review_profile 合法性 */
  if (next.review_profile && !VALID_REVIEW_PROFILES.includes(next.review_profile)) {
    throw new Error(`非法 review_profile 值："${next.review_profile}"，合法值：${VALID_REVIEW_PROFILES.join(' / ')}`);
  }

  /* 序列化并写入（添加头部注释） */
  const header = [
    '# 变更工作流状态（由脚本自动维护，支持断点恢复）',
    `# 合法 phase：${VALID_PHASES.join(' / ')}`,
    `# 治理模式：${Object.entries(GOVERNANCE_LABELS).map(([k, v]) => `${k}=${v}`).join(' | ')}`,
    `# 评审门禁：${Object.entries(REVIEW_PROFILE_LABELS).map(([k, v]) => `${k}=${v}`).join(' | ')}`,
    `# 最后更新：${next.updated_at}`,
    '',
  ].join('\n');

  const body = stringify(next, { lineWidth: 0 });
  const filePath = join(changeDir, STATE_FILE);
  await writeFile(filePath, header + body, 'utf8');
}

/**
 * 推进变更到下一阶段（带前置校验）
 * @param {string} changeDir - 变更目录绝对路径
 * @param {string} targetPhase - 目标阶段
 * @returns {Promise<{ok: boolean, error?: string}>}
 */
export async function advancePhase(changeDir, targetPhase) {
  if (!VALID_PHASES.includes(targetPhase)) {
    return { ok: false, error: `非法阶段：${targetPhase}` };
  }

  /* 归档前置校验：必须 verified=true */
  const state = await readChangeState(changeDir);
  if (targetPhase === 'done' && state && !state.verified) {
    return { ok: false, error: '推进到 done 前必须先完成功能验收（verified: true）' };
  }

  await writeChangeState(changeDir, { phase: targetPhase });
  return { ok: true };
}

/**
 * 自动推进变更到下一阶段（auto 模式用，跳过人工门控）
 * 仅 auto 模式允许；hybrid/manual 模式需人工调用 advancePhase
 *
 * @param {string} changeDir - 变更目录绝对路径
 * @returns {Promise<{ok: boolean, error?: string, from?: string, to?: string}>}
 */
export async function autoAdvancePhase(changeDir) {
  const state = await readChangeState(changeDir);
  if (!state) {
    return { ok: false, error: '状态文件不存在，无法自动推进' };
  }

  /* 仅 auto 模式允许自动推进 */
  if (state.governance !== 'auto') {
    return { ok: false, error: `治理模式为 "${state.governance}"，不允许自动推进（仅 auto 模式支持）` };
  }

  const phaseOrder = VALID_PHASES;
  const currentIdx = phaseOrder.indexOf(state.phase);

  /* 已完成或已归档，无需推进 */
  if (state.phase === 'done' || state.archived) {
    return { ok: false, error: '变更已结束，无需推进' };
  }

  /* 最后一阶段，无法推进 */
  if (currentIdx >= phaseOrder.length - 1) {
    return { ok: false, error: '已是最终阶段' };
  }

  const nextPhase = phaseOrder[currentIdx + 1];

  /* 前置校验 */
  if (nextPhase === 'done' && !state.verified) {
    return { ok: false, error: '推进到 done 前必须先完成功能验收（verified: true）' };
  }

  /* 推进 */
  await writeChangeState(changeDir, { phase: nextPhase });
  return { ok: true, from: state.phase, to: nextPhase };
}
