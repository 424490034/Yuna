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
// info { status: 'applied', version }：有权威安装条目且（无 requested 或 requested 命中）且可运行
// info { status: 'broken' }：有安装但不可运行 / requested 未命中 / 多版本残留且无 active 条目
// info { status: 'absent' }：无安装
// info 权威条目判定：active 条目优先；多版本并存时以 active 为准，
// info 其余 inactive 条目仅为可容忍的磁盘残留（prune 尽力而为回收），不视为冲突
// info 入参异常/无法判定 → 由调用方显式传入特殊标记或在此降级
export function computeApplicationFact(input: ComputeFactInput): BinaryApplication {
  const { requestedVersion, installedEntries, runnable } = input;

  // info 无安装条目：不可运行 → absent；异常入参（有 runnable 但无条目且 runnable=true 视为 unknown）
  if (installedEntries.length === 0) {
    return runnable ? { status: 'unknown', reason: 'query_failed' } : { status: 'absent' };
  }

  // info 按归一化版本去重（避免 '1.2.3' 与 'v1.2.3' 同版本重复条目干扰判定）
  const distinct = new Map<string, InstalledEntry>();
  for (const entry of installedEntries) {
    const key = normalizeVersion(entry.version);
    if (key && !distinct.has(key)) distinct.set(key, entry);
  }
  const distinctEntries = [...distinct.values()];

  // info 权威条目：active 优先；无 active 时仅唯一版本可作为权威
  const authoritative =
    distinctEntries.find((entry) => entry.active) ??
    (distinctEntries.length === 1 ? distinctEntries[0] : undefined);

  // info 多版本并存且无 active 条目：安装残留（全局 config 未引用任何版本）→ broken，
  // info 可经重装/卸载（uninstall --all）自助恢复，不再 fail-closed 阻断
  if (!authoritative) {
    return { status: 'broken', version: installedEntries[installedEntries.length - 1]?.version };
  }

  const version = authoritative.version;

  // info requested 指定但未命中 → broken
  if (requestedVersion) {
    const matches = installedEntries.some((e) => isSameVersion(e.version, requestedVersion));
    if (!matches) return { status: 'broken', version };
  }

  // info 有安装但不可运行 → broken
  if (!runnable) return { status: 'broken', version };

  return { status: 'applied', version };
}
