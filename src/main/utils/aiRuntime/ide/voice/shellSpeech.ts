/**
 * shell 内建 speech：为嵌入式 shell 的 `say` 提供宿主侧朗读。
 *
 * 口径：
 * - 会话已配置语音（选了远端/本地引擎，或设置了系统音色/语速）时，用同一套引擎链合成并播放，
 *   或为 `say -o` 导出 WAV；未配置时返回 `configured: false`，让 shell 走平台合成器；
 * - `voice` 按当前引擎匹配可用音色，未知音色忽略；`rate` 为每分钟词数，换算成 -10~10 语速；
 * - 任一步失败以 `error` 返回，不抛出，交由 shell 决定回退系统合成器。
 */

import {
	EDGE_TTS_VOICES,
	type TtsVoiceParams,
} from '../../../../../shared/ide/voiceTtsSettings';
import { KOKORO_VOICES } from '../../../../../shared/ide/kokoroVoice';
import { normalizeTtsRate } from '../../../../../shared/ide/ttsSettings';
import {
	createInProcessSpeechTransport,
	type SpeechTransport,
} from './speechRuntime';
import { toErrorMessage } from './ttsEngines/types';

/** shell 请求动作 */
export type ShellSpeechOp = 'speak' | 'voices' | 'cancel';

/** 一次 shell speech 请求 */
export interface ShellSpeechRequest {
	/** 动作 */
	op: ShellSpeechOp;
	/** 播放请求标识，用于取消 */
	id?: number;
	/** 待朗读文本 */
	text?: string;
	/** 音色名（引擎相关） */
	voice?: string;
	/** 语速（每分钟词数） */
	rate?: number;
	/** 是否只导出音频而不播放（say -o） */
	capture?: boolean;
	/** 未配置语音时是否仍要求接管 */
	required?: boolean;
}

/** 可朗读音色 */
export interface ShellSpeechVoice {
	/** 音色标识 */
	name: string;
	/** 语言区域 */
	locale?: string;
	/** 展示名 */
	sample?: string;
}

/** shell speech 响应 */
export interface ShellSpeechResponse {
	/** 会话是否已配置语音 */
	configured: boolean;
	/** 失败原因 */
	error?: string;
	/** 音色列表 */
	voices?: ShellSpeechVoice[];
	/** 导出音频（WAV） */
	audio?: Uint8Array;
	/** 导出音频格式 */
	format?: 'wav';
}

/** 会话事实：解析当前语音参数 */
export interface ShellSpeechSession {
	/** 解析全局 TTS 参数 */
	resolveProfile: () => TtsVoiceParams;
}

/** shell speech 宿主依赖 */
export interface ShellSpeechHostDeps {
	/** 语音传输（缺省进程内引擎） */
	transport?: SpeechTransport;
}

/** `say` 未给 `-r` 时的默认语速（每分钟词数） */
const SAY_DEFAULT_RATE = 175;

/** 从 Edge 音色值提取语言区域（如 `zh-CN`） */
function edgeLocale(value: string): string {
	const parts = value.split('-');
	return parts.length >= 2 ? `${parts[0]}-${parts[1]}` : '';
}

/** 按当前 profile 列出可用音色 */
export function listShellSpeechVoices(profile: TtsVoiceParams): ShellSpeechVoice[] {
	if (profile.engine === 'edge') {
		return EDGE_TTS_VOICES.map((voice) => ({
			name: voice.value,
			locale: edgeLocale(voice.value),
			sample: voice.label,
		}));
	}
	if (profile.engine === 'local') {
		if (profile.localTtsModel !== 'kokoro') return [];
		return KOKORO_VOICES.map((voice) => ({
			name: voice.id,
			locale: voice.id.startsWith('b') ? 'en_GB' : 'en_US',
			sample: voice.label,
		}));
	}
	return profile.systemVoice ? [{ name: profile.systemVoice }] : [];
}

/** 应用请求中的音色与语速覆盖 */
function applyRequest(base: TtsVoiceParams, request: ShellSpeechRequest): TtsVoiceParams {
	const profile: TtsVoiceParams = { ...base };
	const asked = request.voice?.trim();
	if (asked) {
		if (profile.engine === 'edge') {
			const match = EDGE_TTS_VOICES.find(
				(voice) => voice.value.toLowerCase() === asked.toLowerCase(),
			);
			if (match) profile.edgeVoice = match.value;
		} else if (profile.engine === 'local') {
			if (profile.localTtsModel === 'kokoro') {
				const match = KOKORO_VOICES.find(
					(voice) => voice.id.toLowerCase() === asked.toLowerCase(),
				);
				if (match) profile.localTtsVoice = match.id;
			}
		} else {
			profile.systemVoice = asked;
		}
	}
	if (typeof request.rate === 'number' && Number.isFinite(request.rate) && request.rate > 0) {
		profile.rate = normalizeTtsRate((request.rate / SAY_DEFAULT_RATE - 1) * 10);
	}
	return profile;
}

/** 会话是否已配置语音（未配置时让 shell 走平台合成器） */
function isConfigured(profile: TtsVoiceParams): boolean {
	return (
		profile.engine !== 'system' ||
		profile.systemVoice.trim() !== '' ||
		profile.rate !== null
	);
}

/** 从错误提取可读信息 */
function errorMessage(error: unknown): string {
	return toErrorMessage(error);
}

/** 服务一个 shell run 的 `say` 请求 */
export class ShellSpeechHost {
	/** 会话事实 */
	readonly #session: ShellSpeechSession;
	/** 语音传输 */
	readonly #transport: SpeechTransport;

	constructor(session: ShellSpeechSession, deps: ShellSpeechHostDeps = {}) {
		this.#session = session;
		this.#transport = deps.transport ?? createInProcessSpeechTransport();
	}

	/** 处理一次请求；失败以 `error` 数据返回 */
	async handle(request: ShellSpeechRequest): Promise<ShellSpeechResponse> {
		try {
			if (request.op === 'cancel') {
				this.#transport.stop();
				return { configured: true };
			}
			const profile = applyRequest(this.#session.resolveProfile(), request);
			if (request.required !== true && !isConfigured(profile)) {
				return { configured: false };
			}
			if (request.op === 'voices') {
				return { configured: true, voices: listShellSpeechVoices(profile) };
			}
			const text = request.text ?? '';
			if (request.capture === true) {
				const audio = await this.#transport.capture(text, profile);
				return { configured: true, audio, format: 'wav' };
			}
			await this.#transport.speak(text, profile);
			return { configured: true };
		} catch (error) {
			return { configured: true, error: errorMessage(error) };
		}
	}
}

/**
 * 创建 shell speech 宿主
 * @param session 会话事实
 * @param deps 可选依赖
 * @returns shell speech 宿主
 */
export function createShellSpeechHost(
	session: ShellSpeechSession,
	deps: ShellSpeechHostDeps = {},
): ShellSpeechHost {
	return new ShellSpeechHost(session, deps);
}
