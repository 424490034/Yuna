import fs from 'node:fs';
import path from 'node:path';
import type { Phase7Unit, UnitScanResult } from './types';

/** 递归统计目标中的文件数和字节数。 */
function countTree(target: string): { files: number; bytes: number } {
  /** 目标状态。 */
  const stat = statSafe(target);
  if (!stat) {
    return { files: 0, bytes: 0 };
  }
  if (stat.isFile()) {
    return { files: 1, bytes: stat.size };
  }
  /** 累计文件数。 */
  let files = 0;
  /** 累计字节数。 */
  let bytes = 0;
  for (const entry of fs.readdirSync(target, { withFileTypes: true })) {
    if (!entry.isFile() && !entry.isDirectory()) {
      continue;
    }
    /** 子项统计。 */
    const child = countTree(path.join(target, entry.name));
    files += child.files;
    bytes += child.bytes;
  }
  return { files, bytes };
}

/** 安全读取文件状态。 */
function statSafe(target: string): fs.Stats | undefined {
  try {
    return fs.statSync(target);
  } catch {
    return undefined;
  }
}

/** 路径统一为正斜杠。 */
function normalizePath(value: string): string {
  return value.split('\\').join('/');
}

/** 判断证据路径是否非空。 */
function isEvidenceNonEmpty(root: string, relativePath: string): boolean | undefined {
  /** 证据绝对路径。 */
  const target = path.join(root, relativePath);
  /** 证据状态。 */
  const stat = statSafe(target);
  if (!stat) {
    return undefined;
  }
  if (stat.isDirectory()) {
    return countTree(target).files > 0;
  }
  return stat.size > 0;
}

/** 扫描单个单元。 */
export function scanUnit(args: {
  root: string;
  unit: Phase7Unit;
  referenceRoot?: string;
}): UnitScanResult {
  /** 已找到的本仓候选。 */
  const localFound: string[] = [];
  /** 缺失的本仓候选。 */
  const localMissing: string[] = [];
  for (const candidate of args.unit.localCandidates) {
    if (statSafe(path.join(args.root, candidate))) {
      localFound.push(normalizePath(candidate));
    } else {
      localMissing.push(normalizePath(candidate));
    }
  }
  /** 非空证据。 */
  const evidenceOk: string[] = [];
  /** 缺失证据。 */
  const evidenceMissing: string[] = [];
  /** 空证据。 */
  const evidenceEmpty: string[] = [];
  for (const evidence of args.unit.evidencePaths) {
    /** 证据非空状态。 */
    const nonEmpty = isEvidenceNonEmpty(args.root, evidence);
    if (nonEmpty === undefined) {
      evidenceMissing.push(normalizePath(evidence));
    } else if (nonEmpty) {
      evidenceOk.push(normalizePath(evidence));
    } else {
      evidenceEmpty.push(normalizePath(evidence));
    }
  }
  /** 扫描警告。 */
  const warnings: string[] = [];
  /** 上游是否已验证。 */
  let upstreamVerified = false;
  /** 上游文件数。 */
  let upstreamFileCount = 0;
  /** 上游字节数。 */
  let upstreamBytes = 0;
  if (!args.unit.upstreamPath) {
    warnings.push('upstream-not-applicable');
  } else if (!args.referenceRoot) {
    warnings.push('upstream-unchecked');
  } else {
    /** 上游绝对路径。 */
    const upstreamTarget = path.join(args.referenceRoot, args.unit.upstreamPath);
    if (!statSafe(upstreamTarget)) {
      warnings.push('upstream-missing');
    } else {
      upstreamVerified = true;
      /** 上游统计。 */
      const tree = countTree(upstreamTarget);
      upstreamFileCount = tree.files;
      upstreamBytes = tree.bytes;
    }
  }
  return {
    unitId: args.unit.id,
    localFound,
    localMissing,
    evidenceOk,
    evidenceMissing,
    evidenceEmpty,
    upstreamVerified,
    upstreamFileCount,
    upstreamBytes,
    warnings,
  };
}

/** 批量扫描单元。 */
export function scanUnits(args: {
  root: string;
  units: Phase7Unit[];
  referenceRoot?: string;
}): UnitScanResult[] {
  return args.units.map((unit) =>
    scanUnit({ root: args.root, unit, referenceRoot: args.referenceRoot }),
  );
}
