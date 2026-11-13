/**
 * nonInteractiveEnvCore — 非交互命令环境统一注入（纯函数）。
 *
 * 目标：让智能体发起的命令不会被分页器、编辑器或凭据管理器的交互界面挂起。
 * - 全平台：分页器指向 cat、编辑器指向 true、关闭终端凭据提示；
 * - Windows：额外关闭 Git Credential Manager 交互并固定 Python UTF-8；
 * - POSIX：固定 C.UTF-8 区域设置，避免排序/数字格式随机器漂移。
 * 显式传入的 env 始终优先于默认值；Windows 键名按大小写不敏感合并。
 */

/** 全平台非交互默认值（分页器、编辑器、凭据提示、包管理器） */
export const NON_INTERACTIVE_ENV: Readonly<Record<string, string>> = {
	// 分页器统一落到 cat，避免 less/more 等待按键
	PAGER: 'cat',
	GIT_PAGER: 'cat',
	MANPAGER: 'cat',
	SYSTEMD_PAGER: 'cat',
	BAT_PAGER: 'cat',
	DELTA_PAGER: 'cat',
	GH_PAGER: 'cat',
	GLAB_PAGER: 'cat',
	PSQL_PAGER: 'cat',
	MYSQL_PAGER: 'cat',
	AWS_PAGER: '',
	HOMEBREW_PAGER: 'cat',
	LESS: 'FRX',
	// 关闭彩色与行缓冲等可能阻塞的终端特性
	TERM: 'dumb',
	NO_COLOR: '1',
	PYTHONUNBUFFERED: '1',
	// 编辑器统一落到 true，提交信息等场景不再等待人工输入
	GIT_EDITOR: 'true',
	GIT_SEQUENCE_EDITOR: 'true',
	VISUAL: 'true',
	EDITOR: 'true',
	// 关闭 git/ssh 的终端凭据提示
	GIT_TERMINAL_PROMPT: '0',
	SSH_ASKPASS: 'false',
	CI: 'true',
	AGENT: '1',
	// 包管理器无人值守默认值
	npm_config_yes: 'true',
	npm_config_update_notifier: 'false',
	npm_config_fund: 'false',
	npm_config_audit: 'false',
	npm_config_progress: 'false',
	PNPM_DISABLE_SELF_UPDATE_CHECK: 'true',
	PNPM_UPDATE_NOTIFIER: 'false',
	YARN_ENABLE_TELEMETRY: '0',
	YARN_ENABLE_PROGRESS_BARS: '0',
	// 跨语言工具链非交互默认值
	CARGO_TERM_PROGRESS_WHEN: 'never',
	DEBIAN_FRONTEND: 'noninteractive',
	PIP_NO_INPUT: '1',
	PIP_DISABLE_PIP_VERSION_CHECK: '1',
	TF_INPUT: '0',
	TF_IN_AUTOMATION: '1',
	GH_PROMPT_DISABLED: '1',
	COMPOSER_NO_INTERACTION: '1',
	CLOUDSDK_CORE_DISABLE_PROMPTS: '1',
};

/** Windows 专属非交互默认值（GCM 交互与 Python 控制台编码） */
const WINDOWS_NON_INTERACTIVE_ENV: Readonly<Record<string, string>> = {
	GCM_INTERACTIVE: 'never',
	PYTHONIOENCODING: 'utf-8',
	PYTHONUTF8: '1',
};

/** 智能体命令固定区域设置（UTF-8 文本、C 排序与英文消息） */
const AGENT_LOCALE = 'C.UTF-8';

/** 非交互环境构建选项 */
export interface NonInteractiveEnvOptions {
	/** 子进程继承的环境（缺省取 process.env） */
	baseEnv?: Record<string, string | undefined>;
	/** 调用方显式覆盖项（优先级最高） */
	overrides?: Record<string, string>;
	/** 平台（缺省取 process.platform，单测可注入） */
	platform?: NodeJS.Platform;
	/** 保留继承的区域设置（用户手输命令场景） */
	inheritLocale?: boolean;
}

/** 复制环境并丢弃未定义值 */
function copyDefinedEnv(baseEnv: Record<string, string | undefined> | undefined): Record<string, string> {
	const out: Record<string, string> = {};
	for (const [key, value] of Object.entries(baseEnv ?? {})) {
		if (value !== undefined) {
			out[key] = value;
		}
	}
	return out;
}

/** 查找已存在的键名（Windows 大小写不敏感，保留原键名避免重复） */
function findEnvKey(env: Record<string, string>, key: string, platform: NodeJS.Platform): string | null {
	if (Object.prototype.hasOwnProperty.call(env, key)) {
		return key;
	}
	if (platform !== 'win32') {
		return null;
	}
	const lowered = key.toLowerCase();
	for (const existing of Object.keys(env)) {
		if (existing.toLowerCase() === lowered) {
			return existing;
		}
	}
	return null;
}

/** 写入环境值：Windows 命中已有键名时改原键，避免 Path/PATH 双键 */
function setEnvValue(
	env: Record<string, string>,
	key: string,
	value: string,
	platform: NodeJS.Platform,
): void {
	const existing = findEnvKey(env, key, platform);
	env[existing ?? key] = value;
}

/** 判断环境或覆盖项是否已声明区域设置 */
function hasLocaleEnv(
	env: Record<string, string | undefined> | undefined,
	platform: NodeJS.Platform,
): boolean {
	for (const [key, value] of Object.entries(env ?? {})) {
		if (value === undefined) {
			continue;
		}
		const normalized = platform === 'win32' ? key.toUpperCase() : key;
		if (normalized === 'LANG' || normalized.startsWith('LC_')) {
			return true;
		}
	}
	return false;
}

/** 判断环境或覆盖项是否已声明 Windows Python 编码组 */
function hasWindowsPythonEnv(
	env: Record<string, string | undefined> | undefined,
	platform: NodeJS.Platform,
): boolean {
	const pythonKeys = Object.keys(WINDOWS_NON_INTERACTIVE_ENV).filter((key) =>
		key.startsWith('PYTHON'),
	);
	for (const [key, value] of Object.entries(env ?? {})) {
		if (value === undefined) {
			continue;
		}
		const normalized = platform === 'win32' ? key.toUpperCase() : key;
		if (pythonKeys.includes(normalized)) {
			return true;
		}
	}
	return false;
}

/** 读取真值开关（空串 / 0 / false 视为关闭） */
function isTruthyFlag(value: string | undefined): boolean {
	if (value === undefined) {
		return false;
	}
	const normalized = value.trim().toLowerCase();
	return normalized !== '' && normalized !== '0' && normalized !== 'false';
}

/**
 * 构建非交互命令环境。
 * @param options 基础环境、显式覆盖、平台与区域设置开关
 * @returns 合并后的完整环境（默认值 < 继承值 < 显式覆盖）
 */
export function buildNonInteractiveEnv(options: NonInteractiveEnvOptions = {}): Record<string, string> {
	const platform = options.platform ?? process.platform;
	const baseEnv = options.baseEnv ?? process.env;
	const overrides = options.overrides ?? {};
	const env = copyDefinedEnv(baseEnv);
	// 默认值覆盖继承值，显式覆盖稍后回填（显式优先）
	const defaults =
		platform === 'win32'
			? { ...NON_INTERACTIVE_ENV, ...WINDOWS_NON_INTERACTIVE_ENV }
			: NON_INTERACTIVE_ENV;
	// 调用方已声明 Windows Python 编码组时尊重原值
	const respectWindowsPython =
		hasWindowsPythonEnv(baseEnv, platform) || hasWindowsPythonEnv(overrides, platform);
	// CI 注入可按开关退出（部分构建脚本对 CI 语义敏感）
	const skipCI =
		isTruthyFlag(baseEnv?.YUNA_BASH_NO_CI) || isTruthyFlag(overrides.YUNA_BASH_NO_CI);
	for (const [key, value] of Object.entries(defaults)) {
		if (key === 'CI' && skipCI) {
			continue;
		}
		if (key.startsWith('PYTHON') && respectWindowsPython) {
			continue;
		}
		setEnvValue(env, key, value, platform);
	}
	// POSIX 固定区域设置；调用方或基础环境已声明时尊重原值
	const pinLocale = platform !== 'win32' && !options.inheritLocale;
	if (pinLocale && !hasLocaleEnv(baseEnv, platform) && !hasLocaleEnv(overrides, platform)) {
		setEnvValue(env, 'LANG', AGENT_LOCALE, platform);
		setEnvValue(env, 'LC_ALL', AGENT_LOCALE, platform);
	}
	// Windows Python 在非 UTF-8 控制台下的默认编码兜底
	if (platform === 'win32' && !respectWindowsPython) {
		for (const [key, value] of Object.entries(WINDOWS_NON_INTERACTIVE_ENV)) {
			if (key.startsWith('PYTHON')) {
				setEnvValue(env, key, value, platform);
			}
		}
	}
	for (const [key, value] of Object.entries(overrides)) {
		setEnvValue(env, key, value, platform);
	}
	return env;
}
