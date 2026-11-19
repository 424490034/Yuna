// info 检查：Node/Electron 运行时版本是否满足最低要求

import type { DoctorProbeOutcome } from '../types';
import { evaluateNodeRuntime, type RuntimeVersionSnapshot } from './runtimeCore';

type NodeVersionOutcome = DoctorProbeOutcome<'runtime-node-version'>;

/** 读取当前运行时版本快照 */
function readSnapshot(): RuntimeVersionSnapshot {
  const versions = process.versions as NodeJS.ProcessVersions & { electron?: string };
  return {
    node: versions.node,
    ...(versions.electron ? { electron: versions.electron } : {}),
  };
}

export const runtimeNodeVersionCheck = {
  id: 'runtime-node-version' as const,
  run: (): Promise<NodeVersionOutcome> => Promise.resolve(evaluateNodeRuntime(readSnapshot())),
  fixes: {},
};
