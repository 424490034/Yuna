import { createHash } from 'node:crypto';

/** 参与指纹计算的单个文件。 */
export interface FingerprintFile {
  path: string;
  content: string | Buffer;
}

/** 指纹计算入参。 */
export interface FingerprintInput {
  platform: string;
  arch: string;
  profile: string;
  files: readonly FingerprintFile[];
}

/** 计算稳定指纹，文件顺序不影响结果。 */
export function computeFingerprint(input: FingerprintInput): string {
  // 初始化 sha256 摘要器
  const hash = createHash('sha256');
  // 写入平台、架构、构建档位作为固定前缀
  hash.update(`${input.platform}\0${input.arch}\0${input.profile}\0`);
  // 按路径排序后逐个写入文件，消除顺序差异
  for (const file of [...input.files].sort((a, b) => a.path.localeCompare(b.path))) {
    hash.update(file.path);
    hash.update('\0');
    hash.update(file.content);
    hash.update('\0');
  }
  // 输出十六进制摘要
  return hash.digest('hex');
}

/** Windows 走 Cargo/N-API，其余走 Bazel。 */
export function resolveBuildBackend(platform: NodeJS.Platform): 'cargo-napi' | 'bazel' {
  return platform === 'win32' ? 'cargo-napi' : 'bazel';
}

/** 当前平台对应的 Bazel addon 目标。 */
export function resolveBazelTarget(platform: NodeJS.Platform, arch: string, musl: boolean): string {
  // Linux 区分是否使用 musl 运行时
  if (platform === 'linux') return `${musl ? 'linux-musl' : 'linux'}-${arch}`;
  // macOS 目标仅带架构
  if (platform === 'darwin') return `darwin-${arch}`;
  // 兜底为 Windows 目标
  return `win32-${arch}`;
}
