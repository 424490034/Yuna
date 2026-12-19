#!/usr/bin/env node
/**
 * 并行门禁执行器
 *
 * 把若干互不依赖的校验任务放进固定宽度工作池并发执行，避免逐条串行等待；
 * 成功任务只保留一行进度，失败任务在收尾阶段回放完整输出，兼顾速度与可读性。
 *
 * 用法：
 *   node scripts/check-parallel.mjs                    全量门禁（四项并行）
 *   node scripts/check-parallel.mjs --fast             pre-commit 快速门禁（全部增量/定向）
 *   node scripts/check-parallel.mjs --push             pre-push 门禁（全量 typecheck 串行 + 全量规范）
 *   node scripts/check-parallel.mjs --concurrency=2    指定并发宽度（all 表示不限）
 *   node scripts/check-parallel.mjs rules:check        只执行指定任务
 *   node scripts/check-parallel.mjs --dry-run          仅打印执行计划
 *   node scripts/check-parallel.mjs --verbose          实时输出全部日志
 *
 * 环境变量：
 *   CHECK_CONCURRENCY  并发宽度（正整数或 all），等价于 --concurrency
 *   CHECK_TIMEOUT      单任务超时（秒），默认 600
 */

import { spawn, spawnSync } from 'node:child_process';
import { availableParallelism, freemem } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
	DRAIN_SETTLE_MS,
	MAX_ATTEMPTS,
	MAX_OUTPUT_BYTES,
	CRASH_EXIT_CODES,
	createPainter,
	describeFailure,
	formatDuration,
	formatFailureHeader,
	formatProgressLine,
	formatSummaryFooter,
	isCI,
	isMainModule,
	parseArgs,
	pickFailureHighlights,
	resolveMemoryAwareConcurrency,
	resolveTimeoutMs,
	shouldUseColor,
	spawnPlan,
} from './lib/check-parallel-core.mjs';

/** 仓库根目录（本脚本位于 scripts/ 下） */
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

/**
 * 创建可取消的增量输出收集。
 * 退出后若管道被未回收的孙子进程占用，可主动取消以免一直等待。
 */
function createDrain(stream) {
	let text = '';
	let settled = false;
	let resolveSettled;
	const settledPromise = new Promise((resolve) => {
		resolveSettled = resolve;
	});
	const onData = (chunk) => {
		text += chunk.toString();
		// 超出上限只保留末尾，避免异常任务把内存撑满
		if (text.length > MAX_OUTPUT_BYTES) text = text.slice(-MAX_OUTPUT_BYTES);
	};
	const finish = () => {
		if (settled) return;
		settled = true;
		stream?.off('data', onData);
		resolveSettled();
	};
	stream?.on('data', onData);
	stream?.on('end', finish);
	stream?.on('close', finish);
	stream?.on('error', finish);
	return {
		get text() {
			return text;
		},
		promise: settledPromise,
		cancel: finish,
	};
}

/** 在限定时间内等待若干输出流排空；超时则取消并等待其收尾 */
async function settleWithin(promise, ms, onTimeout) {
	let timer;
	const settled = await Promise.race([
		promise.then(() => true),
		new Promise((resolve) => {
			timer = setTimeout(() => resolve(false), ms);
		}),
	]);
	clearTimeout(timer);
	if (settled) return;
	onTimeout();
	// 取消后句柄会立即收尾，此处等待可避免悬挂的监听器
	await promise.catch(() => undefined);
}

/** 终止子进程树：Windows 走 taskkill，其它平台走进程组 */
function killTree(child) {
	if (!child.pid) return;
	if (process.platform === 'win32') {
		spawnSync('taskkill', ['/F', '/T', '/PID', String(child.pid)], { stdio: 'ignore' });
		return;
	}
	try {
		process.kill(-child.pid, 'SIGKILL');
	} catch {
		try {
			child.kill('SIGKILL');
		} catch {
			// 进程可能已退出
		}
	}
}

/** 执行一次门禁任务，永不 reject，统一以结构化结果返回 */
async function runAttempt(task, timeoutMs, verbose) {
	const startedAt = Date.now();
	const plan = spawnPlan(task, { cwd: ROOT });
	const child = spawn(plan.command, plan.args, plan.options);
	const out = createDrain(child.stdout);
	const err = createDrain(child.stderr);
	if (verbose) {
		child.stdout?.on('data', (chunk) => process.stdout.write(chunk));
		child.stderr?.on('data', (chunk) => process.stderr.write(chunk));
	}

	let timedOut = false;
	let spawnError = null;
	// 超时看门狗：到点强杀并标记，避免任务永久挂起
	const watchdog = setTimeout(() => {
		timedOut = true;
		killTree(child);
	}, timeoutMs);

	const exit = await new Promise((resolve) => {
		child.on('error', (error) => {
			spawnError = error?.message ?? String(error);
			resolve({ code: null, signal: null });
		});
		child.on('close', (code, signal) => resolve({ code, signal }));
	});
	clearTimeout(watchdog);

	// 退出后限时排空输出；孙子进程占着管道时取消收集，不再无限等待
	await settleWithin(Promise.all([out.promise, err.promise]), DRAIN_SETTLE_MS, () => {
		out.cancel();
		err.cancel();
	});

	const note = timedOut ? `\n[watchdog] 任务超过 ${formatDuration(timeoutMs)}，已强制终止（CHECK_TIMEOUT 可调整，单位秒）\n` : '';
	return {
		task,
		exitCode: exit.code,
		signal: exit.signal,
		timedOut,
		timeoutMs,
		spawnError,
		output: `${out.text}${err.text}${note}`,
		durationMs: Date.now() - startedAt,
	};
}

/** 带崩溃重试的任务执行：疑似崩溃且未超时时重跑，并提示重试过程 */
async function runTask(task, timeoutMs, verbose, paint) {
	let attempt = 0;
	let result = await runAttempt(task, timeoutMs, verbose);
	while (
		attempt + 1 < MAX_ATTEMPTS &&
		!result.timedOut &&
		!result.spawnError &&
		result.exitCode !== 0 &&
		CRASH_EXIT_CODES.includes(result.exitCode)
	) {
		attempt += 1;
		process.stdout.write(
			`  ${paint(33, '↻')} ${task} 异常退出（退出码 ${result.exitCode}），正在重试（第 ${attempt}/${MAX_ATTEMPTS - 1} 次）\n`,
		);
		result = await runAttempt(task, timeoutMs, verbose);
	}
	const failed = result.spawnError !== null || result.timedOut || result.exitCode !== 0;
	return { ...result, attempts: attempt + 1, failed, highlights: failed ? pickFailureHighlights(result.output) : [] };
}

/**
 * 固定宽度工作池：以 concurrency 个 worker 并发消费任务队列。
 * 不使用 fail-fast，先跑完全部任务再统一报告，一次性暴露所有问题。
 */
async function runInParallel(tasks, concurrency, timeoutMs, verbose, paint) {
	const queue = [...tasks];
	const outcomes = [];
	const progress = { done: 0, total: tasks.length };
	const width = Math.max(1, Math.min(concurrency, tasks.length));

	/** 单个 worker：循环领取任务直到队列耗尽 */
	async function worker() {
		for (;;) {
			const task = queue.shift();
			if (!task) return;
			if (verbose) {
				progress.done += 1;
				process.stdout.write(`${paint(36, `==> [${progress.done}/${progress.total}]`)} ${task} 开始\n`);
			}
			const outcome = await runTask(task, timeoutMs, verbose, paint);
			outcomes.push(outcome);
			if (!verbose) process.stdout.write(`${formatProgressLine(outcome, paint)}\n`);
		}
	}

	await Promise.all(Array.from({ length: width }, () => worker()));
	return outcomes;
}

/** 串行执行（流水线环境或仅单任务时使用） */
async function runInSeries(tasks, timeoutMs, verbose, paint) {
	const outcomes = [];
	for (const task of tasks) {
		const outcome = await runTask(task, timeoutMs, verbose, paint);
		outcomes.push(outcome);
		if (!verbose) process.stdout.write(`${formatProgressLine(outcome, paint)}\n`);
	}
	return outcomes;
}

/** 主流程：解析参数 → 计算并发 → 执行 → 统一报告 → 设置退出码 */
async function main() {
	const paint = createPainter(shouldUseColor(process.env, process.stdout.isTTY));
	const options = parseArgs(process.argv.slice(2));
	const timeoutMs = resolveTimeoutMs(process.env);
	const cores = Math.max(1, availableParallelism?.() ?? 1);

	// 命令行优先于环境变量；显式指定时即使处于流水线也允许并发
	const requested = options.concurrency ?? process.env.CHECK_CONCURRENCY ?? null;
	const explicit = requested !== null && requested !== '';
	// 未显式指定并发时按当前可用内存自动降并发，避免多任务叠加把机器拖入换页
	const decision = resolveMemoryAwareConcurrency({
		requested,
		taskCount: options.tasks.length,
		cores,
		freeMemBytes: freemem(),
	});
	const concurrency = decision.concurrency;
	const pool = options.tasks.length > 1 && (!isCI() || explicit);

	process.stdout.write(
		`${paint(36, '[check]')} 任务 ${options.tasks.length} 项，并发宽度 ${pool ? concurrency : 1}（CPU ${cores} 核；` +
			`CHECK_CONCURRENCY=all|<n> 调并发，CHECK_TIMEOUT=<秒> 调超时）\n`,
	);
	if (pool && decision.degraded) {
		process.stdout.write(`${paint(33, '[check]')} 已自动降并发：${decision.reason}\n`);
	}
	if (options.dryRun) {
		for (const task of options.tasks) process.stdout.write(`  · pnpm run ${task}\n`);
		process.stdout.write(`  · 超时 ${formatDuration(timeoutMs)}，并发 ${pool ? concurrency : 1}\n`);
		return;
	}

	const startedAt = Date.now();
	const outcomes = pool
		? await runInParallel(options.tasks, concurrency, timeoutMs, options.verbose, paint)
		: await runInSeries(options.tasks, timeoutMs, options.verbose, paint);
	const totalMs = Date.now() - startedAt;

	const failures = outcomes.filter((outcome) => outcome.failed);
	if (failures.length) {
		failures.forEach((outcome, index) => {
			process.stdout.write(`\n${formatFailureHeader(index, failures.length, paint)}\n`);
			process.stdout.write(`${paint(31, `[失败] ${outcome.task}`)} ${paint(90, `（${describeFailure(outcome)}）`)}\n`);
			for (const highlight of outcome.highlights) process.stdout.write(`  ${paint(31, '·')} ${highlight}\n`);
			const body = outcome.output?.trim() ?? '';
			if (!options.verbose && body) process.stdout.write(`\n${body}\n`);
		});
	}

	process.stdout.write(`\n${formatSummaryFooter(outcomes.length, failures.length, totalMs, paint)}\n`);
	if (failures.length) process.exitCode = 1;
}

if (isMainModule(import.meta.url, process.argv[1])) {
	try {
		await main();
	} catch (error) {
		// 参数类错误只给一行提示，避免把堆栈当成主要信息；需要排查时开 CHECK_DEBUG
		process.stderr.write(`[check] ${error?.message ?? String(error)}\n`);
		if (process.env.CHECK_DEBUG) process.stderr.write(`${error?.stack ?? ''}\n`);
		process.exitCode = 1;
	}
}
