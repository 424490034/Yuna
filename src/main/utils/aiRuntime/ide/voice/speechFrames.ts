/**
 * 语音（STT/TTS）单元的二进制帧协议。
 *
 * 帧结构为 `u32le 长度 | u8 类型 | 帧体`，长度统计类型字节与帧体：
 * - 类型 0：帧体为一段 UTF-8 JSON 头；
 * - 类型 1：帧体为 `u32le 头长 | JSON 头 | f32le 采样`，头中 `$pcm` 指明采样字段。
 *
 * 协议同时用于「客户端隧道 ↔ 守护进程 speech 模块 ↔ 语音 worker 子进程」两跳，
 * 采样统一按小端传输，保证跨平台音频不被字节序破坏。
 */

import type { UnitPolicy } from '../services/daemon/unified/protocol';

/** JSON 帧类型 */
export const FRAME_JSON = 0;

/** PCM 帧类型 */
export const FRAME_PCM = 1;

/** 守护进程 speech 模块的单位类型 */
export const SPEECH_MODULE_KIND = 'speech';

/** 头中承载采样数据的字段名 */
const PCM_FIELD = '$pcm';

/** 帧前缀字节数（4 字节长度 + 1 字节类型） */
const FRAME_PREFIX_BYTES = 5;

/** 单帧上限：超过即视为流错位或损坏 */
const MAX_FRAME_BYTES = 512 * 1024 * 1024;

/** 当前主机是否为小端序 */
const HOST_LITTLE_ENDIAN = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1;

/** 文本编码器 */
const textEncoder = new TextEncoder();

/** 文本解码器 */
const textDecoder = new TextDecoder();

/** speech 单元启动参数 */
export interface SpeechUnitParams {
	/** worker 启动命令（可执行程序 + 参数） */
	command: string[];
	/** 工作目录 */
	cwd: string;
	/** 完整 worker 环境变量 */
	env: Record<string, string>;
}

/** 解码后的一帧：JSON 头与可选的 PCM 采样字节 */
export interface SpeechFrame {
	header: Record<string, unknown>;
	payload?: Uint8Array;
}

/** 编码一帧；传入 payload 表示 PCM 帧 */
export function encodeFrame(header: object, payload?: Uint8Array): Uint8Array {
	const json = textEncoder.encode(JSON.stringify(header));
	if (!payload) {
		const frame = new Uint8Array(FRAME_PREFIX_BYTES + json.length);
		const view = new DataView(frame.buffer);
		view.setUint32(0, 1 + json.length, true);
		frame[4] = FRAME_JSON;
		frame.set(json, FRAME_PREFIX_BYTES);
		return frame;
	}
	const frame = new Uint8Array(FRAME_PREFIX_BYTES + 4 + json.length + payload.length);
	const view = new DataView(frame.buffer);
	view.setUint32(0, 1 + 4 + json.length + payload.length, true);
	frame[4] = FRAME_PCM;
	view.setUint32(FRAME_PREFIX_BYTES, json.length, true);
	frame.set(json, FRAME_PREFIX_BYTES + 4);
	frame.set(payload, FRAME_PREFIX_BYTES + 4 + json.length);
	return frame;
}

/** 编码一条协议消息；其中唯一的 Float32Array 字段作为 PCM 负载传输 */
export function encodeMessage(message: object): Uint8Array {
	const fields = message as Record<string, unknown>;
	for (const field in fields) {
		const value = fields[field];
		if (!(value instanceof Float32Array)) continue;
		const header: Record<string, unknown> = { ...fields, [PCM_FIELD]: field };
		delete header[field];
		return encodeFrame(header, samplesToLittleEndian(value));
	}
	return encodeFrame(message);
}

/** 还原一帧中的协议消息，并把 PCM 负载放回原字段 */
export function decodeMessage<T>(frame: SpeechFrame): T {
	const message: Record<string, unknown> = { ...frame.header };
	const field = message[PCM_FIELD];
	delete message[PCM_FIELD];
	if (frame.payload && typeof field === 'string') {
		message[field] = samplesFromLittleEndian(frame.payload);
	}
	return message as T;
}

/** 把采样编码为 f32le 字节（小端主机上零拷贝） */
function samplesToLittleEndian(samples: Float32Array): Uint8Array {
	if (HOST_LITTLE_ENDIAN) {
		return new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength);
	}
	const bytes = new Uint8Array(samples.byteLength);
	const view = new DataView(bytes.buffer);
	for (let index = 0; index < samples.length; index += 1) {
		view.setFloat32(index * 4, samples[index]!, true);
	}
	return bytes;
}

/** 解析 f32le 字节为采样（尾部不足一个样本时丢弃） */
function samplesFromLittleEndian(bytes: Uint8Array): Float32Array {
	const count = Math.floor(bytes.byteLength / 4);
	if (HOST_LITTLE_ENDIAN) {
		const aligned = bytes.byteOffset % 4 === 0 ? bytes : bytes.slice();
		return new Float32Array(aligned.buffer, aligned.byteOffset, count);
	}
	const samples = new Float32Array(count);
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	for (let index = 0; index < count; index += 1) {
		samples[index] = view.getFloat32(index * 4, true);
	}
	return samples;
}

/** 增量帧解析器：可处理任意分块到达的字节流 */
export class FrameDecoder {
	/** 累积缓冲 */
	#buffer = new Uint8Array(64 * 1024);
	/** 缓冲中有效字节数 */
	#length = 0;

	/** 追加一块数据并派发所有完整帧；帧损坏时抛出 */
	push(chunk: Uint8Array, onFrame: (frame: SpeechFrame) => void): void {
		this.#append(chunk);
		let offset = 0;
		const view = new DataView(this.#buffer.buffer, this.#buffer.byteOffset, this.#length);
		while (this.#length - offset >= 4) {
			const size = view.getUint32(offset, true);
			if (size < 1) throw new Error('speech frame: 空帧');
			if (size > MAX_FRAME_BYTES) throw new Error(`speech frame: ${size} 字节超过上限`);
			if (this.#length - offset - 4 < size) break;
			const type = this.#buffer[offset + 4];
			const body = this.#buffer.subarray(offset + FRAME_PREFIX_BYTES, offset + 4 + size);
			offset += 4 + size;
			onFrame(parseBody(type, body));
		}
		if (offset > 0) {
			this.#buffer.copyWithin(0, offset, this.#length);
			this.#length -= offset;
		}
	}

	/** 扩容并写入新数据 */
	#append(chunk: Uint8Array): void {
		const needed = this.#length + chunk.length;
		if (needed > this.#buffer.length) {
			const grown = new Uint8Array(Math.max(needed, this.#buffer.length * 2));
			grown.set(this.#buffer.subarray(0, this.#length));
			this.#buffer = grown;
		}
		this.#buffer.set(chunk, this.#length);
		this.#length = needed;
	}
}

/** 解析帧体为 JSON 头或 PCM 头+采样 */
function parseBody(type: number | undefined, body: Uint8Array): SpeechFrame {
	if (type === FRAME_JSON) return { header: parseHeader(body) };
	if (type !== FRAME_PCM) throw new Error(`speech frame: 未知类型 ${type}`);
	if (body.length < 4) throw new Error('speech frame: PCM 头被截断');
	const headerLength = new DataView(body.buffer, body.byteOffset, 4).getUint32(0, true);
	if (4 + headerLength > body.length) throw new Error('speech frame: PCM 头越界');
	// 采样需拷贝，避免解码器缓冲被后续帧覆盖
	return {
		header: parseHeader(body.subarray(4, 4 + headerLength)),
		payload: body.slice(4 + headerLength),
	};
}

/** 解析 JSON 头并断言为对象 */
function parseHeader(bytes: Uint8Array): Record<string, unknown> {
	const value: unknown = JSON.parse(textDecoder.decode(bytes));
	if (typeof value !== 'object' || value === null || Array.isArray(value)) {
		throw new Error('speech frame: 头不是对象');
	}
	return value as Record<string, unknown>;
}

/** 带背压的字节接收端（隧道或子进程标准流） */
export interface FrameSink {
	/** 返回 false 表示缓冲已满，但数据仍被接收 */
	send(data: Uint8Array): boolean;
	/** 缓冲排空后 resolve */
	drained(): Promise<void>;
}

/** 创建可手动 resolve 的 Promise */
function deferred(): { promise: Promise<void>; resolve: () => void } {
	let resolve = (): void => undefined;
	const promise = new Promise<void>((done) => {
		resolve = done;
	});
	return { promise, resolve };
}

/** 顺序写帧器：`send` 返回 false 后排队，待 `drained` 再继续 */
export class FrameWriter {
	/** 字节接收端 */
	#sink: FrameSink;
	/** 背压期间待写队列 */
	#queue: Uint8Array[] = [];
	/** 是否处于背压 */
	#blocked = false;
	/** 是否已关闭 */
	#closed = false;
	/** 解除背压的等待器 */
	#unblocked: { promise: Promise<void>; resolve: () => void } | undefined;

	constructor(sink: FrameSink) {
		this.#sink = sink;
	}

	/** 写入一帧 */
	write(frame: Uint8Array): void {
		if (this.#closed) return;
		if (this.#blocked) {
			this.#queue.push(frame);
			return;
		}
		if (!this.#sink.send(frame)) this.#block();
	}

	/** 队列清空且无背压时 resolve */
	flushed(): Promise<void> {
		if (!this.#blocked || this.#closed) return Promise.resolve();
		this.#unblocked ??= deferred();
		return this.#unblocked.promise;
	}

	/** 关闭并丢弃队列 */
	close(): void {
		this.#closed = true;
		this.#queue.length = 0;
		this.#release();
	}

	/** 进入背压并启动排空 */
	#block(): void {
		this.#blocked = true;
		void this.#pump();
	}

	/** 等待排空后继续发送排队帧 */
	async #pump(): Promise<void> {
		while (this.#blocked && !this.#closed) {
			try {
				await this.#sink.drained();
			} catch {
				this.close();
				return;
			}
			if (this.#closed) return;
			this.#blocked = false;
			while (this.#queue.length > 0) {
				const frame = this.#queue.shift()!;
				if (!this.#sink.send(frame)) {
					this.#blocked = true;
					break;
				}
			}
		}
		this.#release();
	}

	/** 唤醒解除背压等待器 */
	#release(): void {
		const unblocked = this.#unblocked;
		this.#unblocked = undefined;
		unblocked?.resolve();
	}
}

/** speech 单元的存活策略：按租约共享温进程，空闲 15 分钟停止 */
export const SPEECH_UNIT_POLICY: UnitPolicy = {
	hold: 'leases',
	idleMs: 15 * 60_000,
	onIdle: 'stop',
	restart: 'no',
	survive: 'none',
};

/** 判断是否为字符串字典 */
function isStringRecord(value: unknown): value is Record<string, string> {
	if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
	const record = value as Record<string, unknown>;
	for (const key in record) {
		if (typeof record[key] !== 'string') return false;
	}
	return true;
}

/** 校验并解析 speech 单元启动参数；非法时抛出 */
export function parseSpeechUnitParams(value: unknown): SpeechUnitParams {
	const params = value as Partial<SpeechUnitParams> | undefined;
	const valid =
		params !== undefined &&
		Array.isArray(params.command) &&
		params.command.length > 0 &&
		params.command.every((part) => typeof part === 'string') &&
		typeof params.cwd === 'string' &&
		isStringRecord(params.env);
	if (!valid) {
		throw new Error('speech: open 需要 { command, cwd, env } 参数');
	}
	return params as SpeechUnitParams;
}
