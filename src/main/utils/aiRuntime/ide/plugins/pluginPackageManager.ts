/**
 * pluginPackageManager — 系统包管理器探测与执行（内置工具链优先）。
 *
 * Windows 侧必须开 shell：系统 PATH 兜底的 pnpm/npm 多为 .cmd shim，Node ≥18.20
 * 禁止无 shell 直接执行 .cmd；内置命中（mise node 发行 .exe）直执行免 shell。
 * 命令解析固定为「内置 mise node → 系统 PATH」白名单候选，spec 等用户侧参数
 * 另经惰性字符校验，无注入面。
 */
import { execFile } from 'node:child_process';

import { resolvePluginToolchainCommand } from './pluginHostToolchain';

/** 包管理器种类 */
export type PackageManagerKind = 'pnpm' | 'npm';

/** 包管理器执行器（可注入，测试用） */
export type PackageManagerRunner = (
  cwd: string,
  kind: PackageManagerKind,
  args: string[],
) => Promise<{ exitCode: number; stderr?: string }>;

/**
 * 缺省包管理器执行器：内置工具链（mise node）优先，系统 PATH 兜底，execFile 运行
 *
 * @param cwd 工作目录（插件根）
 * @param kind 包管理器种类
 * @param args 参数列表
 * @returns 执行结果
 */
export const systemPackageManagerRunner: PackageManagerRunner = async (cwd, kind, args) => {
  const toolchain = await resolvePluginToolchainCommand(kind);
  return new Promise((resolve) => {
    execFile(
      toolchain.command,
      args,
      {
        cwd,
        timeout: 10 * 60 * 1000,
        maxBuffer: 16 * 1024 * 1024,
        windowsHide: true,
        // info 内置命中为 .exe 直执行（免 shell）；系统兜底为 .cmd shim（Node ≥18.20 必须 shell）
        shell: process.platform === 'win32' && !toolchain.builtin,
        encoding: 'utf8',
        env: { ...process.env, ...toolchain.env },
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
};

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
