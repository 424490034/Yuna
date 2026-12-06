import { spawnSync } from 'node:child_process';

/** 进程报告头部中与运行时库相关的字段。 */
interface ProcessReportHeader {
  glibcVersionRuntime?: string;
}

/** 进程报告中与运行时库相关的结构。 */
interface ProcessReport {
  header?: ProcessReportHeader;
}

/** 从 cquery 输出中定位目标 addon。 */
export function findBazelOutput(output: string, target: string): string | null {
  const expected = `yuna_natives.${target}.node`;
  return (
    output
      .split(/\r?\n/)
      .map(line => line.trim())
      .find(line => line.endsWith(expected)) ?? null
  );
}

/** musl 目标复用普通 linux 产物文件名，匹配前去掉 -musl 段。 */
export function resolveOutputTarget(target: string): string {
  return target.replace('-musl', '');
}

/** 判断当前 Linux 运行时是否链接 musl。 */
export function detectLinuxMusl(): boolean {
  if (process.platform !== 'linux') return false;
  try {
    const report = process.report?.getReport() as ProcessReport | undefined;
    // 报告不可用时保守判定为非 musl
    if (!report) return false;
    return !report.header?.glibcVersionRuntime;
  } catch {
    return false;
  }
}

/** 调用 bazelisk 构建当前平台 addon。 */
export function buildBazelAddon(input: { cwd: string; target: string; bazelisk: string }): string {
  // 先执行 bazel build，失败直接抛出
  const build = spawnSync(input.bazelisk, ['build', `//:natives-${input.target}`], {
    cwd: input.cwd,
    stdio: 'inherit',
  });
  if (build.error) throw new Error(`bazel build 执行失败：${build.error.message}`);
  if (build.status !== 0) throw new Error(`bazel build 失败，退出码 ${build.status ?? '(未知)'}`);
  // 再 cquery 定位构建产物文件
  const query = spawnSync(input.bazelisk, ['cquery', '--output=files', `//:natives-${input.target}`], {
    cwd: input.cwd,
    encoding: 'utf8',
  });
  if (query.error) throw new Error(`bazel cquery 执行失败：${query.error.message}`);
  if (query.status !== 0) {
    const stderr = (query.stderr ?? '').trim();
    throw new Error(`bazel cquery 失败，退出码 ${query.status ?? '(未知)'}${stderr ? `：${stderr}` : ''}`);
  }
  const output = findBazelOutput(query.stdout ?? '', resolveOutputTarget(input.target));
  if (!output) throw new Error('bazel cquery 未返回 addon 产物');
  return output;
}
