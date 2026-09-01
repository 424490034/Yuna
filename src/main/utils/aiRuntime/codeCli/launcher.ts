// info 三平台终端启动器（env 注入 + shell 注入防护 + bat 0600/60s 清理）

import { existsSync, writeFileSync, chmodSync, unlinkSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { aiLogger } from '../../logger';
import type { LaunchToolInput } from '../../../../shared/types/codeCli';
import {
  getMiseShimsDir,
  getMiseBinDir,
  getBinaryExecutionEnv,
  getMinGitCmdDirIfExists,
  dedupePathSegments,
} from '../../binary/binaryEnv';
import { isShellSafeModelId, posixQuote, escapeBatchText } from './shellQuote';
import {
  buildEnvPrefix,
  buildAntigravityParams,
  getWindowsTerminalCommand,
  getMacTerminalCommand,
  getLinuxTerminalCommand,
} from './terminalCommands';

// info 启动结果（success 不表示命令成功，仅表示终端已拉起）
export interface LaunchResult {
  success: boolean;
  message?: string;
}

const BAT_LIFETIME_MS = 60_000;
const pendingBatCleanups = new Set<string>();
let exitCleanupRegistered = false;

/** 注册 bat 清理：60s 后删除，进程退出时兜底清理 */
function scheduleBatCleanup(batPath: string): void {
  pendingBatCleanups.add(batPath);
  if (!exitCleanupRegistered) {
    process.once('exit', () => {
      for (const p of pendingBatCleanups) {
        try {
          unlinkSync(p);
        } catch {
          // 文件可能已被 60s 清理移除
        }
      }
    });
    exitCleanupRegistered = true;
  }
  setTimeout(() => {
    pendingBatCleanups.delete(batPath);
    try {
      unlinkSync(batPath);
    } catch {
      // 忽略已删除
    }
  }, BAT_LIFETIME_MS).unref();
}

/** 启动参数安全正则（白名单：字母数字/空白/CLI 常见字符，不含换行与 shell 元字符，防命令注入） */
const SAFE_PARAMETERS = /^[A-Za-z0-9 \t\-_.:/=@,]+$/;

/** 判断启动参数是否仅含安全字符（参照 isShellSafeModelId 的白名单校验风格） */
function isShellSafeParameters(value: string): boolean {
  return SAFE_PARAMETERS.test(value);
}

/** 组装 CLI 基础命令（win32 裸名补 .exe + %% 转义，POSIX 单引号包裹 + 参数白名单校验） */
function buildBaseCommand(
  input: LaunchToolInput,
  platform: NodeJS.Platform,
): string {
  const params = (input.parameters ?? '').trim();
  if (platform === 'win32') {
    // info 系统安装启动为探测绝对路径（可能是 npm 的 .cmd/.bat shim），路径形态原样使用；
    // info 仅裸名（托管安装 mise shim 为 .exe）补 .exe：cmd 对带显式扩展名的命令不再按
    // info PATHEXT 回退尝试其他扩展名，强制补 .exe 会使 .cmd shim 报 not recognized
    const isPathLike = /[\\/]/.test(input.executable);
    const lowerExecutable = input.executable.toLowerCase();
    const executable =
      !isPathLike && !lowerExecutable.endsWith('.exe')
        ? `${input.executable}.exe`
        : input.executable;
    const exeEscaped = executable.replace(/%/g, '%%');
    const paramsEscaped = params ? escapeBatchText(params) : '';
    return `call "${exeEscaped}"${paramsEscaped ? ` ${paramsEscaped}` : ''}`;
  }
  // info POSIX 分支：参数原样拼接进 bash/zsh -lc 脚本，先做白名单校验，不合法直接拒绝（win32 分支已走 escapeBatchText）
  if (params && !isShellSafeParameters(params)) {
    throw new Error('不安全的启动参数');
  }
  const quoted = posixQuote(input.executable);
  return params ? `${quoted} ${params}` : quoted;
}

/** POSIX 内联脚本中为 antigravity 追加 --model（model 已通过 isShellSafeModelId 校验） */
function appendAntigravityModelParam(
  input: LaunchToolInput,
  baseCommand: string,
): string {
  if (input.toolId !== 'antigravity-cli' || !input.modelId) return baseCommand;
  return `${baseCommand} --model ${input.modelId}`;
}

/** 生成并清理 bat（0600 权限，含编码/目录/命令/失败提示） */
function writeWindowsBat(
  input: LaunchToolInput,
  env: Record<string, string>,
  baseCommand: string,
): string {
  const batPath = join(
    tmpdir(),
    // info 随机后缀：避免同进程同毫秒并发启动时 bat 同名互相覆盖，
    // info 也防止 60s 清理删除另一实例仍在使用的 bat
    `code-cli-${input.toolId}-${process.pid}-${Date.now()}-${randomBytes(4).toString('hex')}.bat`,
  );
  const envPrefix = buildEnvPrefix(env, true);
  // info antigravity 附加参数：--gemini_dir 路径经 escapeBatchText 转义（cmd 元字符/空格），--model 已上游校验
  const extraParams =
    input.toolId === 'antigravity-cli'
      ? buildAntigravityParams(input.modelId, input.geminiDir)
      : [];
  const toolCommand = `${baseCommand}${extraParams.length ? ` ${extraParams.join(' ')}` : ''}`;
  // info pushd 目录经 escapeBatchText 转义，防止 cmd 元字符（& | ^ 等）注入
  const content = `@echo off\r\nchcp 65001 > nul\r\ntitle Code CLI\r\n${envPrefix}pushd "${escapeBatchText(input.directory)}"\r\n${toolCommand}\r\nif %errorlevel% neq 0 (\r\n  echo.命令执行失败，请检查配置后重试。\r\n  pause\r\n)\r\n`;
  writeFileSync(batPath, content, 'utf8');
  if (process.platform === 'win32') {
    chmodSync(batPath, 0o600);
  }
  scheduleBatCleanup(batPath);
  return batPath;
}

/** 拉起终端进程（detached，spawn 成功即返回；子进程不阻塞主进程事件循环） */
function spawnTerminal(
  command: string,
  args: string[],
  directory: string,
  env: Record<string, string>,
): Promise<LaunchResult> {
  return new Promise((resolve) => {
    const child = spawn(command, args, {
      detached: true,
      stdio: 'ignore',
      cwd: directory,
      env,
    });
    // info detached 终端归用户控制，unref 避免句柄保持主进程事件循环活跃
    child.unref();
    child.once('spawn', () => resolve({ success: true }));
    child.once('error', (error) =>
      resolve({ success: false, message: error.message }),
    );
  });
}

// info 标准 wt.exe 绝对路径（Win11 默认安装位；App Execution Alias 为 0 字节 ReparsePoint，
// info fs.existsSync 无法识别，故按固定路径构造，spawn 失败时由调用方回退）
function getWindowsTerminalExePath(): string {
  const localAppData = process.env.LOCALAPPDATA;
  return localAppData
    ? join(localAppData, 'Microsoft', 'WindowsApps', 'wt.exe')
    : '';
}

// info 不自带控制台窗口的裸终端（stdio:ignore + detached 下无 TTY，交互 CLI 检测不到 TTY 而退出）
const BARE_WINDOWS_TERMINALS: ReadonlySet<string> = new Set([
  'cmd',
  'cmd.exe',
  'powershell',
  'powershell.exe',
]);

/**
 * win32 终端拉起：CMD/PowerShell 借道 wt.exe 创建真实控制台，让 claude 等交互 CLI
 * 检测到 TTY 并驻留（此前直接 spawn 无 TTY，claude 自动切 print 模式后因无输入退出）。
 * PowerShell 用 -Command 内联调用 bat（-File 无法执行 .bat 文件）；wt 不可用时回退直接 spawn。
 */
async function spawnWindowsTerminal(
  command: string,
  args: string[],
  batPath: string,
  directory: string,
  env: Record<string, string>,
): Promise<LaunchResult> {
  const base = command.toLowerCase();
  if (!BARE_WINDOWS_TERMINALS.has(base)) {
    return spawnTerminal(command, args, directory, env);
  }
  const wtPath = getWindowsTerminalExePath();
  if (wtPath) {
    const wtArgs =
      base === 'powershell' || base === 'powershell.exe'
        ? [
            '-d',
            directory,
            'powershell.exe',
            '-NoExit',
            '-ExecutionPolicy',
            'Bypass',
            '-Command',
            `& '${batPath}'`,
          ]
        : ['-d', directory, 'cmd.exe', '/k', batPath];
    const viaWt = await spawnTerminal(wtPath, wtArgs, directory, env);
    if (viaWt.success) return viaWt;
  }
  return spawnTerminal(command, args, directory, env);
}

/**
 * 大小写不敏感提取环境对象的 PATH 键值
 * Windows 下 process.env 键名可能为 Path/PATH（Node 代理访问大小写不敏感，但 getProcessEnvCopy
 * 复制为普通对象后大小写敏感），统一按 key.toLowerCase() === 'path' 匹配（对齐 transport 既有模式）
 */
function pickPathValue(env: Record<string, string>): string | undefined {
  const key = Object.keys(env).find((k) => k.toLowerCase() === 'path');
  return key ? env[key] : undefined;
}

/**
 * 获取登录 shell 环境作为启动基底（Windows 注册表重读 PATH / Unix 登录 shell），
 * 对齐原版 getRawShellEnv 语义；GUI 进程 env 是启动时快照，不含用户之后新增的 PATH 目录。
 * 失败时回退 GUI 进程 env。
 * info 动态 import mcp/transport：其依赖 undici，jest 环境缺少 MessagePort，
 * info 顶层引入会连锁拖垮测试套件；运行时调用实际执行时才加载（模块级缓存，无性能损失）。
 * info 必须用动态 import 而非 require：require 路径会被打包工具原样保留，
 * info 产物中相对 chunk 解析失败（MODULE_NOT_FOUND）导致取不到 shell 环境而静默回退。
 */
async function getBaseEnv(): Promise<Record<string, string>> {
  try {
    const { getShellEnv } = await import('../mcp/transport');
    const env = await getShellEnv();
    if (Object.keys(env).length > 0) return env;
  } catch (err) {
    // info 回退 GUI 进程 env，失败留痕便于排查
    aiLogger.warn(`[Launcher] 获取登录 shell 环境失败，回退 GUI 进程 env: ${String(err)}`);
  }
  // info process.env 的值为 string | undefined，过滤后转为纯字符串映射
  const fallback: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined) fallback[key] = value;
  }
  return fallback;
}

/**
 * 在指定终端中启动 CLI 工具
 * - win32：生成 bat（0600）→ 终端命令拉起，60s 后清理 bat
 * - macOS/Linux：内联脚本（env 注入 + 单引号引用）交给终端执行
 * - options.isSystemInstall：系统 PATH 已有安装时仅用登录 shell 环境，不注入平台隔离 MISE_*、
 *   不前置 mise shims（避免 redirect 用户自己的 mise shim，对齐原版 availability.source=system 语义）
 */
export async function launchTool(
  input: LaunchToolInput,
  env: Record<string, string>,
  options?: { isSystemInstall?: boolean },
): Promise<LaunchResult> {
  try {
    if (!input.directory || !existsSync(input.directory)) {
      return { success: false, message: `工作目录不存在: ${input.directory}` };
    }
    if (input.modelId && !isShellSafeModelId(input.modelId)) {
      return { success: false, message: '模型 id 包含不安全字符，已拒绝启动' };
    }
    const isSystemInstall = options?.isSystemInstall === true;
    const isWin = process.platform === 'win32';
    const delimiter = isWin ? ';' : ':';
    // info 基底环境：登录 shell 完整环境（含用户新装 PATH 目录），而非 GUI 进程启动快照
    const baseEnv = await getBaseEnv();
    let mergedEnv: Record<string, string>;
    if (isSystemInstall) {
      // info 系统安装：不注入隔离 MISE_* 变量、不前置 mise shims，保留用户 shell 的 ambient 环境
      mergedEnv = {
        ...baseEnv,
        ...env,
        PATH: [pickPathValue(baseEnv), pickPathValue(env)]
          .filter(Boolean)
          .join(delimiter),
      };
    } else {
      // info 托管安装：剥离用户 shell 的 ambient MISE_*（防其干扰隔离目录），
      // info 再注入隔离 MISE_* 环境 + mise shims 前置 PATH（shim 依赖 MISE_DATA_DIR 解析安装目录）
      const ambientFiltered = Object.fromEntries(
        Object.entries(baseEnv).filter(
          ([key]) => !(isWin ? key.toUpperCase() : key).startsWith('MISE_'),
        ),
      );
      mergedEnv = {
        ...ambientFiltered,
        ...env,
        ...getBinaryExecutionEnv(),
        // info 托管 PATH：mise shims 前置 + mise bin 目录（真实二进制/内置工具）+ 登录 shell PATH + 工具 PATH
        PATH: [
          getMiseShimsDir(),
          getMiseBinDir(),
          pickPathValue(ambientFiltered),
          pickPathValue(env),
        ]
          .filter(Boolean)
          .join(delimiter),
      };
    }
    // info 剔除仅安装期需要的镜像配置：MISE_URL_REPLACEMENTS 为 JSON 值，win32 bat 中
    // info 经 set 转义后双引号不还原，mise shim 解析 settings 时 JSON 非法直接 panic（exit 101）；
    // info 运行时解析真实二进制无需该变量，且 launch 场景注入它纯属有害（已在端到端实测确认）
    Reflect.deleteProperty(mergedEnv, 'MISE_URL_REPLACEMENTS');
    // info Windows 下将解包 MinGit 的 cmd 目录追加到 PATH 尾部（last-resort git）：
    // info 无系统 git 时 CLI 仍能解析 bare git，系统/mise/PATH 已有 git 始终优先（对齐 cherry #16402）
    // info 直接基于 mergedEnv.PATH（两分支均显式设置的大写键），不可用 pickPathValue：
    // info 小写 Path 场景下它可能命中 ambient 残留键而丢失 shims/env.PATH
    if (isWin) {
      const minGitCmdDir = getMinGitCmdDirIfExists();
      if (minGitCmdDir) {
        mergedEnv.PATH = dedupePathSegments(
          [...(mergedEnv.PATH ?? '').split(delimiter), minGitCmdDir]
            .filter(Boolean)
            .join(delimiter),
        );
      }
    }
    const baseCommand = buildBaseCommand(input, process.platform);

    if (isWin) {
      const batPath = writeWindowsBat(input, mergedEnv, baseCommand);
      const { command, args } = getWindowsTerminalCommand(
        input.terminal,
        batPath,
        input.directory,
      );
      return spawnWindowsTerminal(
        command,
        args,
        batPath,
        input.directory,
        mergedEnv,
      );
    }
    const envPrefix = buildEnvPrefix(mergedEnv, false, !isSystemInstall);
    if (process.platform === 'darwin') {
      const cliCommand = appendAntigravityModelParam(input, baseCommand);
      const { command, args } = getMacTerminalCommand(
        input.terminal,
        input.directory,
        cliCommand,
        envPrefix,
      );
      return spawnTerminal(command, args, input.directory, mergedEnv);
    }
    const cliCommand = appendAntigravityModelParam(input, baseCommand);
    const script = `${envPrefix}${cliCommand}`;
    const { command, args } = getLinuxTerminalCommand(
      input.terminal,
      input.directory,
      script,
    );
    return spawnTerminal(command, args, input.directory, mergedEnv);
  } catch (error) {
    return {
      success: false,
      message: error instanceof Error ? error.message : String(error),
    };
  }
}
