import fs from 'node:fs';
import path from 'node:path';
import {
  DOMAIN_TEST_ROOTS,
  KEY_SOURCE_DIRECTORIES,
  RESIDUAL_DOC_PATH,
} from './acceptance-constants';
import { countTestFiles, isEvidenceUsable, normalizePath, statSafe } from './acceptance-fs';
import { PHASE7_RESIDUALS, PHASE7_UNITS, validateManifest } from './manifest';
import type { Phase7DomainId, Phase7Unit } from './types';

/** 验收检查状态。 */
export type AcceptanceCheckStatus = 'pass' | 'fail' | 'warn' | 'skip';

/** 单条验收检查结果。 */
export interface AcceptanceCheck {
  /** 检查标识。 */
  id: string;
  /** 检查标题。 */
  title: string;
  /** 检查状态。 */
  status: AcceptanceCheckStatus;
  /** 检查明细。 */
  details: string[];
}

/** 验收检查输入。 */
export interface AcceptanceCheckInput {
  /** 本仓根目录。 */
  root: string;
  /** 外部源码根目录。 */
  referenceRoot?: string;
  /** 是否要求域测试文件。 */
  requireTests: boolean;
}

/** 由问题列表构建检查结果。 */
function buildCheck(id: string, title: string, problems: string[]): AcceptanceCheck {
  return {
    id,
    title,
    status: problems.length > 0 ? 'fail' : 'pass',
    details: problems,
  };
}

/** 校验 manifest 与残余登记唯一性。 */
function checkManifest(): AcceptanceCheck {
  /** manifest 校验错误。 */
  const errors = validateManifest();
  if (PHASE7_UNITS.length !== 61) {
    errors.push(`单元总数 ${PHASE7_UNITS.length}，期望 61`);
  }
  /** 残余 ID 集合。 */
  const residualIds = new Set(PHASE7_RESIDUALS.map((item) => item.id));
  if (residualIds.size !== PHASE7_RESIDUALS.length) {
    errors.push('残余登记存在重复 ID');
  }
  return buildCheck('manifest', '清单 61 项与残余唯一性', errors);
}

/** 校验全部证据路径存在且非空。 */
function checkEvidence(root: string): AcceptanceCheck {
  /** 问题列表。 */
  const problems: string[] = [];
  for (const unit of PHASE7_UNITS) {
    for (const evidence of unit.evidencePaths) {
      if (!isEvidenceUsable(root, evidence)) {
        problems.push(`${unit.id}: ${normalizePath(evidence)}`);
      }
    }
  }
  return buildCheck('evidence', '证据路径存在且非空', problems);
}

/** 校验全部本仓候选路径存在。 */
function checkLocalCandidates(root: string): AcceptanceCheck {
  /** 问题列表。 */
  const problems: string[] = [];
  for (const unit of PHASE7_UNITS) {
    for (const candidate of unit.localCandidates) {
      if (!statSafe(path.join(root, candidate))) {
        problems.push(`${unit.id}: ${normalizePath(candidate)}`);
      }
    }
  }
  return buildCheck('local-candidates', '本仓候选路径存在', problems);
}

/** 校验已实现或适配单元具有证据。 */
function checkDeliveredEvidence(root: string): AcceptanceCheck {
  /** 问题列表。 */
  const problems: string[] = [];
  /** 已交付状态的单元。 */
  const deliveredUnits = PHASE7_UNITS.filter(
    (unit) => unit.status === 'implemented' || unit.status === 'adapted',
  );
  for (const unit of deliveredUnits) {
    if (unit.evidencePaths.length === 0) {
      problems.push(`${unit.id}: 未登记证据`);
      continue;
    }
    if (!unit.evidencePaths.some((evidence) => isEvidenceUsable(root, evidence))) {
      problems.push(`${unit.id}: 证据不可用`);
    }
  }
  return buildCheck('delivered-evidence', 'implemented/adapted 单元证据', problems);
}

/** 读取残余文档中的 ID 列表。 */
function readResidualDocIds(file: string): string[] {
  /** 文档内容。 */
  const content = fs.readFileSync(file, 'utf8');
  /** ID 列表。 */
  const ids: string[] = [];
  for (const line of content.split(/\r?\n/)) {
    /** 表格行匹配。 */
    const match = /^\|\s*`?(R-[A-Z0-9-]+)`?\s*\|/.exec(line);
    if (match && match[1]) {
      ids.push(match[1]);
    }
  }
  return ids;
}

/** 校验文档残余 ID 与 manifest 一致。 */
function checkResidualDoc(root: string): AcceptanceCheck {
  /** 文档绝对路径。 */
  const file = path.join(root, RESIDUAL_DOC_PATH);
  if (!statSafe(file)) {
    return buildCheck('residual-doc', '残余登记文档与清单一致', [
      `${normalizePath(RESIDUAL_DOC_PATH)} 不存在`,
    ]);
  }
  /** 文档残余 ID。 */
  const docIds = readResidualDocIds(file);
  /** 文档 ID 集合。 */
  const docSet = new Set(docIds);
  /** 清单 ID 集合。 */
  const manifestSet = new Set(PHASE7_RESIDUALS.map((item) => item.id));
  /** 问题列表。 */
  const problems: string[] = [];
  if (docSet.size !== docIds.length) {
    problems.push('文档残余 ID 重复');
  }
  for (const id of manifestSet) {
    if (!docSet.has(id)) {
      problems.push(`文档缺少 ${id}`);
    }
  }
  for (const id of docSet) {
    if (!manifestSet.has(id)) {
      problems.push(`文档多出 ${id}`);
    }
  }
  return buildCheck('residual-doc', '残余登记文档与清单一致', problems);
}

/** 校验关键源码目录存在。 */
function checkKeyDirectories(root: string): AcceptanceCheck {
  /** 问题列表。 */
  const problems: string[] = [];
  for (const [unitId, directories] of Object.entries(KEY_SOURCE_DIRECTORIES)) {
    if (!PHASE7_UNITS.some((unit: Phase7Unit) => unit.id === unitId)) {
      problems.push(`${unitId}: 清单中不存在`);
      continue;
    }
    for (const directory of directories) {
      /** 目录状态。 */
      const stat = statSafe(path.join(root, directory));
      if (!stat || !stat.isDirectory()) {
        problems.push(`${unitId}: ${normalizePath(directory)}`);
      }
    }
  }
  return buildCheck('key-directories', 'WS-72/73/74/75/77/78 源码目录', problems);
}

/** 校验各域存在测试文件。 */
function checkDomainTests(root: string): AcceptanceCheck {
  /** 问题列表。 */
  const problems: string[] = [];
  for (const domain of Object.keys(DOMAIN_TEST_ROOTS) as Phase7DomainId[]) {
    /** 域测试根目录。 */
    const roots = DOMAIN_TEST_ROOTS[domain];
    if (!roots.some((directory) => countTestFiles(path.join(root, directory)) > 0)) {
      problems.push(`${domain}: ${roots.map(normalizePath).join(', ')}`);
    }
  }
  return buildCheck('domain-tests', '各域测试文件存在', problems);
}

/** 校验外部源码路径。 */
function checkReference(referenceRoot?: string): AcceptanceCheck {
  if (!referenceRoot) {
    return {
      id: 'reference',
      title: '外部源码路径',
      status: 'warn',
      details: ['未提供 --reference，跳过上游路径核验'],
    };
  }
  /** 参考根状态。 */
  const stat = statSafe(referenceRoot);
  if (!stat || !stat.isDirectory()) {
    return buildCheck('reference', '外部源码路径', ['参考根目录不存在']);
  }
  /** 问题列表。 */
  const problems: string[] = [];
  for (const unit of PHASE7_UNITS) {
    if (unit.upstreamPath && !statSafe(path.join(referenceRoot, unit.upstreamPath))) {
      problems.push(`${unit.id}: ${normalizePath(unit.upstreamPath)}`);
    }
  }
  return buildCheck('reference', '外部源码路径', problems);
}

/** 执行全部验收检查。 */
export function runAcceptanceChecks(input: AcceptanceCheckInput): AcceptanceCheck[] {
  return [
    checkManifest(),
    checkEvidence(input.root),
    checkLocalCandidates(input.root),
    checkDeliveredEvidence(input.root),
    checkResidualDoc(input.root),
    checkKeyDirectories(input.root),
    input.requireTests
      ? checkDomainTests(input.root)
      : {
          id: 'domain-tests',
          title: '各域测试文件存在',
          status: 'skip',
          details: ['未启用 --require-tests'],
        },
    checkReference(input.referenceRoot),
  ];
}
