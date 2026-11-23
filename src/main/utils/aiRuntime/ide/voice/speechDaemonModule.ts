/**
 * 守护进程 speech 模块：为每个 `tts:<device>:<dtype>`（或 stt）键拉起一个温 worker 子进程，
 * 供所有会话共享。
 *
 * worker 在 stdin/stdout 上使用 {@link ./speechFrames} 的帧协议；本模块按隧道给请求与流
 * 标识加命名空间，把回复和音频路由回原隧道，并在隧道关闭时取消其流。当前实现依赖调用方
 * 提供可执行的 worker 命令，命令不可用时不会伪造成功，交由上层回退进程内合成。
 */

import { spawn, type ChildProcess } from 'node:child_process';
import type { Writable } from 'node:stream';

import type { DaemonModule, ModuleTunnel, ModuleUnit } from '../services/daemon/unified/module';
import type { ModuleLogger } from '../services/daemon/unified/moduleLogCore';
import {
	encodeFrame,
	FrameDecoder,
	FrameWriter,
	parseSpeechUnitParams,
	SPEECH_MODULE_KIND,
	SPEECH_UNIT_POLICY,
	type SpeechFrame,
	type SpeechUnitParams,
} from './speechFrames';

/** 发起关联请求的客户端消息类型 */
const REQUEST_TYPES: Record<string, true> = {
	ping: true,
	transcribe: true,
	download: true,
	synthesize: true,
};

/** 开启流式会话的客户端消息类型 */
const STREAM_START_TYPES: Record<string, true> = {
	stream_start: true,
	'stream-start': true,
};

/** 关闭流式会话的客户端消息类型 */
const STREAM_CANCEL_TYPES: Record<string, true> = {
	stream_cancel: true,
	'stream-cancel': true,
};

/** worker 侧结束请求或会话的消息类型 */
const TERMINAL_TYPES: Record<string, true> = {
	transcription: true,
	downloaded: true,
	error: true,
	pong: true,
	stream_done: true,
	audio: true,
	'stream-done': true,
};

/** 单条隧道的运行时状态 */
interface TunnelState {
	/** 隧道序号，用于命名空间化 worker 侧标识 */
	seq: number;
	/** 客户端隧道 */
	tunnel: ModuleTunnel;
	/** 回写隧道的帧写入器 */
	writer: FrameWriter;
	/** 本隧道在 worker 侧打开的请求/会话标识 */
	ids: Set<string>;
}

/** worker 侧标识到隧道的路由 */
interface Route {
	tunnel: TunnelState;
	clientId: string;
	stream: boolean;
}

/** speech 模块单位：一个温 worker 子进程 */
class SpeechDaemonUnit implements ModuleUnit {
	readonly label: string;
	readonly ready: Promise<void>;
	readonly exited: Promise<{ exitCode?: number; reason?: string }>;
	/** worker 子进程 */
	#child: ChildProcess;
	/** 单位键（如 `tts:auto:auto`） */
	#key: string;
	/** 写向 worker 的帧写入器 */
	#childWriter: FrameWriter;
	/** 关闭流时应发送的取消消息类型 */
	#cancelType: string;
	/** worker 侧标识到隧道的路由表 */
	#routes = new Map<string, Route>();
	/** 已连接的隧道集合 */
	#tunnels = new Set<TunnelState>();
	/** 隧道自增序号 */
	#nextTunnel = 0;
	/** 主动停止原因 */
	#stopReason: string | undefined;
	/** worker 是否已退出 */
	#gone = false;
	/** 退出是否已结算 */
	#settled = false;
	/** 统一日志写入器 */
	#log: ModuleLogger | undefined;

	constructor(child: ChildProcess, key: string) {
		this.#child = child;
		this.#key = key;
		this.label = `speech ${key}`;
		this.#cancelType = key.startsWith('tts:') ? 'stream-cancel' : 'stream_cancel';
		this.#childWriter = new FrameWriter({
			send: (data) => child.stdin?.write(data) ?? false,
			drained: () => drainOf(child.stdin),
		});
		// worker 协议走 stdout，stderr 只做排空避免管道阻塞
		const decoder = new FrameDecoder();
		child.stdout?.on('data', (chunk: Uint8Array) => {
			try {
				decoder.push(chunk, (frame) => this.#fromWorker(frame));
			} catch {
				void this.stop('worker 输出帧损坏');
			}
		});
		// stderr 只做排空，避免管道写满阻塞 worker
		child.stderr?.on('data', () => undefined);
		this.ready = new Promise<void>((resolve, reject) => {
			child.once('spawn', () => resolve());
			child.once('error', (error) => reject(error));
		});
		this.exited = new Promise((resolve) => {
			child.once('close', (code, signal) => {
				this.#settle(resolve, {
					exitCode: code ?? undefined,
					reason:
						this.#stopReason ??
						(signal ? `worker 被信号 ${signal} 终止` : `worker 退出 ${code ?? 'unknown'}`),
				});
			});
			child.once('error', (error) => {
				this.#settle(resolve, { reason: error.message });
			});
		});
	}

	/** 绑定统一日志 */
	bindLogger(logger: ModuleLogger): void {
		this.#log = logger;
	}

	/** 返回 worker 进程 id */
	pids(): number[] {
		const pid = this.#child.pid;
		return typeof pid === 'number' && pid > 0 ? [pid] : [];
	}

	/** 是否有在途请求或流 */
	busy(): boolean {
		return this.#routes.size > 0;
	}

	/** 连接一条客户端隧道 */
	attach(tunnel: ModuleTunnel): void {
		if (this.#gone) {
			tunnel.close();
			return;
		}
		const state: TunnelState = {
			seq: ++this.#nextTunnel,
			tunnel,
			writer: new FrameWriter({ send: (data) => tunnel.send(data), drained: () => tunnel.drained() }),
			ids: new Set(),
		};
		this.#tunnels.add(state);
		const decoder = new FrameDecoder();
		tunnel.start(
			(chunk) => {
				try {
					decoder.push(chunk, (frame) => this.#fromClient(state, frame));
				} catch {
					tunnel.close();
				}
			},
			() => this.#tunnelClosed(state),
		);
	}

	/** 停止 worker */
	async stop(reason: string): Promise<void> {
		this.#stopReason ??= reason;
		try {
			this.#child.kill('SIGKILL');
		} catch {
			// 进程已退出：无需再投递
		}
		await this.exited;
	}

	/** 结算退出：关闭写入器、路由并关闭所有隧道（作为失败信号） */
	#settle(
		resolve: (exit: { exitCode?: number; reason?: string }) => void,
		exit: { exitCode?: number; reason?: string },
	): void {
		if (this.#settled) return;
		this.#settled = true;
		this.#gone = true;
		this.#log?.info(`worker exited: ${exit.reason ?? exit.exitCode ?? 'unknown'}`);
		this.#childWriter.close();
		this.#routes.clear();
		for (const state of this.#tunnels) state.tunnel.close();
		this.#tunnels.clear();
		resolve(exit);
	}

	/** 客户端帧：命名空间化后转发给 worker */
	#fromClient(state: TunnelState, frame: SpeechFrame): void {
		const { type, id } = frame.header;
		if (typeof type !== 'string' || typeof id !== 'string' || this.#gone) return;
		const workerId = `${state.seq}:${id}`;
		if (STREAM_CANCEL_TYPES[type] === true) {
			if (!this.#dropRoute(workerId)) return;
		} else if (REQUEST_TYPES[type] === true || STREAM_START_TYPES[type] === true) {
			this.#routes.set(workerId, {
				tunnel: state,
				clientId: id,
				stream: STREAM_START_TYPES[type] === true,
			});
			state.ids.add(workerId);
		} else if (!this.#routes.has(workerId)) {
			// 会话已结束后的音频/推送/停止消息直接丢弃
			return;
		}
		this.#childWriter.write(encodeFrame({ ...frame.header, id: workerId }, frame.payload));
	}

	/** worker 帧：按路由还原原标识并回写隧道 */
	#fromWorker(frame: SpeechFrame): void {
		const { type, id } = frame.header;
		if (typeof id !== 'string') return;
		const route = this.#routes.get(id);
		if (!route) return;
		if (typeof type === 'string' && TERMINAL_TYPES[type] === true) this.#dropRoute(id);
		route.tunnel.writer.write(encodeFrame({ ...frame.header, id: route.clientId }, frame.payload));
	}

	/** 删除路由 */
	#dropRoute(workerId: string): boolean {
		const route = this.#routes.get(workerId);
		if (!route) return false;
		this.#routes.delete(workerId);
		route.tunnel.ids.delete(workerId);
		return true;
	}

	/** 隧道关闭：取消其流并遗忘其请求 */
	#tunnelClosed(state: TunnelState): void {
		this.#tunnels.delete(state);
		state.writer.close();
		for (const workerId of state.ids) {
			const route = this.#routes.get(workerId);
			if (!route) continue;
			this.#routes.delete(workerId);
			if (route.stream && !this.#gone) {
				this.#childWriter.write(encodeFrame({ type: this.#cancelType, id: workerId }));
			}
		}
		state.ids.clear();
	}

}

/** 构造子进程标准输入 drain 等待器 */
function drainOf(stream: Writable | null | undefined): Promise<void> {
	if (!stream) return Promise.resolve();
	return new Promise<void>((resolve) => {
		stream.once('drain', () => resolve());
	});
}

/** 拉起 warm speech worker 的守护进程模块 */
export const speechDaemonModule: DaemonModule = {
	kind: SPEECH_MODULE_KIND,
	version: 1,
	policy: () => ({ ...SPEECH_UNIT_POLICY }),
	open(context, request) {
		const params: SpeechUnitParams = parseSpeechUnitParams(request.params);
		const [application, ...args] = params.command;
		if (!application) throw new Error('speech: command 为空');
		const child = spawn(application, args, {
			cwd: params.cwd,
			env: params.env,
			stdio: ['pipe', 'pipe', 'pipe'],
			windowsHide: true,
		});
		context.log?.info(`worker spawned: ${request.key}`);
		return new SpeechDaemonUnit(child, request.key);
	},
};
