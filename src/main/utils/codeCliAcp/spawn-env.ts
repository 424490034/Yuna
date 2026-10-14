// info ACP 子进程运行 env 合成：mise 隔离 MISE_* + 凭证 env + 合成 PATH（mise shims 前置）
// info 背景：GUI 主进程 PATH 为启动快照，不含 ~/.yuan-platform/bin/mise/shims，
// info 托管安装的 CLI（opencode 等）按裸命令名 spawn 必 ENOENT；此处统一合成运行 env

import { delimiter } from 'node:path';
import {
  dedupePathSegments,
  getBinaryExecutionEnv,
  getMiseBinDir,
  getMiseShimsDir,
} from '../binary/binaryEnv';

// info 合成 ACP spawn env：
// info - 隔离 MISE_*（binaryEnv 同源，与用户系统级 mise 环境隔离）
// info - 凭证 env 叠加（provider 解析产物）
// info - PATH 固定大写键：mise shims + mise bin 前置（托管安装优先命中），ambient PATH 兜底（系统安装回退）
// info ambient 非路径 env 不混入（ambient 基底由 spawner 组装，此处只负责注入层）
export function buildAcpSpawnEnv(credentialEnv: Record<string, string>): Record<string, string> {
  // info ambient PATH：Windows 键名可能为 Path/PATH（Node process.env 访问大小写不敏感，统一读大写键）
  const ambientPath = process.env.PATH ?? process.env.Path ?? '';
  return {
    ...getBinaryExecutionEnv(),
    ...credentialEnv,
    PATH: dedupePathSegments(
      [getMiseShimsDir(), getMiseBinDir(), ambientPath].filter(Boolean).join(delimiter),
    ),
  };
}
