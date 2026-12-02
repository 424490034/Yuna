/**
 * pluginPackageManager — 系统包管理器探测与执行。
 *
 * Windows 侧必须开 shell：pnpm/npm 多为 .cmd shim，Node ≥18.20 禁止无 shell
 * 直接执行 .cmd；命令与参数均为固定字面量，无注入面。
 */
import { execFile } from 'node:child_process';

/** 包管理器种类 */
export type PackageManagerKind = 'pnpm' | 'npm';

/** 包管理器执行器（可注入，测试用） */
export type PackageManagerRunner = (
  cwd: string,
  kind: PackageManagerKind,
  args: string[],
) => Promise<{ exitCode: number; stderr?: string }>;

/**
 * 缺省包管理器执行器：探测系统 PATH 后用 execFile 运行
 *
 * @param cwd 工作目录（插件根）
 * @param kind 包管理器种类
 * @param args 参数列表
 * @returns 执行结果
 */
export const systemPackageManagerRunner: PackageManagerRunner = (cwd, kind, args) =>
  new Promise((resolve) => {
    execFile(
      kind,
      args,
      {
        cwd,
        timeout: 10 * 60 * 1000,
        maxBuffer: 16 * 1024 * 1024,
        windowsHide: true,
        shell: process.platform === 'win32',
      },
      (error, _stdout, stderr) => {
        if (error) {
          resolve({ exitCode: typeof error.code === 'number' ? error.code : 1, stderr: String(stderr || error.message) });
          return;
        }
        resolve({ exitCode: 0 });
      },
    );
  });

/**
 * 探测可用的包管理器：优先 pnpm，回落 npm
 *
 * @param runner 执行器
 * @returns 探测结果；均不可用时 null
 */
export async function detectPackageManager(
  runner: PackageManagerRunner,
): Promise<PackageManagerKind | null> {
  for (const kind of ['pnpm', 'npm'] as const) {
    const probe = await runner(process.cwd(), kind, ['--version']);
    if (probe?.exitCode === 0) {
      return kind;
    }
  }
  return null;
}

/**
 * 生成指定包管理器的安装参数（npm 需关闭审计与资助提示）
 *
 * @param kind 包管理器种类
 * @returns 安装参数列表
 */
export function installArgsFor(kind: PackageManagerKind): string[] {
  return kind === 'npm' ? ['install', '--no-audit', '--no-fund'] : ['install'];
}
