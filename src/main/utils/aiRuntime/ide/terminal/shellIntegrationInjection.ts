/**
 * shellIntegrationInjection：shell integration 注入参数与环境混入项生成。
 * 参数表、shell 判定与 zsh ZDOTDIR/filesToCopy 流程按 OSC 633 协议脚本激活方式实现；
 * 本项目差异仅 pwsh UTF-8 初始化串并入参数模板的 {1} 槽位。
 */

import { chmodSync, existsSync, mkdirSync, realpathSync } from 'node:fs';
import { homedir, tmpdir, userInfo } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { app } from 'electron';

/** 注入结果：injection = 可注入；failure = 回落启发式（reason 语义对注入失败原因分类） */
export type ShellIntegrationInjection =
	| {
			type: 'injection';
			/** 替换后的启动参数 */
			newArgs: string[];
			/** 混入进程环境 */
			envMixin: Record<string, string>;
			/** zsh 场景：复制到 ZDOTDIR 的文件（source → dest） */
			filesToCopy?: { source: string; dest: string }[];
	  }
	| {
			type: 'failure';
			reason:
				| 'InjectionSettingDisabled'
				| 'NoExecutable'
				| 'UnsupportedArgs'
				| 'UnsupportedShell'
				| 'FailedToSetStickyBit'
				| 'FailedToCreateTmpDir'
				/** 本项目扩展：脚本根已解析但目标脚本文件缺失（打包资源残缺场景），必须回落启发式 */
				| 'FailedToFindShellIntegrationScript';
		  };

/** 注入入参 */
export type ShellIntegrationInjectionParams = {
	/** 已解析的 shell 可执行路径 */
	executable: string;
	/** 现有参数 */
	originalArgs: string[] | undefined;
	/** 渲染层生成的 nonce（可选） */
	nonce?: string;
	/** pwsh 现有 UTF-8 初始化串（本项目独有：与本会话参数合并） */
	pwshUtf8Command?: string;
	/** 应用名（zsh ZDOTDIR 目录名用；测试可注入固定值） */
	applicationName?: string;
	/** 目标平台（缺省取 process.platform；注入后 POSIX 分支可在任意平台验证） */
	platform?: NodeJS.Platform;
	/** 会话环境中的 ZDOTDIR（zsh 的 USER_ZDOTDIR 取值来源，用户原配置目录） */
	envZdotdir?: string;
	/** 临时目录根（缺省取归一化后的 os.tmpdir()；测试可注入隔离目录） */
	tmpDir?: string;
	/** 跳过 sticky bit 设置（测试用：避免真实改写目录权限） */
	skipStickyBit?: boolean;
	/** 脚本根覆盖（测试用：注入不存在的目录验证哨兵回落） */
	scriptRootOverride?: string;
};

/** 注入构建的环境开关（上游 ITerminalProcessOptions.shellIntegration） */
export type ShellIntegrationBuildOptions = {
	/** 全局开关（关闭直接 failure:InjectionSettingDisabled） */
	enabled: boolean;
};

/** shell 判定用可执行名（Windows 取 basename 小写） */
function shellBasename(executable: string, platform: NodeJS.Platform): string {
	return platform === 'win32' ? basename(executable).toLowerCase() : basename(executable);
}

/** 各 shell 激活所需的关键脚本文件（脚本根有效性哨兵：缺该文件即视为资源残缺） */
function requiredScriptFile(shell: string, platform: NodeJS.Platform): string {
	// info Windows 仅 pwsh/powershell 支持注入，脚本固定为 ps1
	if (platform === 'win32') {
		return 'shellIntegration.ps1';
	}
	switch (shell) {
		case 'bash':
			return 'shellIntegration-bash.sh';
		case 'fish':
			return 'shellIntegration.fish';
		case 'zsh':
			return 'shellIntegration-rc.zsh';
		default:
			return 'shellIntegration.ps1';
	}
}

/** pwsh 系登录参数（上游 pwshLoginArgs） */
const pwshLoginArgs = ['-login', '-l'];
/** POSIX 登录参数（上游 shLoginArgs） */
const shLoginArgs = ['--login', '-l'];
/** POSIX 交互参数（上游 shInteractiveArgs） */
const shInteractiveArgs = ['-i', '--interactive'];
/** pwsh 隐含参数（上游 pwshImpliedArgs） */
const pwshImpliedArgs = ['-nol', '-nologo'];

/** 上游 ShellIntegrationExecutable：参数表键 */
const enum ShellIntegrationExecutable {
	WindowsPwsh = 'windows-pwsh',
	WindowsPwshLogin = 'windows-pwsh-login',
	Pwsh = 'pwsh',
	PwshLogin = 'pwsh-login',
	Zsh = 'zsh',
	ZshLogin = 'zsh-login',
	Bash = 'bash',
	Fish = 'fish',
	FishLogin = 'fish-login',
}

/** 上游 shellIntegrationArgs 参数表（1:1） */
const shellIntegrationArgs = new Map<ShellIntegrationExecutable, string[]>();
// info try/catch 吞执行策略错误（archive 发行版场景，上游注释同义）
shellIntegrationArgs.set(ShellIntegrationExecutable.WindowsPwsh, ['-noexit', '-command', 'try { . "{0}\\shellIntegration.ps1" } catch {}{1}']);
shellIntegrationArgs.set(ShellIntegrationExecutable.WindowsPwshLogin, ['-l', '-noexit', '-command', 'try { . "{0}\\shellIntegration.ps1" } catch {}{1}']);
shellIntegrationArgs.set(ShellIntegrationExecutable.Pwsh, ['-noexit', '-command', '. "{0}/shellIntegration.ps1"{1}']);
shellIntegrationArgs.set(ShellIntegrationExecutable.PwshLogin, ['-l', '-noexit', '-command', '. "{0}/shellIntegration.ps1"']);
shellIntegrationArgs.set(ShellIntegrationExecutable.Zsh, ['-i']);
shellIntegrationArgs.set(ShellIntegrationExecutable.ZshLogin, ['-il']);
shellIntegrationArgs.set(ShellIntegrationExecutable.Bash, ['--init-file', '{0}/shellIntegration-bash.sh']);
shellIntegrationArgs.set(ShellIntegrationExecutable.Fish, ['--init-command', 'source "{0}/shellIntegration.fish"']);
shellIntegrationArgs.set(ShellIntegrationExecutable.FishLogin, ['-l', '--init-command', 'source "{0}/shellIntegration.fish"']);

/** 判定 pwsh 登录参数（上游 arePwshLoginArgs） */
export function arePwshLoginArgs(originalArgs: string[] | undefined): boolean {
	const args = originalArgs ?? [];
	const lower = args.map((a) => a.toLowerCase());
	return (
		(args.length === 1 && pwshLoginArgs.includes(lower[0] ?? '')) ||
		(args.length === 2 &&
			(pwshLoginArgs.includes(lower[0] ?? '') || pwshLoginArgs.includes(lower[1] ?? '')) &&
			(pwshImpliedArgs.includes(lower[0] ?? '') || pwshImpliedArgs.includes(lower[1] ?? '')))
	);
}

/** 判定 pwsh 隐含参数（上游 arePwshImpliedArgs：无参数也命中） */
export function arePwshImpliedArgs(originalArgs: string[] | undefined): boolean {
	const args = originalArgs ?? [];
	const lower = args.map((a) => a.toLowerCase());
	return args.length === 0 || (args.length === 1 && pwshImpliedArgs.includes(lower[0] ?? ''));
}

/** 判定 zsh/bash/fish 登录参数（上游 areZshBashFishLoginArgs；过滤交互参数后单参命中） */
export function areZshBashFishLoginArgs(originalArgs: string[] | undefined): boolean {
	const filtered = (originalArgs ?? []).filter((arg) => !shInteractiveArgs.includes(arg.toLowerCase()));
	return filtered.length === 1 && shLoginArgs.includes(filtered[0]?.toLowerCase() ?? '');
}

/**
 * 生成 shell integration 注入参数与环境混入项（上游 getShellIntegrationInjection 1:1 流程；
 * sticky bit 与上游 async chmod 的差异：本会话创建路径同步执行，语义一致）。
 */
export function getShellIntegrationInjection(
	params: ShellIntegrationInjectionParams,
	options: ShellIntegrationBuildOptions,
): ShellIntegrationInjection {
	const { executable, originalArgs } = params;
	const platform = params.platform ?? process.platform;
	// info 全局开关关闭（上游 ShellIntegrationInjectionFailureReason.InjectionSettingDisabled）
	if (!options.enabled) {
		return { type: 'failure', reason: 'InjectionSettingDisabled' };
	}
	// info 无可执行文件（上游 NoExecutable）
	if (!executable) {
		return { type: 'failure', reason: 'NoExecutable' };
	}

	const shell = shellBasename(executable, platform);
	// info 脚本根可被测试注入覆盖；缺省走真实解析（双候选 + 仓库回溯）
	const scriptRoot = params.scriptRootOverride ?? resolveShellIntegrationScriptRoot();
	// info 脚本根有效性哨兵：目录存在但关键脚本缺失（打包 extraResources 残缺/杀软隔离）时，
	// 注入指向不存在脚本的参数串会让会话静默异常，此处直接回落启发式（永不注入坏参数）
	const scriptFile = requiredScriptFile(shell, platform);
	if (!existsSync(join(scriptRoot, scriptFile))) {
		return { type: 'failure', reason: 'FailedToFindShellIntegrationScript' };
	}
	const type = 'injection' as const;
	let newArgs: string[] | undefined;
	const envMixin: Record<string, string> = {
		VSCODE_INJECTION: '1',
		// info 各 shell 激活脚本的环境前置：fish 脚本以「TERM_PROGRAM 等于 vscode」为门控，不匹配即 exit；
		// info pwsh/bash/zsh 的自动激活段亦以该变量为前提。上游在终端环境构建阶段对所有会话统一设置该变量，
		// info 本项目 IDE 终端会话环境未设置，故在注入成功时补齐（非注入会话不受影响）
		TERM_PROGRAM: 'vscode',
	};
	// info nonce 可选（上游 options.shellIntegration.nonce）
	if (params.nonce) {
		envMixin.VSCODE_NONCE = params.nonce;
	}

	// Windows
	if (platform === 'win32') {
		if (shell === 'pwsh.exe' || shell === 'powershell.exe') {
			// info 本项目差异：本会话带 UTF-8 初始化串（-NoProfile -Command …），
			// 上游模板为默认参数表；此处把 UTF-8 串并入 {1} 位置，等价 `catch {}{1}` 槽位。
			const utf8 = params.pwshUtf8Command ?? '';
			if (!originalArgs || originalArgs.length === 0 || arePwshImpliedArgs(originalArgs)) {
				newArgs = [...(shellIntegrationArgs.get(ShellIntegrationExecutable.WindowsPwsh) ?? [])];
			} else if (arePwshLoginArgs(originalArgs)) {
				newArgs = [...(shellIntegrationArgs.get(ShellIntegrationExecutable.WindowsPwshLogin) ?? [])];
			}
			if (!newArgs) {
				return { type: 'failure', reason: 'UnsupportedArgs' };
			}
			newArgs[newArgs.length - 1] = (newArgs[newArgs.length - 1] ?? '')
				.replace('{0}', () => scriptRoot)
				// info 用函数型替换：脚本根路径若含 $& 等替换模式，字符串型 replace 会被静默改写
				.replace('{1}', () => (utf8 ? `; ${utf8}` : ''));
			// info 本项目基线保留（决策 A）：默认 pwsh 会话注入前带 -NoLogo -NoProfile -ExecutionPolicy Bypass，
			// 上游模板会整体替换参数丢掉基线；仅当携带 UTF-8 初始化串（基线场景）时回补头部基线参数，
			// 用户显式传参的会话沿用上游替换语义不动。
			if (utf8) {
				newArgs = ['-NoLogo', '-NoProfile', '-ExecutionPolicy', 'Bypass', ...newArgs];
			}
			envMixin.VSCODE_STABLE = '0';
			return { type, newArgs, envMixin };
		}
		// info Windows 其余 shell（含 bash.exe）不支持（本会话默认 cmd/pwsh，bash.exe 由 WSL/GitBash profile 显式创建）
		return { type: 'failure', reason: 'UnsupportedShell' };
	}

	// Linux & macOS
	switch (shell) {
		case 'bash': {
			if (!originalArgs || originalArgs.length === 0) {
				newArgs = [...(shellIntegrationArgs.get(ShellIntegrationExecutable.Bash) ?? [])];
			} else if (areZshBashFishLoginArgs(originalArgs)) {
				// info 登录会话标记：脚本据此按 -l 语义加载 /etc/profile 与用户 profile
				envMixin.VSCODE_SHELL_LOGIN = '1';
				newArgs = [...(shellIntegrationArgs.get(ShellIntegrationExecutable.Bash) ?? [])];
			}
			if (!newArgs) {
				return { type: 'failure', reason: 'UnsupportedArgs' };
			}
			newArgs[newArgs.length - 1] = (newArgs[newArgs.length - 1] ?? '').replace('{0}', () => scriptRoot);
			envMixin.VSCODE_STABLE = '0';
			return { type, newArgs, envMixin };
		}
		case 'fish': {
			// info fish 会把 $fish_user_paths 始终前置到 PATH；本项目无环境变量集合数据源，
			// 故不生成 VSCODE_PATH_PREFIX（脚本侧该段以未设置为条件，空值即空操作）
			if (!originalArgs || originalArgs.length === 0) {
				newArgs = [...(shellIntegrationArgs.get(ShellIntegrationExecutable.Fish) ?? [])];
			} else if (areZshBashFishLoginArgs(originalArgs)) {
				newArgs = [...(shellIntegrationArgs.get(ShellIntegrationExecutable.FishLogin) ?? [])];
			}
			if (!newArgs) {
				return { type: 'failure', reason: 'UnsupportedArgs' };
			}
			newArgs[newArgs.length - 1] = (newArgs[newArgs.length - 1] ?? '').replace('{0}', () => scriptRoot);
			return { type, newArgs, envMixin };
		}
		case 'pwsh': {
			const utf8 = params.pwshUtf8Command ?? '';
			if (!originalArgs || originalArgs.length === 0 || arePwshImpliedArgs(originalArgs)) {
				newArgs = [...(shellIntegrationArgs.get(ShellIntegrationExecutable.Pwsh) ?? [])];
			} else if (arePwshLoginArgs(originalArgs)) {
				newArgs = [...(shellIntegrationArgs.get(ShellIntegrationExecutable.PwshLogin) ?? [])];
			}
			if (!newArgs) {
				return { type: 'failure', reason: 'UnsupportedArgs' };
			}
			newArgs[newArgs.length - 1] = (newArgs[newArgs.length - 1] ?? '')
				.replace('{0}', () => scriptRoot)
				// info 用函数型替换：脚本根路径若含 $& 等替换模式，字符串型 replace 会被静默改写
				.replace('{1}', () => (utf8 ? `; ${utf8}` : ''));
			envMixin.VSCODE_STABLE = '0';
			return { type, newArgs, envMixin };
		}
		case 'zsh': {
			if (!originalArgs || originalArgs.length === 0) {
				newArgs = [...(shellIntegrationArgs.get(ShellIntegrationExecutable.Zsh) ?? [])];
			} else if (areZshBashFishLoginArgs(originalArgs)) {
				// info 登录会话使用 -il；PATH 前缀修复依赖环境变量集合数据源，本项目不涉及
				newArgs = [...(shellIntegrationArgs.get(ShellIntegrationExecutable.ZshLogin) ?? [])];
			}
			if (!newArgs) {
				return { type: 'failure', reason: 'UnsupportedArgs' };
			}
			newArgs[newArgs.length - 1] = (newArgs[newArgs.length - 1] ?? '').replace('{0}', () => scriptRoot);

			// info 把 .zshrc 等移入专用 ZDOTDIR 激活脚本（上游同款流程）
			let username = 'unknown';
			try {
				username = userInfo().username;
			} catch {
				/* 取不到用户名回落 unknown */
			}
			// info 临时目录根先归一化（macOS 的 /tmp 为符号链接，未归一化时机不对会导致 zsh 读不到 ZDOTDIR）
			const zdotdir = join(params.tmpDir ?? resolveRealTmpDir(), `${username}-${params.applicationName ?? 'yuna'}-zsh`);
			// info sticky bit：防其他用户删改（上游 0o1700；ENOENT 时建目录后补；失败原因对上游分类）
			if (!params.skipStickyBit) {
				try {
					chmodSync(zdotdir, 0o1700);
				} catch (err) {
					const message = err instanceof Error ? err.message : String(err);
					if (!message.includes('ENOENT')) {
						return { type: 'failure', reason: 'FailedToSetStickyBit' };
					}
					try {
						mkdirSync(zdotdir, { recursive: true });
					} catch {
						return { type: 'failure', reason: 'FailedToCreateTmpDir' };
					}
					try {
						chmodSync(zdotdir, 0o1700);
					} catch {
						return { type: 'failure', reason: 'FailedToSetStickyBit' };
					}
				}
			}
			envMixin.ZDOTDIR = zdotdir;
			// info 用户原 ZDOTDIR 来源：会话环境优先，其次用户主目录（脚本据此回收用户自身配置）
			envMixin.USER_ZDOTDIR = params.envZdotdir ?? homedir() ?? '~';
			const filesToCopy = [
				{
					source: join(scriptRoot, 'shellIntegration-rc.zsh'),
					dest: join(zdotdir, '.zshrc'),
				},
				{
					source: join(scriptRoot, 'shellIntegration-profile.zsh'),
					dest: join(zdotdir, '.zprofile'),
				},
				{
					source: join(scriptRoot, 'shellIntegration-env.zsh'),
					dest: join(zdotdir, '.zshenv'),
				},
				{
					source: join(scriptRoot, 'shellIntegration-login.zsh'),
					dest: join(zdotdir, '.zlogin'),
				},
			];
			return { type, newArgs, envMixin, filesToCopy };
		}
		default:
			return { type: 'failure', reason: 'UnsupportedShell' };
	}
}

/** 归一化临时目录（符号链接解析失败时回落原值） */
function resolveRealTmpDir(): string {
	try {
		return realpathSync(tmpdir());
	} catch {
		return tmpdir();
	}
}

/** 仓库内脚本根（测试/工具运行时向上回溯定位 repo/resources/shell-integration） */
function repoShellIntegrationRoot(): string {
	let dir = __dirname;
	for (let i = 0; i < 8; i += 1) {
		const candidate = join(dir, 'resources', 'shell-integration');
		if (existsSync(candidate)) {
			return candidate;
		}
		dir = dirname(dir);
	}
	return join(__dirname, 'resources', 'shell-integration');
}

/**
 * 解析脚本资源根（双候选）：打包后取 `${resourcesPath}/resources/shell-integration`，
 * 开发期回退仓库 `resources/shell-integration`；与内置提示词目录同范式。
 */
export function resolveShellIntegrationScriptRoot(): string {
	try {
		const packaged = join(process.resourcesPath, 'resources', 'shell-integration');
		if (existsSync(packaged)) {
			return packaged;
		}
	} catch {
		/* resourcesPath 不可用时跳过 */
	}
	try {
		const appRoot = join(app.getAppPath(), 'resources', 'shell-integration');
		if (existsSync(appRoot)) {
			return appRoot;
		}
	} catch {
		/* app 未就绪时跳过 */
	}
	return repoShellIntegrationRoot();
}