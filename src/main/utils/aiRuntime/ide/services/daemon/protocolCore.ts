/**
 * protocolCore — 守护进程协议的手写校验器。
 *
 * 校验策略：**未知键一律拒绝**。线上出现未识别的字段意味着调用方与守护进程
 * 对契约的理解已经分叉，静默丢弃会让双方都以为对方按自己的约定执行。
 * 校验失败一律抛错，由协议层转成失败响应，不做静默兜底。
 */

import type {
	DaemonOperation,
	DaemonReadySpec,
	DaemonSnapshot,
	DaemonSpec,
	DaemonState,
	DaemonWireRequest,
} from './protocolTypes';

/** 合法状态集合 */
const DAEMON_STATES: readonly DaemonState[] = [
	'starting',
	'running',
	'ready',
	'restarting',
	'stopping',
	'exited',
	'failed',
];

/** 合法重启策略集合 */
const RESTART_POLICIES = ['no', 'on-failure', 'always'] as const;

/** 合法生命周期模式集合 */
const LIFECYCLE_MODES = ['session', 'persist', 'detached'] as const;

/** 合法信号集合 */
const SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGQUIT', 'SIGKILL'] as const;

/** 构造协议校验错误 */
function invalid(label: string, detail: string): Error {
	return new Error(`invalid ${label}: ${detail}`);
}

/** 判定是否为普通对象（非数组、非 null） */
function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 判定是否为非空字符串 */
function isNonEmptyString(value: unknown): value is string {
	return typeof value === 'string' && value.trim() !== '';
}

/** 判定是否为整数 */
function isInteger(value: unknown): value is number {
	return typeof value === 'number' && Number.isInteger(value);
}

/** 判定是否为布尔值 */
function isBoolean(value: unknown): value is boolean {
	return typeof value === 'boolean';
}

/** 校验未声明的键（出现即报错） */
function assertNoExtraKeys(
	label: string,
	value: Record<string, unknown>,
	allowed: readonly string[],
): void {
	for (const key of Object.keys(value)) {
		if (!allowed.includes(key)) {
			throw invalid(label, `unknown key "${key}"`);
		}
	}
}

/** 校验字符串→字符串映射 */
function parseStringRecord(label: string, raw: unknown): Record<string, string> {
	if (!isRecord(raw)) {
		throw invalid(label, 'must be an object');
	}
	const out: Record<string, string> = {};
	for (const [key, value] of Object.entries(raw)) {
		if (typeof value !== 'string') {
			throw invalid(label, `value of "${key}" must be a string`);
		}
		out[key] = value;
	}
	return out;
}

/** 校验就绪握手条件 */
function parseReadySpec(label: string, raw: unknown): DaemonReadySpec {
	if (!isRecord(raw)) {
		throw invalid(label, 'must be an object');
	}
	assertNoExtraKeys(label, raw, ['log', 'port', 'host', 'timeoutMs']);
	const timeoutMs = raw.timeoutMs;
	if (!isInteger(timeoutMs) || timeoutMs <= 0) {
		throw invalid(label, 'timeoutMs must be a positive integer');
	}
	const spec: DaemonReadySpec = { timeoutMs };
	if (raw.log !== undefined) {
		if (typeof raw.log !== 'string') {
			throw invalid(label, 'log must be a string');
		}
		spec.log = raw.log;
	}
	if (raw.port !== undefined) {
		if (!isInteger(raw.port) || raw.port < 1 || raw.port > 65535) {
			throw invalid(label, 'port must be an integer between 1 and 65535');
		}
		spec.port = raw.port;
	}
	if (raw.host !== undefined) {
		if (typeof raw.host !== 'string') {
			throw invalid(label, 'host must be a string');
		}
		spec.host = raw.host;
	}
	return spec;
}

/**
 * 校验启动规格。
 * @param raw 原始载荷
 * @returns 启动规格
 */
export function parseDaemonSpec(raw: unknown): DaemonSpec {
	if (!isRecord(raw)) {
		throw invalid('DaemonSpec', 'must be an object');
	}
	assertNoExtraKeys('DaemonSpec', raw, [
		'name',
		'application',
		'args',
		'env',
		'cwd',
		'pty',
		'ready',
		'restart',
		'persist',
		'detached',
	]);
	if (!isNonEmptyString(raw.name)) {
		throw invalid('DaemonSpec', 'name must be a non-empty string');
	}
	if (!isNonEmptyString(raw.application)) {
		throw invalid('DaemonSpec', 'application must be a non-empty string');
	}
	if (!Array.isArray(raw.args) || raw.args.some((item) => typeof item !== 'string')) {
		throw invalid('DaemonSpec', 'args must be an array of strings');
	}
	if (!isNonEmptyString(raw.cwd)) {
		throw invalid('DaemonSpec', 'cwd must be a non-empty string');
	}
	if (!isBoolean(raw.pty)) {
		throw invalid('DaemonSpec', 'pty must be a boolean');
	}
	if (!isBoolean(raw.persist)) {
		throw invalid('DaemonSpec', 'persist must be a boolean');
	}
	if (!isBoolean(raw.detached)) {
		throw invalid('DaemonSpec', 'detached must be a boolean');
	}
	if (!RESTART_POLICIES.includes(raw.restart as (typeof RESTART_POLICIES)[number])) {
		throw invalid('DaemonSpec', 'restart must be one of no / on-failure / always');
	}
	const spec: DaemonSpec = {
		name: raw.name,
		application: raw.application,
		args: raw.args as string[],
		env: parseStringRecord('DaemonSpec.env', raw.env),
		cwd: raw.cwd,
		pty: raw.pty,
		restart: raw.restart as DaemonSpec['restart'],
		persist: raw.persist,
		detached: raw.detached,
	};
	if (raw.ready !== undefined) {
		spec.ready = parseReadySpec('DaemonSpec.ready', raw.ready);
	}
	return spec;
}

/**
 * 校验运行快照。
 * @param raw 原始载荷
 * @returns 运行快照
 */
export function parseDaemonSnapshot(raw: unknown): DaemonSnapshot {
	if (!isRecord(raw)) {
		throw invalid('DaemonSnapshot', 'must be an object');
	}
	assertNoExtraKeys('DaemonSnapshot', raw, [
		'name',
		'id',
		'state',
		'pid',
		'createdAt',
		'startedAt',
		'readyAt',
		'exitedAt',
		'exitCode',
		'exitReason',
		'restartCount',
		'outputBytes',
		'owner',
		'readyMatch',
		'readyPending',
		'persist',
		'detached',
	]);
	if (!isNonEmptyString(raw.name)) {
		throw invalid('DaemonSnapshot', 'name must be a non-empty string');
	}
	if (!isNonEmptyString(raw.id)) {
		throw invalid('DaemonSnapshot', 'id must be a non-empty string');
	}
	if (!DAEMON_STATES.includes(raw.state as DaemonState)) {
		throw invalid('DaemonSnapshot', 'state must be one of the seven known states');
	}
	if (typeof raw.createdAt !== 'number' || typeof raw.startedAt !== 'number') {
		throw invalid('DaemonSnapshot', 'createdAt and startedAt must be numbers');
	}
	if (!isInteger(raw.restartCount) || raw.restartCount < 0) {
		throw invalid('DaemonSnapshot', 'restartCount must be a non-negative integer');
	}
	if (!isInteger(raw.outputBytes) || raw.outputBytes < 0) {
		throw invalid('DaemonSnapshot', 'outputBytes must be a non-negative integer');
	}
	if (!isBoolean(raw.persist) || !isBoolean(raw.detached)) {
		throw invalid('DaemonSnapshot', 'persist and detached must be booleans');
	}
	const snapshot: DaemonSnapshot = {
		name: raw.name,
		id: raw.id,
		state: raw.state as DaemonState,
		createdAt: raw.createdAt,
		startedAt: raw.startedAt,
		restartCount: raw.restartCount,
		outputBytes: raw.outputBytes,
		persist: raw.persist,
		detached: raw.detached,
	};
	if (raw.pid !== undefined) {
		if (!isInteger(raw.pid) || raw.pid <= 0) {
			throw invalid('DaemonSnapshot', 'pid must be a positive integer');
		}
		snapshot.pid = raw.pid;
	}
	for (const key of ['readyAt', 'exitedAt', 'exitCode'] as const) {
		const value = raw[key];
		if (value !== undefined) {
			if (typeof value !== 'number') {
				throw invalid('DaemonSnapshot', `${key} must be a number`);
			}
			snapshot[key] = value;
		}
	}
	for (const key of ['exitReason', 'owner', 'readyMatch'] as const) {
		const value = raw[key];
		if (value !== undefined) {
			if (typeof value !== 'string') {
				throw invalid('DaemonSnapshot', `${key} must be a string`);
			}
			snapshot[key] = value;
		}
	}
	if (raw.readyPending !== undefined) {
		if (
			!Array.isArray(raw.readyPending) ||
			raw.readyPending.some((item) => item !== 'log' && item !== 'port')
		) {
			throw invalid('DaemonSnapshot', 'readyPending must be an array of log / port');
		}
		snapshot.readyPending = raw.readyPending as ('log' | 'port')[];
	}
	return snapshot;
}

/** 校验操作载荷（按 op 分派） */
function parseOperation(raw: unknown): DaemonOperation {
	if (!isRecord(raw)) {
		throw invalid('DaemonOperation', 'must be an object');
	}
	const op = raw.op;
	if (typeof op !== 'string') {
		throw invalid('DaemonOperation', 'op must be a string');
	}
	switch (op) {
		case 'ping':
		case 'list':
		case 'shutdown': {
			assertNoExtraKeys('DaemonOperation', raw, ['op']);
			return { op };
		}
		case 'start': {
			assertNoExtraKeys('DaemonOperation', raw, ['op', 'spec', 'owner', 'replace', 'awaitReady']);
			const spec = parseDaemonSpec(raw.spec);
			const operation: DaemonOperation = { op: 'start', spec };
			if (raw.owner !== undefined) {
				if (!isNonEmptyString(raw.owner)) {
					throw invalid('DaemonOperation', 'owner must be a non-empty string');
				}
				operation.owner = raw.owner;
			}
			for (const key of ['replace', 'awaitReady'] as const) {
				const value = raw[key];
				if (value !== undefined) {
					if (!isBoolean(value)) {
						throw invalid('DaemonOperation', `${key} must be a boolean`);
					}
					operation[key] = value;
				}
			}
			return operation;
		}
		case 'logs': {
			assertNoExtraKeys('DaemonOperation', raw, [
				'op',
				'name',
				'lines',
				'head',
				'grep',
				'follow',
				'cursor',
				'timeoutMs',
			]);
			if (!isNonEmptyString(raw.name)) {
				throw invalid('DaemonOperation', 'name must be a non-empty string');
			}
			if (!isInteger(raw.lines) || raw.lines <= 0) {
				throw invalid('DaemonOperation', 'lines must be a positive integer');
			}
			if (!isBoolean(raw.head) || !isBoolean(raw.follow)) {
				throw invalid('DaemonOperation', 'head and follow must be booleans');
			}
			if (!isInteger(raw.timeoutMs) || raw.timeoutMs <= 0) {
				throw invalid('DaemonOperation', 'timeoutMs must be a positive integer');
			}
			const operation: DaemonOperation = {
				op: 'logs',
				name: raw.name,
				lines: raw.lines,
				head: raw.head,
				follow: raw.follow,
				timeoutMs: raw.timeoutMs,
			};
			if (raw.grep !== undefined) {
				if (typeof raw.grep !== 'string') {
					throw invalid('DaemonOperation', 'grep must be a string');
				}
				operation.grep = raw.grep;
			}
			if (raw.cursor !== undefined) {
				if (!isInteger(raw.cursor) || raw.cursor < 0) {
					throw invalid('DaemonOperation', 'cursor must be a non-negative integer');
				}
				operation.cursor = raw.cursor;
			}
			return operation;
		}
		case 'wait': {
			assertNoExtraKeys('DaemonOperation', raw, ['op', 'name', 'for', 'pattern', 'timeoutMs']);
			if (!isNonEmptyString(raw.name)) {
				throw invalid('DaemonOperation', 'name must be a non-empty string');
			}
			if (raw.for !== 'ready' && raw.for !== 'exit') {
				throw invalid('DaemonOperation', 'for must be ready or exit');
			}
			if (!isInteger(raw.timeoutMs) || raw.timeoutMs <= 0) {
				throw invalid('DaemonOperation', 'timeoutMs must be a positive integer');
			}
			const operation: DaemonOperation = {
				op: 'wait',
				name: raw.name,
				for: raw.for,
				timeoutMs: raw.timeoutMs,
			};
			if (raw.pattern !== undefined) {
				if (typeof raw.pattern !== 'string') {
					throw invalid('DaemonOperation', 'pattern must be a string');
				}
				operation.pattern = raw.pattern;
			}
			return operation;
		}
		case 'send': {
			assertNoExtraKeys('DaemonOperation', raw, ['op', 'name', 'data', 'signal']);
			if (!isNonEmptyString(raw.name)) {
				throw invalid('DaemonOperation', 'name must be a non-empty string');
			}
			const operation: DaemonOperation = { op: 'send', name: raw.name };
			if (raw.data !== undefined) {
				if (typeof raw.data !== 'string') {
					throw invalid('DaemonOperation', 'data must be a string');
				}
				operation.data = raw.data;
			}
			if (raw.signal !== undefined) {
				if (!SIGNALS.includes(raw.signal as (typeof SIGNALS)[number])) {
					throw invalid('DaemonOperation', 'signal must be a known signal name');
				}
				operation.signal = raw.signal as 'SIGINT';
			}
			return operation;
		}
		case 'stop': {
			assertNoExtraKeys('DaemonOperation', raw, ['op', 'name', 'timeoutMs', 'id']);
			if (!isNonEmptyString(raw.name)) {
				throw invalid('DaemonOperation', 'name must be a non-empty string');
			}
			if (!isInteger(raw.timeoutMs) || raw.timeoutMs <= 0) {
				throw invalid('DaemonOperation', 'timeoutMs must be a positive integer');
			}
			const operation: DaemonOperation = { op: 'stop', name: raw.name, timeoutMs: raw.timeoutMs };
			if (raw.id !== undefined) {
				if (!isNonEmptyString(raw.id)) {
					throw invalid('DaemonOperation', 'id must be a non-empty string');
				}
				operation.id = raw.id;
			}
			return operation;
		}
		case 'restart':
		case 'describe': {
			assertNoExtraKeys('DaemonOperation', raw, ['op', 'name']);
			if (!isNonEmptyString(raw.name)) {
				throw invalid('DaemonOperation', 'name must be a non-empty string');
			}
			return op === 'restart' ? { op: 'restart', name: raw.name } : { op: 'describe', name: raw.name };
		}
		case 'mode': {
			assertNoExtraKeys('DaemonOperation', raw, ['op', 'name', 'mode']);
			if (!isNonEmptyString(raw.name)) {
				throw invalid('DaemonOperation', 'name must be a non-empty string');
			}
			if (!LIFECYCLE_MODES.includes(raw.mode as (typeof LIFECYCLE_MODES)[number])) {
				throw invalid('DaemonOperation', 'mode must be session / persist / detached');
			}
			return { op: 'mode', name: raw.name, mode: raw.mode as 'session' };
		}
		case 'cancel': {
			assertNoExtraKeys('DaemonOperation', raw, ['op', 'requestId']);
			if (!isNonEmptyString(raw.requestId)) {
				throw invalid('DaemonOperation', 'requestId must be a non-empty string');
			}
			return { op: 'cancel', requestId: raw.requestId };
		}
		default:
			throw invalid('DaemonOperation', `unknown op "${op}"`);
	}
}

/**
 * 校验线上请求信封。
 * @param raw 原始载荷
 * @returns 请求信封
 */
export function parseDaemonWireRequest(raw: unknown): DaemonWireRequest {
	if (!isRecord(raw)) {
		throw invalid('DaemonWireRequest', 'must be an object');
	}
	assertNoExtraKeys('DaemonWireRequest', raw, ['id', 'token', 'operation', 'completionAcks']);
	if (!isNonEmptyString(raw.id)) {
		throw invalid('DaemonWireRequest', 'id must be a non-empty string');
	}
	if (!isNonEmptyString(raw.token)) {
		throw invalid('DaemonWireRequest', 'token must be a non-empty string');
	}
	const request: DaemonWireRequest = {
		id: raw.id,
		token: raw.token,
		operation: parseOperation(raw.operation),
	};
	if (raw.completionAcks !== undefined) {
		if (!Array.isArray(raw.completionAcks) || raw.completionAcks.some((item) => typeof item !== 'string')) {
			throw invalid('DaemonWireRequest', 'completionAcks must be an array of strings');
		}
		request.completionAcks = raw.completionAcks as string[];
	}
	return request;
}
