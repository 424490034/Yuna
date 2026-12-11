/**
 * osaServerHost — osa-server 子进程守护（54 号设计 §二/§七 V2）
 *
 * 职责：
 * 1. 按需启动 vendored osa-server（动态端口 + OSA_CONFIG/OSA_DATA_DIR 环境注入）。
 * 2. 随 IDE 生命周期优雅停机（SIGTERM/SIGINT → wait → kill）。
 * 3. 崩溃自动重启（指数退避，防风暴上限）。
 * 4. 端口与健康状态查询（nodeServer 代理与渲染层发现用）。
 */

import { spawn, type ChildProcess } from 'node:child_process';
import net from 'node:net';
import path from 'node:path';

import { app } from 'electron';

import { aiLogger } from '../../logger';
import { isYunaQuitInProgress } from '../../routerWin/ide/yunaQuitState';
import { store } from '../../nodeServer/io';
import { StoreStorageKey } from '../../../consts';
import {
	lastOsaKeyEnv,
	syncOsaConfigFromIde,
} from './osaConfigBridge';
import { ideBridgeToken, newIdeBridgeToken } from '../../nodeServer/server/ideAsync/osaIdeBridge';

/** osa-server 二进制解析（开发态：cargo target；打包态：resources/binaries） */
function resolveServerBin(): string | null {
	// info osa 是独立 Rust 工程（rust/osa），产物在其自身 target 下；保留旧路径兜底（历史构建产物）
	const devBin = path.join(app.getAppPath(), 'rust', 'osa', 'target', 'debug', 'osa-server.exe');
	if (fsExists(devBin)) {
		return devBin;
	}
	const legacyBin = path.join(app.getAppPath(), 'rust', 'ide', 'target', 'debug', 'osa-server.exe');
	if (fsExists(legacyBin)) {
		return legacyBin;
	}
	const prodBin = path.join(process.resourcesPath ?? '', 'binaries', 'osa-server', 'osa-server.exe');
	if (fsExists(prodBin)) {
		return prodBin;
	}
	return null;
}

/** 同步存在性判断（独立小函数，避免顶层 import fs） */
function fsExists(p: string): boolean {
	try {
		// eslint-disable-next-line @typescript-eslint/no-require-imports -- 仅探测文件存在，避免引入 fs 全量
		return require('node:fs').existsSync(p);
	} catch {
		return false;
	}
}

/**
 * 探测本机 Python 可执行文件（osa 电脑控制的 Chrome 由 Python 小脚本驱动）。
 * Windows 常见安装只提供 python.exe / py.exe（无 python3），osa 端 uv 下载在 Windows 上不可用，
 * 因此这里显式解析后经 OSA_PYTHON 注入。探测失败返回 undefined（osa 侧自行兜底）。
 */
async function resolveOsaPython(): Promise<string | undefined> {
	if (process.env.OSA_PYTHON) {
		return process.env.OSA_PYTHON;
	}
	const { execFile } = await import('node:child_process');
	const tryWhere = (name: string) =>
		new Promise<string | undefined>((resolve) => {
			execFile('where.exe', [name], { windowsHide: true, timeout: 5000 }, (err, stdout) => {
				if (err || !stdout) {
					resolve(undefined);
					return;
				}
				const first = String(stdout).split(/\r?\n/).find((l) => l.trim().length > 0);
				// WindowsApps 下的 python.exe 是商店跳转壳，不能当真解释器
				resolve(first && !/windowsapps/i.test(first) ? first.trim() : undefined);
			});
		});
	for (const name of ['python3.exe', 'python.exe', 'py.exe']) {
		const hit = await tryWhere(name);
		if (hit) {
			return hit;
		}
	}
	return undefined;
}

/** 守护状态 */
interface HostState {
	/** 子进程（null = 未启动） */
	child: ChildProcess | null;
	/** 实际监听端口（启动成功后回填） */
	port: number | null;
	/** 是否正在停止（防重复 stop） */
	stopping: boolean;
	/** 连续崩溃次数（退避用；健康运行 60s 后清零） */
	crashCount: number;
	/** 重启定时器 */
	restartTimer: NodeJS.Timeout | null;
	/** 最近一次启动时间 */
	startedAt: number | null;
}

/** 守护单例状态 */
const state: HostState = {
	child: null,
	port: null,
	stopping: false,
	crashCount: 0,
	restartTimer: null,
	startedAt: null,
};

/** 崩溃重启退避基数（毫秒） */
const RESTART_BACKOFF_MS = 2_000;
/** 崩溃重启上限（连续 5 次后放弃，等下一次显式 ensure） */
const RESTART_MAX = 5;
/** 健康判定时长：运行超过该时长后崩溃计数清零（毫秒） */
const HEALTHY_AFTER_MS = 60_000;
/** 端口探测超时（毫秒） */
const PORT_PROBE_TIMEOUT_MS = 20_000;

/**
 * 取一个可用本地端口（绑定 0 后由内核分配）。
 * @returns 可用端口
 */
function freePort(): Promise<number> {
	return new Promise((resolve, reject) => {
		const server = net.createServer();
		server.unref();
		server.on('error', reject);
		server.listen(0, '127.0.0.1', () => {
			const address = server.address();
			const port = typeof address === 'object' && address ? address.port : 0;
			server.close(() => (port > 0 ? resolve(port) : reject(new Error('no port'))));
		});
	});
}

/**
 * 等待端口可连（osa-server 起监听即视为 ready；详细健康走 HTTP /api/bootstrap）。
 * @param port 目标端口
 * @param timeoutMs 超时
 * @returns 是否在超时内可连
 */
function waitPort(port: number, timeoutMs: number): Promise<boolean> {
	const deadline = Date.now() + timeoutMs;
	return new Promise((resolve) => {
		const attempt = (): void => {
			if (Date.now() > deadline) {
				resolve(false);
				return;
			}
			const socket = net.connect({ port, host: '127.0.0.1' });
			socket.once('connect', () => {
				socket.destroy();
				resolve(true);
			});
			socket.once('error', () => {
				socket.destroy();
				setTimeout(attempt, 300);
			});
		};
		attempt();
	});
}

/** osa 数据目录（userData/osa：随 IDE 卸载与清理） */
export function osaDataDir(): string {
	return path.join(app.getPath('userData'), 'osa');
}

/**
 * nodeServer 实际监听端口（openServe 启动成功后写入 electron-store；端口被占自动 +1 也以 store 为准）。
 * @returns 端口；还没启动过返回 0（桥 URL 无效，osa 侧按「桥未连接」处理）
 */
function nodeServerPort(): number {
	return Number(store.get(StoreStorageKey.LocalServePort)) || 0;
}

/**
 * 启动 osa-server（已运行则直接返回）。
 * @returns 端口；启动失败返回 null
 */
export async function ensureOsaServer(): Promise<number | null> {
	if (state.child && state.port) {
		return state.port;
	}
	// info 每次启动换新桥令牌：旧子进程的令牌立即失效，避免残留进程继续调桥
	newIdeBridgeToken();
	const bin = resolveServerBin();
	if (!bin) {
		aiLogger.warn('[osa-host] osa-server 二进制不存在（先构建 rust/ide 的 osa crate）');
		return null;
	}
	// info 先同步 IDE 设置到 config.yaml（失败不阻塞启动）
	await syncOsaConfigFromIde(osaDataDir());
	const port = await freePort();
	const keyEnv = lastOsaKeyEnv();
	// info OSA 语义：OSA_CONFIG 是相对 OSA_ROOT 的文件名（config.rs::config_path 用 ROOT.join(name)），
	// OSA_ROOT 缺省为进程 CWD；因此把 OSA_ROOT 指到数据目录、OSA_CONFIG 只给文件名。
	// OSA_RUNTIME_DIR：uv/Python 运行时自举下载目录（runtime.rs：设了才下载，PATH 最前插入 bin）。
	const runtimeDir = path.join(osaDataDir(), 'runtime');
	// info Windows 上 osa 的 sandbox::python_known 只探测 python3 / uv，本机 Python 常以 python.exe 存在：
	// 这里用 where 兜底探测（python3 → python → py），显式注入 OSA_PYTHON，免去 uv 下载链路。
	const osaPython = await resolveOsaPython();
	const env: Record<string, string | undefined> = {
		...process.env,
		OSA_ROOT: osaDataDir(),
		OSA_CONFIG: 'config.yaml',
		OSA_DATA_DIR: osaDataDir(),
		OSA_RUNTIME_DIR: runtimeDir,
		// info 宿主标识：解锁 osa 的 host（本机）电脑后端（pc.rs host_allowed 只认 OSA_DESKTOP 或 macOS）
		OSA_DESKTOP: '1',
		// info IDE 能力桥：nodeServer 实际端口 + 双方共享的桥令牌（osa 侧 ide_bridge.rs 读这两个变量）
		OSA_IDE_BRIDGE_URL: `http://127.0.0.1:${nodeServerPort()}/osa-bridge`,
		OSA_IDE_BRIDGE_TOKEN: ideBridgeToken(),
		...(osaPython ? { OSA_PYTHON: osaPython } : {}),
		...keyEnv,
	};
	const child = spawn(
		bin,
		['--host', '127.0.0.1', '--port', String(port)],
		{
			env,
			windowsHide: true,
			stdio: ['ignore', 'pipe', 'pipe'],
		},
	);
	state.child = child;
	state.port = port;
	state.startedAt = Date.now();
	// info spawn 本身失败（二进制损坏/被杀软拦截）时走 error 事件：按崩溃计入退避
	child.once('error', (err) => {
		aiLogger.error(`[osa-host] osa-server spawn 失败：${err.message}`);
	});
	child.stdout?.on('data', (chunk: Buffer) => {
		aiLogger.info(`[osa-server] ${chunk.toString('utf8').trimEnd()}`);
	});
	child.stderr?.on('data', (chunk: Buffer) => {
		aiLogger.warn(`[osa-server] ${chunk.toString('utf8').trimEnd()}`);
	});
	child.once('exit', (code) => {
		state.child = null;
		state.port = null;
		if (state.stopping || isYunaQuitInProgress()) {
			return;
		}
		// info 健康运行后崩溃计数清零；否则指数退避重启
		const healthy = state.startedAt !== null && Date.now() - state.startedAt > HEALTHY_AFTER_MS;
		state.crashCount = healthy ? 0 : state.crashCount + 1;
		aiLogger.warn(`[osa-host] osa-server 退出 code=${code} crash=${state.crashCount}`);
		if (state.crashCount < RESTART_MAX && !state.restartTimer) {
			const delay = RESTART_BACKOFF_MS * 2 ** Math.min(state.crashCount, 4);
			state.restartTimer = setTimeout(() => {
				state.restartTimer = null;
				void ensureOsaServer();
			}, delay);
		}
	});
	const ready = await waitPort(port, PORT_PROBE_TIMEOUT_MS);
	if (!ready) {
		aiLogger.error('[osa-host] osa-server 端口探测超时');
		return state.child && state.port ? state.port : null;
	}
	return port;
}

/**
 * 查询当前端口（不触发启动；nodeServer 代理用）。
 * @returns 端口或 null
 */
export function osaServerPort(): number | null {
	return state.child && state.port ? state.port : null;
}

/**
 * 优雅停机（IDE 退出前调用）：先 SIGTERM/kill，3 秒后强杀。
 */
export async function stopOsaServer(): Promise<void> {
	const child = state.child;
	if (!child || state.stopping) {
		return;
	}
	state.stopping = true;
	if (state.restartTimer) {
		clearTimeout(state.restartTimer);
		state.restartTimer = null;
	}
	await new Promise<void>((resolve) => {
		const killTimer = setTimeout(() => {
			try {
				child.kill('SIGKILL');
			} catch {
				// info 已退出时忽略
			}
		}, 3_000);
		child.once('exit', () => {
			clearTimeout(killTimer);
			resolve();
		});
		try {
			child.kill();
		} catch {
			clearTimeout(killTimer);
			resolve();
		}
	});
	state.stopping = false;
	state.child = null;
	state.port = null;
}
