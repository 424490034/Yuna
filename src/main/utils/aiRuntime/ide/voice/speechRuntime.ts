/**
 * 语音运行时：统一「守护进程 speech 传输」与「进程内引擎」两种合成路径。
 *
 * 口径：
 * - 传入守护进程传输工厂时优先使用温 worker；
 * - 工厂缺失、返回空或抛错即回退进程内引擎，保证不可用时仍有可用朗读；
 * - 进程内路径按 profile 选引擎，远端引擎失败回退系统语音，主动中断不回退。
 */

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import type { TtsVoiceParams } from '../../../../../shared/ide/voiceTtsSettings';
import type { RemoteTtsEngineId } from './ttsEngines/engineDispatch';
import { createSystemTtsEngine } from './ttsEngines/systemTtsEngine';
import {
	isTtsAbortError,
	toErrorMessage,
	type TtsEngine,
} from './ttsEngines/types';
import { systemTtsSegmentRunner } from './systemTtsHost';

/** 语音传输契约（播放或导出音频） */
export interface SpeechTransport {
	/** 朗读一段文本，播放完成后 resolve */
	speak(text: string, profile: TtsVoiceParams): Promise<void>;
	/** 合成一段文本并返回 WAV 字节 */
	capture(text: string, profile: TtsVoiceParams): Promise<Uint8Array>;
	/** 中断当前播放 */
	stop(): void;
}

/** 语音运行时：在传输契约之上标注生效路径 */
export interface SpeechRuntime extends SpeechTransport {
	/** 当前生效路径 */
	readonly mode: 'daemon' | 'in-process';
}

/** 进程内语音依赖（测试可替换） */
export interface InProcessSpeechDeps {
	/** 系统语音引擎 */
	system?: TtsEngine;
	/** 按需加载远端引擎 */
	loadEngine?: (engine: RemoteTtsEngineId) => Promise<TtsEngine>;
	/** 合成 WAV 字节 */
	capture?: (text: string, profile: TtsVoiceParams) => Promise<Uint8Array>;
	/** 回退告警 */
	warn?: (message: string, error: unknown) => void;
}

/** 按需加载 Edge / 本地引擎，避免启动即加载重依赖 */
async function loadRemoteEngine(engine: RemoteTtsEngineId): Promise<TtsEngine> {
	if (engine === 'edge') {
		const module = await import('./ttsEngines/edgeTtsEngine');
		return module.edgeTtsEngine;
	}
	const module = await import('./ttsEngines/localTtsEngine');
	return module.localTtsEngine;
}

/** 合成 WAV 文件并读回字节，临时目录用完即删 */
async function captureToWav(text: string, profile: TtsVoiceParams): Promise<Uint8Array> {
	const outDir = await fs.mkdtemp(path.join(os.tmpdir(), 'shell-speech-'));
	try {
		const { synthesizeTtsFile } = await import('./ttsFileSynthesis');
		// 传入固定 profile，保证 shell 请求的音色/语速/音量优先生效
		const result = await synthesizeTtsFile({ text, outDir }, { resolveProfile: () => profile });
		if (!result.ok) throw new Error(result.reason);
		return await fs.readFile(result.filePath);
	} finally {
		await fs.rm(outDir, { recursive: true, force: true });
	}
}

/**
 * 创建进程内语音传输
 * @param deps 可注入依赖
 * @returns 语音传输
 */
export function createInProcessSpeechTransport(deps: InProcessSpeechDeps = {}): SpeechTransport {
	const system = deps.system ?? createSystemTtsEngine(systemTtsSegmentRunner);
	const loadEngine = deps.loadEngine ?? loadRemoteEngine;
	const capture = deps.capture ?? captureToWav;
	const warn = deps.warn ?? ((message: string, error: unknown) => console.warn(message, error));
	/** 已加载的远端引擎 */
	const loaded = new Map<RemoteTtsEngineId, TtsEngine>();
	/** 当前活动的引擎 */
	let active: TtsEngine | null = null;

	/** 获取或加载远端引擎 */
	const getEngine = async (engine: RemoteTtsEngineId): Promise<TtsEngine> => {
		const cached = loaded.get(engine);
		if (cached) return cached;
		const next = await loadEngine(engine);
		loaded.set(engine, next);
		return next;
	};

	return {
		/** 按 profile 朗读，远端失败回退系统语音 */
		async speak(text: string, profile: TtsVoiceParams): Promise<void> {
			const trimmed = text.trim();
			if (!trimmed) return;
			const context = { text: trimmed, profile };
			if (profile.engine === 'system') {
				active = system;
				await system.speak(context);
				return;
			}
			try {
				const engine = await getEngine(profile.engine);
				active = engine;
				await engine.speak(context);
			} catch (error) {
				if (isTtsAbortError(error)) return;
				warn(`[speech] ${profile.engine} 引擎失败，回退系统语音：${toErrorMessage(error)}`, error);
				active = system;
				await system.speak(context);
			}
		},
		/** 合成 WAV 字节；空文本返回空字节 */
		async capture(text: string, profile: TtsVoiceParams): Promise<Uint8Array> {
			const trimmed = text.trim();
			if (!trimmed) return new Uint8Array(0);
			return capture(trimmed, profile);
		},
		/** 中断当前引擎 */
		stop(): void {
			active?.stop();
			active = null;
			system.stop();
			for (const engine of loaded.values()) {
				if (engine !== system) engine.stop();
			}
		},
	};
}

/** 语音运行时构造参数 */
export interface SpeechRuntimeOptions {
	/** 守护进程传输工厂；返回空表示守护进程不可用 */
	daemon?: () => Promise<SpeechTransport | null>;
	/** 进程内传输工厂 */
	inProcess?: () => SpeechTransport;
	/** 守护进程不可用时的上报 */
	onDaemonUnavailable?: (error: unknown) => void;
}

/**
 * 创建语音运行时：优先守护进程，不可用回退进程内
 * @param options 运行时选项
 * @returns 语音运行时
 */
export async function createSpeechRuntime(options: SpeechRuntimeOptions = {}): Promise<SpeechRuntime> {
	/** 已建立的守护进程传输 */
	let daemonTransport: SpeechTransport | null = null;
	if (options.daemon) {
		try {
			daemonTransport = await options.daemon();
		} catch (error) {
			options.onDaemonUnavailable?.(error);
		}
	}
	const transport =
		daemonTransport ?? (options.inProcess ?? (() => createInProcessSpeechTransport()))();
	return {
		mode: daemonTransport ? 'daemon' : 'in-process',
		/** 朗读一段文本 */
		speak: (text: string, profile: TtsVoiceParams) => transport.speak(text, profile),
		/** 合成 WAV 字节 */
		capture: (text: string, profile: TtsVoiceParams) => transport.capture(text, profile),
		/** 中断当前播放 */
		stop: () => transport.stop(),
	};
}
