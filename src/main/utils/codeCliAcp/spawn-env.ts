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

// info buildAcpSpawnEnv 选项
export interface AcpSpawnEnvOptions {
  // info 系统安装语义：CLI 由用户系统环境管理时，保留 ambient MISE_* 与系统 PATH
  // info（不注入平台隔离目录、不前置 shims），仅叠加凭证
  isSystemInstall?: boolean;
}

// info 合成 ACP spawn env（托管安装默认分支）：
// info - 隔离 MISE_*（binaryEnv 同口径，与用户系统级 mise 环境隔离）
// info - 凭证 env 叠加（provider 解析产物）
// info - PATH 固定大写键：mise shims + mise bin 前置（裸名解析优先命中平台安装二进制），
// info   ambient PATH 兜底；系统安装分支相同前置（否则 GUI 快照 PATH 缺平台目录时裸名
// info   会被 ambient 里的同名 cmd wrapper 劫持，实测 npm 全局 wrapper 的 acp 握手静默卡死）
// info ambient 非路径 env 不混入（ambient 基底由 spawner 组装，此处只负责注入层）
export function buildAcpSpawnEnv(
  credentialEnv: Record<string, string>,
  options?: AcpSpawnEnvOptions,
): Record<string, string> {
  // info ambient PATH：Windows 键名可能为 Path/PATH（Node process.env 访问大小写不敏感，统一读大写键）
  const ambientPath = process.env.PATH ?? process.env.Path ?? '';
  // info 系统安装分支：保留用户系统 mise 环境（ambient MISE_* 由 spawner envMode 分支保留），
  // info 仅凭证注入 + PATH 前置平台目录（裸名解析保底）
  if (options?.isSystemInstall) {
    return {
      ...credentialEnv,
      PATH: dedupePathSegments(
        [getMiseShimsDir(), getMiseBinDir(), ambientPath].filter(Boolean).join(delimiter),
      ),
    };
  }
  return {
    ...getBinaryExecutionEnv(),
    ...credentialEnv,
    PATH: dedupePathSegments(
      [getMiseShimsDir(), getMiseBinDir(), ambientPath].filter(Boolean).join(delimiter),
    ),
  };
}
