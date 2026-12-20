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
import { tryRunDshHostProcess } from './cordis/services/dshHostProcess';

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
  if (!toolchain.requiresShell) {
    try {
      const result = await tryRunDshHostProcess({
        kind: 'pkg-manager',
        label: `${kind} ${args.join(' ')}`,
        command: toolchain.command,
        args,
        cwd,
        env: { ...process.env, ...toolchain.env },
        timeoutMs: 10 * 60 * 1000,
        maxOutputBytes: 16 * 1024 * 1024,
      });
      if (result) {
        return {
          exitCode: result.exitCode ?? 1,
          ...(result.stderr.trim() ? { stderr: result.stderr } : {}),
        };
      }
    } catch (error) {
      return { exitCode: 1, stderr: error instanceof Error ? error.message : String(error) };
    }
  }
  return new Promise((resolve) => {
    execFile(
      toolchain.command,
      args,
      {
        cwd,
        timeout: 10 * 60 * 1000,
        maxBuffer: 16 * 1024 * 1024,
        windowsHide: true,
        // info .cmd/.bat shim 必须 shell（Node ≥18.20 无 shell spawn .cmd 报 EINVAL）
        shell: toolchain.requiresShell,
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
 * 生成指定包管理器的安装参数
 *
 * pnpm 额外要求 `--ignore-workspace`：插件根位于宿主应用 node_modules 之下，
 * 属于宿主 pnpm workspace 的目录范围；不带该参数时 pnpm 会把「安装」执行到宿主
 * workspace（装的是宿主依赖），插件根 node_modules 依旧缺失依赖，表现为插件
 * 导入第三方包时报 Cannot find package（如 dsh-web-search-pro 的 node-html-parser）。
 *
 * npm 需关闭审计与资助提示（无 workspace 语义差异）。
 *
 * @param kind 包管理器种类
 * @returns 安装参数列表
 */
export function installArgsFor(kind: PackageManagerKind): string[] {
  return kind === 'npm'
    ? ['install', '--no-audit', '--no-fund']
    : ['install', '--ignore-workspace'];
}
