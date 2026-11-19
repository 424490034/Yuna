// info 运行时自检纯逻辑：Node 版本判定与关键依赖解析缺口（便于单测注入快照与解析器）

import type { DoctorProbeOutcome } from '../types';

/** 运行时最低 Node 主版本 */
export const MIN_NODE_MAJOR = 20;

/** 启动链路依赖的模块（缺失即视为安装损坏） */
export const CRITICAL_RUNTIME_MODULES = ['better-sqlite3', 'p-queue', '@modelcontextprotocol/sdk'] as const;

/** Node 版本快照 */
export interface RuntimeVersionSnapshot {
  /** Node 版本号 */
  readonly node: string;
  /** Electron 版本号（可选） */
  readonly electron?: string;
}

/** 解析版本主号，非法返回 null */
function majorOf(version: string): number | null {
  const matched = /^v?(\d+)/.exec(version.trim());
  if (!matched) return null;
  const major = Number.parseInt(matched[1], 10);
  return Number.isFinite(major) ? major : null;
}

/** 判定 Node 运行时版本是否满足最低要求 */
export function evaluateNodeRuntime(snapshot: RuntimeVersionSnapshot): DoctorProbeOutcome<'runtime-node-version'> {
  const evidence = [
    { key: 'node', value: snapshot.node, dataClass: 'public' as const },
    ...(snapshot.electron ? [{ key: 'electron', value: snapshot.electron, dataClass: 'public' as const }] : []),
  ];
  const major = majorOf(snapshot.node);
  if (major === null) {
    return {
      status: 'warn',
      attribution: 'transient',
      detail: { variant: 'unknown-version' },
      actions: [],
      devMessage: `无法解析 Node 版本：${snapshot.node}`,
      evidence,
    };
  }
  if (major < MIN_NODE_MAJOR) {
    return {
      status: 'fail',
      attribution: 'user-fixable',
      detail: { variant: 'outdated', params: { current: snapshot.node, minimum: MIN_NODE_MAJOR } },
      actions: [],
      devMessage: `Node ${snapshot.node} 低于最低要求 ${MIN_NODE_MAJOR}`,
      evidence,
    };
  }
  return { status: 'pass', devMessage: `Node ${snapshot.node} 满足要求`, evidence };
}

/** 依赖解析器：无法解析时抛出 */
export type ModuleResolver = (moduleId: string) => void;

/** 判定启动链路关键依赖是否可解析 */
export async function evaluateRuntimeDependencies(
  resolve: ModuleResolver,
): Promise<DoctorProbeOutcome<'runtime-dependencies'>> {
  const missing: Array<{ id: string; message: string }> = [];
  for (const id of CRITICAL_RUNTIME_MODULES) {
    try {
      resolve(id);
    } catch (error) {
      missing.push({ id, message: error instanceof Error ? error.message : String(error) });
    }
  }
  if (missing.length > 0) {
    return {
      status: 'fail',
      attribution: 'app-bug',
      detail: { variant: 'missing-modules', params: { count: missing.length } },
      actions: [],
      devMessage: `关键依赖解析失败：${missing.map((item) => `${item.id}（${item.message}）`).join(', ')}`,
      evidence: missing.map((item) => ({ key: 'module', value: item.id, dataClass: 'public' as const })),
    };
  }
  return {
    status: 'pass',
    devMessage: '关键依赖均可解析',
    evidence: [
      { key: 'modules', value: CRITICAL_RUNTIME_MODULES.join(', '), dataClass: 'public' as const },
    ],
  };
}
