// info peer 依赖解析锚点候选：优先使用 mise 自报的真实安装目录，回退到按目录命名规则推导的路径
// info mise 若调整 installs 目录命名规则，推导路径会失效；自报路径可保持校验有效

import { join } from 'node:path';

// info 锚点候选输入
export interface PeerAnchorInput {
  // info mise ls --json 自报的版本安装目录（可空）
  installPath?: string;
  // info 按目录命名规则推导的版本目录（兜底）
  derivedVersionDir: string;
  // info 被校验的宿主包名
  packageName: string;
}

/**
 * 生成 peer 解析锚点候选目录（按优先级去重）：
 * 1. 自报安装目录下的 node_modules/<包名>（npm 后端标准布局）
 * 2. 自报安装目录本身（部分后端把包直接放在版本目录）
 * 3. 推导版本目录下的 node_modules/<包名>
 */
export function buildPeerAnchorDirs(input: PeerAnchorInput): string[] {
  const { installPath, derivedVersionDir, packageName } = input;
  const candidates: string[] = [];
  const push = (value: string): void => {
    if (value && !candidates.includes(value)) candidates.push(value);
  };
  if (installPath) {
    push(join(installPath, 'node_modules', packageName));
    push(installPath);
  }
  push(join(derivedVersionDir, 'node_modules', packageName));
  return candidates;
}
