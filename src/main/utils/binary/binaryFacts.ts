// src/main/utils/binary/binaryFacts.ts
// info 应用事实推导：以 requested/installed/runnable 推导唯一决策依据
import type { BinaryApplication } from '../../../shared/types/binary';
import { isSameVersion, normalizeVersion } from './binarySemver';

// info mise ls --json 单工具安装条目
export interface InstalledEntry {
  version: string;
  active?: boolean;
}

// info 事实计算入参
export interface ComputeFactInput {
  // info 期望安装版本（自定义工具 requestedVersion / preset.requestedVersion，可空）
  requestedVersion?: string | null;
  // info mise 已安装条目列表
  installedEntries: InstalledEntry[];
  // info 是否可运行（shim/可执行文件存在且可执行）
  runnable: boolean;
}

// info 推导应用事实（复用 binary.ts 的 BinaryApplication 对象契约）
// info { status: 'applied', version }：有安装且（无 requested 或 requested 命中）且可运行
// info { status: 'broken' }：有安装但不可运行，或 requested 未命中
// info { status: 'conflict' }：多个不同版本条目并存
// info { status: 'absent' }：无安装
// info 入参异常/无法判定 → 由调用方显式传入特殊标记或在此降级
export function computeApplicationFact(input: ComputeFactInput): BinaryApplication {
  const { requestedVersion, installedEntries, runnable } = input;

  // info 无安装条目：不可运行 → absent；异常入参（有 runnable 但无条目且 runnable=true 视为 unknown）
  if (installedEntries.length === 0) {
    return runnable ? { status: 'unknown', reason: 'query_failed' } : { status: 'absent' };
  }

  // info 多版本并存 → conflict（按归一化版本去重，避免 '1.2.3' 与 'v1.2.3' 误报冲突）
  const versions = new Set(installedEntries.map((e) => normalizeVersion(e.version)));
  if (versions.size > 1) return { status: 'conflict' };

  const version = installedEntries[0]?.version;

  // info requested 指定但未命中 → broken
  if (requestedVersion) {
    const matches = installedEntries.some((e) => isSameVersion(e.version, requestedVersion));
    if (!matches) return { status: 'broken', version };
  }

  // info 有安装但不可运行 → broken
  if (!runnable) return { status: 'broken', version };

  return { status: 'applied', version };
}
