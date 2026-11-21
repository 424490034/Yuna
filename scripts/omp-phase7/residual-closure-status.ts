import path from 'node:path';
import { isEvidenceUsable, normalizePath, statSafe } from './acceptance-fs';
import type { Phase7Residual, Phase7UnitStatus } from './types';
import type {
  Phase7UnitLike,
  ResidualClosureItem,
  ResidualClosureSummary,
  ResidualClosureUnitView,
} from './residual-closure-types';

/** 范围暂缓单元 ID 集合。 */
const DEFERRED_UNIT_IDS = new Set(['phase7:WS-71', 'phase7:WS-76']);

/** 范围暂缓残余类型集合。 */
const DEFERRED_TYPES = new Set(['范围暂缓']);

/** 拆分负责工作流文本。 */
function splitOwnerTokens(owner: string): string[] {
  return owner
    .split(/[/、,，]+/)
    .map((token) => token.trim())
    .filter((token) => token.length > 0);
}

/** 归一化单个负责工作流标记。 */
function normalizeOwnerToken(token: string, previous?: string): string | undefined {
  /** 六期工作流标记。 */
  const phase6 = /^六期\s*([A-Za-z0-9]+)$/.exec(token);
  if (phase6?.[1]) {
    return `WS-${phase6[1].toUpperCase()}`;
  }
  /** WS 标记。 */
  const ws = /WS-([A-Z0-9]+)/i.exec(token);
  if (ws?.[1]) {
    return `WS-${ws[1].toUpperCase()}`;
  }
  if (/^\d{1,2}$/.test(token) && previous?.startsWith('WS-')) {
    return `WS-${token}`;
  }
  /** 七期序号标记。 */
  const phase7 = /^(\d+)\./.exec(token);
  if (phase7?.[1]) {
    return `WS-${phase7[1]}`;
  }
  return undefined;
}

/** 解析负责工作流为单元键列表。 */
export function resolveOwnerKeys(owner: string): string[] {
  /** 已解析键。 */
  const keys: string[] = [];
  /** 上一个已解析键。 */
  let previous: string | undefined;
  for (const token of splitOwnerTokens(owner)) {
    /** 当前键。 */
    const key = normalizeOwnerToken(token, previous);
    if (!key) {
      continue;
    }
    previous = key;
    if (!keys.includes(key)) {
      keys.push(key);
    }
  }
  return keys;
}

/** 去掉单元 ID 的阶段前缀。 */
function unitKey(unitId: string): string {
  /** 冒号位置。 */
  const index = unitId.indexOf(':');
  return index >= 0 ? unitId.slice(index + 1) : unitId;
}

/** 检查单个证据路径分类。 */
function classifyEvidence(root: string, evidence: string): 'ok' | 'missing' | 'empty' {
  /** 证据绝对路径。 */
  const target = path.join(root, evidence);
  if (!statSafe(target)) {
    return 'missing';
  }
  return isEvidenceUsable(root, evidence) ? 'ok' : 'empty';
}

/** 构建关联单元视图。 */
function inspectUnit(root: string, unit: Phase7UnitLike): ResidualClosureUnitView {
  /** 可用证据。 */
  const evidenceOk: string[] = [];
  /** 缺失证据。 */
  const evidenceMissing: string[] = [];
  /** 空证据。 */
  const evidenceEmpty: string[] = [];
  for (const evidence of unit.evidencePaths) {
    /** 证据分类。 */
    const category = classifyEvidence(root, evidence);
    /** 归一化证据路径。 */
    const normalized = normalizePath(evidence);
    if (category === 'ok') {
      evidenceOk.push(normalized);
    } else if (category === 'missing') {
      evidenceMissing.push(normalized);
    } else {
      evidenceEmpty.push(normalized);
    }
  }
  /** 已找到的本仓候选。 */
  const localFound: string[] = [];
  /** 缺失的本仓候选。 */
  const localMissing: string[] = [];
  for (const candidate of unit.localCandidates) {
    /** 归一化候选路径。 */
    const normalized = normalizePath(candidate);
    if (statSafe(path.join(root, candidate))) {
      localFound.push(normalized);
    } else {
      localMissing.push(normalized);
    }
  }
  return {
    unitId: unit.id,
    title: unit.title,
    status: unit.status,
    evidenceOk,
    evidenceMissing,
    evidenceEmpty,
    localFound,
    localMissing,
  };
}

/** 汇总单元状态文本。 */
function summarizeStatuses(units: Phase7UnitLike[]): string {
  /** 状态计数。 */
  const counts = new Map<Phase7UnitStatus, number>();
  for (const unit of units) {
    counts.set(unit.status, (counts.get(unit.status) ?? 0) + 1);
  }
  return [...counts.entries()].map(([status, count]) => `${status}:${count}`).join(', ');
}

/** 评估单条残余的收口状态。 */
export function evaluateResidual(args: {
  root: string;
  residual: Phase7Residual;
  units: Phase7UnitLike[];
}): ResidualClosureItem {
  /** 解析后的负责键。 */
  const owners = resolveOwnerKeys(args.residual.owner);
  /** 负责键集合。 */
  const ownerSet = new Set(owners);
  /** 关联单元。 */
  const matchedUnits = args.units.filter((unit) => ownerSet.has(unitKey(unit.id)));
  /** 单元视图。 */
  const views = matchedUnits.map((unit) => inspectUnit(args.root, unit));
  /** 是否范围暂缓。 */
  const allDeferred =
    matchedUnits.length > 0 && matchedUnits.every((unit) => DEFERRED_UNIT_IDS.has(unit.id));
  /** 判定原因。 */
  const reasons: string[] = [];
  if (DEFERRED_TYPES.has(args.residual.type)) {
    reasons.push('残余类型为范围暂缓');
  }
  if (allDeferred) {
    reasons.push('负责单元均属 WS-71/WS-76 范围暂缓');
  }
  for (const view of views) {
    for (const evidence of view.evidenceMissing) {
      reasons.push(`缺失证据: ${view.unitId} -> ${evidence}`);
    }
    for (const evidence of view.evidenceEmpty) {
      reasons.push(`空证据: ${view.unitId} -> ${evidence}`);
    }
  }
  /** 基础字段。 */
  const base = {
    id: args.residual.id,
    type: args.residual.type,
    owner: args.residual.owner,
    closeCondition: args.residual.closeCondition,
    owners,
    units: views,
  };
  if (DEFERRED_TYPES.has(args.residual.type) || allDeferred) {
    return { ...base, status: 'deferred', deferred: true, reasons };
  }
  if (matchedUnits.length === 0) {
    reasons.push(`未匹配到负责单元: ${owners.join(', ') || args.residual.owner}`);
    return { ...base, status: 'open', deferred: false, reasons };
  }
  /** 证据总数。 */
  const totalEvidence = views.reduce(
    (sum, view) => sum + view.evidenceOk.length + view.evidenceMissing.length + view.evidenceEmpty.length,
    0,
  );
  /** 可用证据数。 */
  const usableEvidence = views.reduce((sum, view) => sum + view.evidenceOk.length, 0);
  if (usableEvidence === 0) {
    reasons.push('无可用残余证据');
    return { ...base, status: 'open', deferred: false, reasons };
  }
  /** 是否全部 implemented。 */
  const allImplemented = matchedUnits.every((unit) => unit.status === 'implemented');
  if (allImplemented && usableEvidence === totalEvidence) {
    reasons.push('负责单元全部 implemented 且证据可用');
    return { ...base, status: 'closed', deferred: false, reasons };
  }
  reasons.push(`证据可用 ${usableEvidence}/${totalEvidence}`);
  reasons.push(`负责单元状态: ${summarizeStatuses(matchedUnits)}`);
  return { ...base, status: 'partial', deferred: false, reasons };
}

/** 汇总残余状态计数。 */
export function summarizeResiduals(items: ResidualClosureItem[]): ResidualClosureSummary {
  return {
    total: items.length,
    closed: items.filter((item) => item.status === 'closed').length,
    partial: items.filter((item) => item.status === 'partial').length,
    open: items.filter((item) => item.status === 'open').length,
    deferred: items.filter((item) => item.status === 'deferred').length,
  };
}
