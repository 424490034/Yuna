// info 二进制自报版本探测：执行目标可执行文件 --version，取其自报版本与包装版本比对
// info 用途：原生二进制被替换（npmNativeBinary 补装平台包）时，安装槽元数据仍显示包装版本，
// info 二者不一致只有执行二进制才能发现

// info 版本号提取：取首个形如 1.2.3（可带预发布/构建后缀）的片段
const VERSION_PATTERN = /\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?/;

// info 归一化版本号（去 v 前缀 + 去构建元数据）；无法解析返回 null
// info 构建元数据（+xxx）与安装槽版本不一致属常态（mise 不记录 build 段），比较时必须剥离
export function normalizeReportedVersion(version: string): string | null {
  const match = version.match(VERSION_PATTERN);
  if (!match) return null;
  const [core] = match[0].replace(/^v/i, '').split('+');
  return core ?? null;
}

// info 从命令输出中提取自报版本（无版本号返回 null）
export function parseVersionFromOutput(output: string): string | null {
  return normalizeReportedVersion(output);
}

/**
 * 判断自报版本与期望版本是否不一致。
 * 两侧都无法解析版本时视为一致（不因无法比较而误报）。
 */
export function isReportedVersionMismatch(
  expected: string | undefined,
  reported: string | undefined,
): boolean {
  if (!expected || !reported) return false;
  const expectedVersion = normalizeReportedVersion(expected);
  const reportedVersion = normalizeReportedVersion(reported);
  if (!expectedVersion || !reportedVersion) return false;
  return expectedVersion !== reportedVersion;
}

// info 执行器签名（注入以便单测，避免真实拉起二进制）
export type VersionProbeExec = (
  file: string,
  args: string[],
  options: { env?: NodeJS.ProcessEnv; timeoutMs: number },
) => Promise<string>;

/**
 * 探测二进制自报版本。
 * - 超时/执行失败/无版本号一律返回 null（探测失败不阻断安装流程）
 * - 输出同时取 stdout 与 stderr（部分 CLI 把版本写 stderr）
 */
export async function probeSelfReportedVersion(input: {
  executable: string;
  env?: NodeJS.ProcessEnv;
  timeoutMs?: number;
  exec: VersionProbeExec;
}): Promise<string | null> {
  const timeoutMs = input.timeoutMs ?? 10_000;
  try {
    const output = await input.exec(input.executable, ['--version'], {
      env: input.env,
      timeoutMs,
    });
    return parseVersionFromOutput(output);
  } catch {
    return null;
  }
}
