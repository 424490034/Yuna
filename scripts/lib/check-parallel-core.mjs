/**
 * 并行门禁执行器的纯逻辑层。
 *
 * 只放常量与无副作用的辅助函数：参数解析、并发预算、超时解析、环境构造、
 * 失败要点提取与输出格式化。进程调度与报告打印见 scripts/check-parallel.mjs。
 * 与执行环境解耦后可单独调用验证，无需启动子进程。
 */

import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';

// ===== 任务与执行参数 =====

/** 任务名合法字符：仅允许脚本名常用字符，避免经 shell 拼接注入 */
export const TASK_NAME_PATTERN = /^[a-zA-Z0-9:_-]+$/;

/** 全量门禁任务：显式手动全量入口；类型检查固定走串行单元，避免双 tsgo 并行拉高内存峰值 */
export const FULL_TASKS = Object.freeze(['rules:check', 'docs:lint', 'i18n:check', 'lint', 'typecheck:serial']);

/** 快速门禁任务（pre-commit）：全部降级为增量/定向；类型检查由 pre-push（typecheck:serial 全量）与 CI 兜底 */
export const FAST_TASKS = Object.freeze(['rules:changed', 'docs:lint', 'i18n:check', 'lint:changed']);

/** 推送门禁任务（pre-push）：全量类型检查（串行控内存）+ 全量规范扫描，类型错误的最终兜底 */
export const PUSH_TASKS = Object.freeze(['typecheck:serial', 'rules:check']);

/** 疑似运行时崩溃的退出码，命中且未超时时重试 */
export const CRASH_EXIT_CODES = Object.freeze([132, 133, 134, 135, 136, 138, 139]);

/** 单任务最大尝试次数（含首次） */
export const MAX_ATTEMPTS = 3;

/** 单任务输出保留上限（字符），超出后仅保留末尾内容 */
export const MAX_OUTPUT_BYTES = 512 * 1024;

/** 默认并发上限：无论 CPU 核数多少，默认最多同时跑 2 个门禁任务，控制内存峰值 */
export const MAX_DEFAULT_CONCURRENCY = 2;

/** 单个并发任务的内存预算估算值（字节），用于按可用内存自动降并发 */
export const TASK_MEMORY_BUDGET_BYTES = 2 * 1024 ** 3;

/** 为系统保留的最小可用内存（字节），低于该值只允许单任务串行执行 */
export const MIN_FREE_MEMORY_BYTES = 1.5 * 1024 ** 3;

/** 单任务默认超时（秒） */
export const DEFAULT_TIMEOUT_SECONDS = 600;

/** 进程退出后等待输出流排空的上限（毫秒），防止被孙子进程占用的管道拖住 */
export const DRAIN_SETTLE_MS = 5000;

/** 单个任务最多提取的失败要点条数 */
export const FAILURE_HIGHLIGHT_LIMIT = 5;

// ===== 子进程环境清洗 =====

/** 需要从子进程环境中移除的前缀（云厂商凭据） */
export const SCRUBBED_ENV_PREFIXES = Object.freeze(['AWS_', 'GOOGLE_CLOUD_']);

/** 需要从子进程环境中移除的具体变量名 */
export const SCRUBBED_ENV_NAMES = Object.freeze([
	'GITHUB_TOKEN',
	'GH_TOKEN',
	'COPILOT_GITHUB_TOKEN',
	'GOOGLE_APPLICATION_CREDENTIALS',
	'ANTHROPIC_OAUTH_TOKEN',
	'XAI_OAUTH_TOKEN',
]);

/** 失败要点识别：测试失败标记、套件失败、类型错误、ESLint stylish、通用 FAILED */
const FAILURE_HIGHLIGHT_PATTERNS = Object.freeze([
	/^\s*[✕✗×]\s+\S/,
	/^\s*(FAIL|ERROR|FAILED)\b/,
	/error TS\d+:/,
	/^\s*\d+:\d+\s+error\s/,
	/\bFAILED\b/,
]);

/**
 * 判定变量是否属于需要清洗的凭据类变量。
 * 统一按大写比较：环境变量名在 Windows 上大小写不敏感，凭据类变量不应因大小写差异漏网。
 */
export function isScrubbedEnvVar(key) {
	const upper = key.toUpperCase();
	if (SCRUBBED_ENV_NAMES.includes(upper)) return true;
	if (SCRUBBED_ENV_PREFIXES.some((prefix) => upper.startsWith(prefix))) return true;
	if (/(_API_KEY|_OAUTH_TOKEN)$/.test(upper)) return true;
	return upper.includes('BEARER_TOKEN');
}

/**
 * 构造子进程环境：移除凭据类变量并固定颜色开关，
 * 使门禁任务在本地与流水线上输出形态一致。
 */
export function buildChildEnv(base = process.env) {
	const env = {};
	for (const [key, value] of Object.entries(base)) {
		if (value === undefined) continue;
		if (isScrubbedEnvVar(key)) continue;
		env[key] = value;
	}
	// 流水线标记置空，避免工具切换到平台专属的注释/颜色格式
	env.GITHUB_ACTIONS = '';
	env.FORCE_COLOR = '0';
	env.NO_COLOR = '1';
	return env;
}

// ===== 参数解析与预算 =====

/** 是否运行在流水线环境 */
export function isCI(env = process.env) {
	const value = String(env.CI ?? '').toLowerCase();
	return value === '1' || value === 'true' || value === 'yes';
}

/** 单任务超时（毫秒）：CHECK_TIMEOUT 以秒为单位，非法值回退默认 */
export function resolveTimeoutMs(env = process.env) {
	const raw = Number(env.CHECK_TIMEOUT);
	return Number.isFinite(raw) && raw > 0 ? raw * 1000 : DEFAULT_TIMEOUT_SECONDS * 1000;
}

/** 默认并发预算：不低于 1，取任务数、CPU 核数与默认上限三者最小值，避免默认一次性拉起全部重任务 */
export function budgetedParallel(taskCount, cores = availableParallelism?.() ?? 1) {
	const safeCores = Math.max(1, Number(cores) || 1);
	return Math.max(1, Math.min(Math.max(1, taskCount), safeCores, MAX_DEFAULT_CONCURRENCY));
}

/**
 * 内存感知的并发决策：显式指定的并发原样采用；未显式指定时按可用内存自动下调。
 * 每个并发任务按 2GB 预算估算，并预留 1.5GB 给系统，可用内存不足时至少保留 1 路串行。
 * @param {{ requested?: string | number | null, taskCount: number, cores?: number, freeMemBytes?: number | null }} input
 * @returns {{ concurrency: number, degraded: boolean, reason: string }} 并发决策结果
 */
export function resolveMemoryAwareConcurrency({ requested, taskCount, cores = availableParallelism?.() ?? 1, freeMemBytes = null }) {
	const explicit = requested !== undefined && requested !== null && requested !== '';
	const planned = resolveConcurrency(explicit ? requested : null, taskCount, cores);
	if (explicit) return { concurrency: planned, degraded: false, reason: '' };
	if (!Number.isFinite(freeMemBytes) || freeMemBytes === null) return { concurrency: planned, degraded: false, reason: '' };
	const usable = Number(freeMemBytes) - MIN_FREE_MEMORY_BYTES;
	const allowed = usable >= TASK_MEMORY_BUDGET_BYTES ? Math.floor(usable / TASK_MEMORY_BUDGET_BYTES) : 1;
	const concurrency = Math.max(1, Math.min(planned, allowed));
	if (concurrency >= planned) return { concurrency, degraded: false, reason: '' };
	const freeGb = (Number(freeMemBytes) / 1024 ** 3).toFixed(1);
	return {
		concurrency,
		degraded: true,
		reason: `可用内存 ${freeGb}GB，并发由 ${planned} 降为 ${concurrency}（每任务预算 2GB，系统保留 1.5GB；CHECK_CONCURRENCY 可强制指定）`,
	};
}

/**
 * 解析并发宽度：支持正整数与 all/max，非法值直接抛错而不是静默兜底，
 * 避免用户以为设置了并发实际却按默认执行。
 */
export function resolveConcurrency(raw, taskCount, cores = availableParallelism?.() ?? 1) {
	const max = Math.max(1, taskCount);
	if (raw === undefined || raw === null || raw === '') return budgetedParallel(taskCount, cores);
	const text = String(raw).trim().toLowerCase();
	if (text === 'all' || text === 'max') return max;
	if (!/^\d+$/.test(text)) throw new Error(`非法并发值：${raw}（应为正整数或 all）`);
	const value = Number(text);
	if (value < 1) throw new Error(`非法并发值：${raw}（需不小于 1）`);
	return Math.min(value, max);
}

/** 解析命令行参数；未知选项与非法任务名立即报错 */
export function parseArgs(argv) {
	const options = { tasks: [], concurrency: null, verbose: false, dryRun: false, fast: false, push: false };
	for (const arg of argv) {
		if (arg === '--fast') options.fast = true;
		else if (arg === '--push') options.push = true;
		else if (arg === '--verbose' || arg === '--full') options.verbose = true;
		else if (arg === '--dry-run') options.dryRun = true;
		else if (arg.startsWith('--concurrency=')) options.concurrency = arg.slice('--concurrency='.length);
		else if (arg.startsWith('--')) throw new Error(`未知参数：${arg}`);
		else if (TASK_NAME_PATTERN.test(arg)) options.tasks.push(arg);
		else throw new Error(`非法任务名：${arg}`);
	}
	// --push 优先级最高（显式门禁语义），其次 --fast，最后全量
	if (!options.tasks.length) {
		if (options.push) options.tasks = [...PUSH_TASKS];
		else if (options.fast) options.tasks = [...FAST_TASKS];
		else options.tasks = [...FULL_TASKS];
	}
	return options;
}

// ===== 输出格式化 =====

/** 按是否启用颜色生成着色函数 */
export function createPainter(useColor) {
	return (code, text) => (useColor ? `\u001b[${code}m${text}\u001b[0m` : text);
}

/** 是否启用彩色输出：NO_COLOR 优先，FORCE_COLOR 次之，其余取决于是否交互终端 */
export function shouldUseColor(env = process.env, isTTY = false) {
	if (env.NO_COLOR) return false;
	if (env.FORCE_COLOR && env.FORCE_COLOR !== '0') return true;
	return isTTY === true;
}

/** 时长格式化：秒级保留一位小数，分钟级取整 */
export function formatDuration(ms) {
	const seconds = ms / 1000;
	if (seconds < 10) return `${seconds.toFixed(1)}s`;
	if (seconds < 60) return `${Math.round(seconds)}s`;
	return `${Math.floor(seconds / 60)}m${Math.round(seconds % 60)}s`;
}

/** 截断长文本，避免提示行过长 */
export function truncate(text, max = 120) {
	return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}

/** 失败描述：区分启动失败、超时、信号终止与普通非零退出，并提示可调参数 */
export function describeFailure(outcome) {
	if (outcome.spawnError) return `启动失败：${outcome.spawnError}`;
	if (outcome.timedOut) {
		return `超过 ${formatDuration(outcome.timeoutMs)} 未结束，已强制终止（CHECK_TIMEOUT 可调整，单位秒）`;
	}
	if (outcome.signal) return `被信号 ${outcome.signal} 终止`;
	return `退出码 ${outcome.exitCode}`;
}

/** 从任务输出中提取失败要点，便于在进度行与报告里快速定位 */
export function pickFailureHighlights(output, limit = FAILURE_HIGHLIGHT_LIMIT) {
	if (!output) return [];
	const seen = new Set();
	const highlights = [];
	for (const rawLine of output.split(/\r?\n/)) {
		const line = rawLine.trim();
		if (!line || line.length > 200) continue;
		if (!FAILURE_HIGHLIGHT_PATTERNS.some((pattern) => pattern.test(line))) continue;
		if (seen.has(line)) continue;
		seen.add(line);
		highlights.push(line);
		if (highlights.length >= limit) break;
	}
	return highlights;
}

/** 进度行：任务结束即输出一行；失败时附上首条失败要点 */
export function formatProgressLine(outcome, paint = (code, text) => text) {
	const status = outcome.failed ? paint(31, '✗') : paint(32, '✓');
	const retry = outcome.attempts > 1 ? paint(33, ` ↻×${outcome.attempts - 1}`) : '';
	const parts = [`  ${status} ${outcome.task}${retry}`, paint(90, formatDuration(outcome.durationMs))];
	const highlights = outcome.highlights ?? [];
	if (outcome.failed) {
		const head = highlights.length ? `${truncate(highlights[0], 100)}` : describeFailure(outcome);
		const more = highlights.length > 1 ? `（+${highlights.length - 1} 条）` : '';
		parts.push(paint(90, '—'), `${head}${more}`);
	}
	return parts.join(' ');
}

/** 收尾汇总行 */
export function formatSummaryFooter(total, failed, totalMs, paint = (code, text) => text) {
	const passed = total - failed;
	const summary = failed ? paint(31, `[check] ${passed}/${total} 通过，${failed} 项失败`) : paint(32, `[check] 全部 ${total} 项通过`);
	return `${summary} ${paint(90, formatDuration(totalMs))}`;
}

/** 失败报告的段标题 */
export function formatFailureHeader(index, total, paint = (code, text) => text) {
	return paint(31, `━━━ ${total - index + 1}/${total} 项失败 ━━━`);
}

/**
 * 构造子进程启动计划：
 * - Windows 经 shell 执行单条命令字符串（避免以数组传参触发参数拼接的安全弃用告警）；
 * - 其它平台直接以参数数组执行并启用独立进程组，便于整组终止。
 */
export function spawnPlan(task, { platform = process.platform, cwd, env = buildChildEnv() } = {}) {
	const baseOptions = { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] };
	if (platform === 'win32') {
		return { command: `pnpm run ${task}`, args: [], options: { ...baseOptions, shell: true } };
	}
	return { command: 'pnpm', args: ['run', task], options: { ...baseOptions, detached: true } };
}

/** 判定是否以入口脚本方式直接执行（被 import 时不自动运行主流程） */
export function isMainModule(moduleUrl, argvPath, platform = process.platform) {
	if (!argvPath) return false;
	try {
		const self = fileURLToPath(moduleUrl);
		const normalize = (value) => (platform === 'win32' ? value.toLowerCase() : value);
		return normalize(self) === normalize(argvPath);
	} catch {
		return false;
	}
}
