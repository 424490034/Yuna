// info ACP 子进程 spawn/kill 封装
// info kill 语义：Windows taskkill 进程树强杀（覆盖 CLI spawn 的孙进程）；非 Windows 进程组 SIGTERM
// info 退出等待：exit 事件或 5 秒超时兜底 resolve（强杀后进程通常立即退出）

import { spawn as cpSpawn, exec } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import type { CliSpawnSpec } from '../../../shared/types/codeCliAcp';
import { resolveChildProcessInvocation } from '../ai/tools/basics/executeCommandShell';

// info kill 后等待退出的上限（ms）
const EXIT_WAIT_TIMEOUT_MS = 5_000;

// info 最终 env 组装：ambient 基底剔除后叠加 spec.env 注入层
// info - ambient PATH（大小写键）剔除：spec.env.PATH 为合成 PATH（已含 ambient 段），避免 Windows 双键歧义
// info - ambient MISE_*（含 MISE_URL_REPLACEMENTS）剔除：用户系统 mise 变量不得干扰平台隔离目录；
// info   MISE_URL_REPLACEMENTS 为 JSON 值，运行期进入 mise shim 解析会 panic（exit 101）
// info - spec.env 未携带 PATH 时回退 ambient PATH（防御：子进程始终有 PATH）
// info - envMode='system'（系统安装）保留 ambient MISE_*（用户系统 mise 语义），
// info   仅 MISE_URL_REPLACEMENTS 仍剔除（运行期对 shim 纯有害，与安装意图无关）
function buildFinalEnv(specEnv: Record<string, string>, envMode?: 'managed' | 'system'): Record<string, string> {
  const base: Record<string, string> = {};
  let ambientPath: string | undefined;
  for (const [key, value] of Object.entries(process.env)) {
    if (value === undefined) {
      continue;
    }
    if (key.toLowerCase() === 'path') {
      ambientPath = value;
      continue;
    }
    if (envMode !== 'system' && key.toUpperCase().startsWith('MISE_')) {
      continue;
    }
    if (key === 'MISE_URL_REPLACEMENTS') {
      continue;
    }
    base[key] = value;
  }
  const hasPath = Object.keys(specEnv).some((k) => k.toLowerCase() === 'path');
  const mergedSpecEnv = !hasPath && ambientPath ? { ...specEnv, PATH: ambientPath } : specEnv;
  return { ...base, ...mergedSpecEnv };
}

// info Windows 批处理 shim（npm 全局安装为 .cmd/.bat）：CreateProcess 不按 PATHEXT 解析，
// info 且带显式扩展名的文件不能直接 spawn（EINVAL），统一经 cmd /d /s /c 包装执行
function isWindowsBatchShim(command: string, platform: NodeJS.Platform): boolean {
  return platform === 'win32' && /\.(cmd|bat)$/i.test(command);
}

// info 解析实际 spawn 参数：批处理 shim 交给统一实现（元字符拒绝 + 引号翻倍 + verbatimArguments），
// info 避免自实现转义在含空格路径/带引号参数下失效并产生命令注入面
function resolveLaunchInvocation(
  spec: CliSpawnSpec,
  platform: NodeJS.Platform,
): { command: string; args: string[]; windowsVerbatimArguments?: boolean } {
  if (!isWindowsBatchShim(spec.command, platform)) {
    return { command: spec.command, args: spec.args };
  }
  return resolveChildProcessInvocation({ argv: [spec.command, ...spec.args] });
}

// info spawn 输出：子进程句柄 + 确认退出后的 kill 函数
export interface AcpProcessHandle {
  // info 子进程（stdout/stderr 为 pipe 流，由连接层消费）
  child: ChildProcess;
  // info 强杀进程树并等待退出（重复调用幂等）
  kill: () => Promise<void>;
}

// info spawn ACP 子进程（windowsHide 隐藏控制台窗口）
export function spawnAcpProcess(spec: CliSpawnSpec, platform: NodeJS.Platform): AcpProcessHandle {
  // info Windows 批处理 shim 经 cmd.exe 包装（系统安装 CLI 可能为 npm 全局 .cmd）
  const launch = resolveLaunchInvocation(spec, platform);
  // info [acp-timing] spawn 命令与 PATH 诊断（仅 YUNA_ACP_TIMING=1 时输出）
  if (process.env.YUNA_ACP_TIMING === '1') {
    // eslint-disable-next-line no-console
    console.warn(`[acp-timing] spawn ${launch.command} ${launch.args.join(' ')} cwd=${spec.cwd} path=${String(spec.env.PATH ?? '').slice(0, 300)}`);
  }
  const child = cpSpawn(launch.command, launch.args, {
    cwd: spec.cwd,
    // info 非 Windows：detached 建立独立进程组（kill 用 -pid 组发信号）
    // info Windows 禁用 detached：DETACHED_PROCESS 使子进程无控制台，会盖掉 windowsHide 的
    // info CREATE_NO_WINDOW——mise shim exe 内部 spawn 的 console 工具（mise.exe）继承不到控制台，
    // info 被系统分配可见新控制台导致终端闪窗；无 detached 时整棵进程树继承不可见控制台不弹窗。
    // info Windows 强杀走 taskkill /T（不依赖进程组），去掉 detached 无功能损失
    ...(platform === 'win32' ? {} : { detached: true }),
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'pipe'],
    env: buildFinalEnv(spec.env, spec.envMode),
    // info cmd 包装必须启用 verbatimArguments：否则 Node 会按自身规则二次加引号，
    // info 产出畸形命令行（含空格路径/带引号参数直接 ENOENT 或被截断）
    ...(launch.windowsVerbatimArguments ? { windowsVerbatimArguments: true } : {}),
  });
  const pid = child.pid ?? -1;

  // info 退出状态记录：exit 事件只触发一次，之后 kill 无需重复强杀
  let exited = false;
  let exitSignal: (() => void) | null = null;
  const exitPromise = new Promise<void>((resolve) => {
    exitSignal = resolve;
  });
  child.once('exit', () => {
    exited = true;
    exitSignal?.();
  });
  // info [acp-timing] spawn 失败诊断（仅 YUNA_ACP_TIMING=1 时输出）
  child.once('error', (error: Error) => {
    if (process.env.YUNA_ACP_TIMING !== '1') return;
    // eslint-disable-next-line no-console
    console.warn(`[acp-timing] spawn:error ${spec.command}: ${error.message}`);
  });

  const kill = async (): Promise<void> => {
    // info 幂等：已退出直接返回
    if (exited) {
      return;
    }
    if (platform === 'win32') {
      // info Windows：taskkill /T 强杀整棵进程树（含孙进程）；windowsHide 防止 exec 的 cmd 控制台闪窗
      await new Promise<void>((resolve) => {
        exec(`taskkill /PID ${pid} /T /F`, { windowsHide: true }, () => resolve());
      });
    } else {
      // info 非 Windows：向进程组发 SIGTERM
      try {
        process.kill(-pid, 'SIGTERM');
      } catch {
        // info 进程组已不存在：忽略
      }
    }
    // info 等待退出（exit 事件驱动），5 秒超时兜底 resolve
    await Promise.race([
      exitPromise,
      new Promise<void>((resolve) => setTimeout(resolve, EXIT_WAIT_TIMEOUT_MS)),
    ]);
  };

  return { child, kill };
}
