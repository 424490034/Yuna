import type { PetSettings } from '../../../../../../../main/utils/petDesktop/petSettings';
import {
	shouldAnnounce,
	type PetVoiceCue,
	type PlayVoiceCueOptions,
} from './voiceCue';
import {
	beginBubbleVoiceHold,
	endBubbleVoiceHold,
	failBubbleVoiceHold,
} from './bubbleVoiceHold';

/** 语音播报内容分类 */
export type VoiceAnnounceCategory =
	| 'approval'
	| 'workStart'
	| 'workEnd'
	| 'subtask'
	| 'longWork'
	| 'milestone'
	| 'interaction'
	| 'download';

/** 分类到设置字段映射 */
export const VOICE_ANNOUNCE_FIELD: Record<VoiceAnnounceCategory, keyof PetSettings> = {
	approval: 'voiceAnnounceApproval',
	workStart: 'voiceAnnounceWorkStart',
	workEnd: 'voiceAnnounceWorkEnd',
	subtask: 'voiceAnnounceSubtask',
	longWork: 'voiceAnnounceLongWork',
	milestone: 'voiceAnnounceMilestone',
	interaction: 'voiceAnnounceInteraction',
	download: 'downloadNotice',
};

/**
 * 分类播报是否允许（总开关 + 分类开关 + 解析后音量）
 * @param settings 桌宠设置
 * @param category 播报分类
 * @param volume 解析后的 TTS 音量（0-100）
 * @returns 是否允许播报
 */
export const shouldAnnounceCategory = (
	settings: PetSettings | null | undefined,
	category: VoiceAnnounceCategory,
	volume: number,
): boolean =>
	Boolean(
		settings &&
			shouldAnnounce(settings, volume) &&
			settings[VOICE_ANNOUNCE_FIELD[category]] !== false,
	);

/** 桌宠 TTS 调用参数（语音参数由 pet 入口 profile 决定，入口只决定是否使用 TTS） */
export interface PetVoiceSpeakOptions {
	/** 调用入口（固定 pet） */
	entry: 'pet';
	/** 是否等待播放完成并返回失败 */
	awaitCompletion: boolean;
}

/** 桌宠 TTS 调用器（返回是否成功） */
export type PetVoiceSpeak = (
	text: string,
	options: PetVoiceSpeakOptions,
) => Promise<boolean>;

/** 统一播报入参 */
export interface PetVoiceAnnounceInput {
	/** 播报分类 */
	category: VoiceAnnounceCategory;
	/** 预录短句（无则直接走 TTS） */
	cue?: PetVoiceCue;
	/** TTS 兜底文案 */
	fallbackText: string;
}

/** 统一播报依赖（测试可注入） */
export interface PetVoiceAnnounceDeps {
	/** TTS 调用 */
	speak: PetVoiceSpeak;
	/** 预录播放 */
	playCue: (cue: PetVoiceCue, options: PlayVoiceCueOptions) => boolean;
	/** 播报音量（解析后的 TTS 音量，cue 与 TTS 共用） */
	volume: number;
}

/**
 * 统一桌宠播报：按音源优先级选择预录或 TTS，并执行失败回退
 * @param input 播报内容
 * @param settings 桌宠设置
 * @param deps 播报依赖
 */
export const announcePetVoice = (
	input: PetVoiceAnnounceInput,
	settings: PetSettings | null | undefined,
	deps: PetVoiceAnnounceDeps,
): void => {
	const volume = deps.volume;
	if (!settings || !shouldAnnounceCategory(settings, input.category, volume)) {
		return;
	}
	/** 是否优先使用 TTS 音色 */
	const ttsFirst = settings.voiceAnnounceSourcePriority === 'tts';
	/** 调用当前 TTS（引擎回退由主进程统一处理；TTS 优先时等待结果以决定是否回退预录） */
	const speak = (): Promise<boolean> => {
		// info 合成/播放期间挂起气泡（合成中转圈、播完再收、失败留静音角标）
		beginBubbleVoiceHold(input.fallbackText);
		const task = deps.speak(input.fallbackText, {
			entry: 'pet',
			awaitCompletion: ttsFirst,
		});
		// info 挂起收尾走独立分支，不改变返回 Promise 的时序（调用方的 then/catch 逻辑保持原样）
		void task.then(
			(ok) => {
				if (ok) {
					endBubbleVoiceHold(input.fallbackText);
				} else {
					failBubbleVoiceHold(input.fallbackText);
				}
			},
			() => {
				failBubbleVoiceHold(input.fallbackText);
			},
		);
		return task;
	};
	/** 播放预录；预录优先时失败回退 TTS */
	const playCue = (): void => {
		if (!input.cue) {
			return;
		}
		deps.playCue(input.cue, {
			volume,
			onUnavailable: () => {
				if (!ttsFirst) {
					void speak();
				}
			},
		});
	};
	if (ttsFirst) {
		// info TTS 优先：成功则结束；失败有预录则回退预录，无预录静默
		void speak()
			.then((ok) => {
				if (!ok) {
					playCue();
				}
			})
			.catch(() => {
				playCue();
			});
		return;
	}
	if (input.cue) {
		playCue();
		return;
	}
	// info 预录优先但该分类无预录：直接使用 TTS
	void speak();
};

/** 碎碎念播报入参 */
export interface PetWhisperAnnounceInput {
	/** 碎碎念正文（与气泡同口径） */
	text: string;
	/** 是否手动触发（周期自动为 false，不念出） */
	manual: boolean;
}

/**
 * 碎碎念播报：仅手动触发时念出（周期自动静默）。
 *
 * 碎碎念暂未独立设置分类，门禁沿用既有交互播报分类（voiceAnnounceInteraction）
 * 与总开关（enabled / voiceAnnounceEnabled / 解析后音量）；独立分类字段留给设置页任务扩展。
 */
export const announceWhisperVoice = (
	input: PetWhisperAnnounceInput,
	settings: PetSettings | null | undefined,
	deps: PetVoiceAnnounceDeps,
): void => {
	/** 正文（空则不念） */
	const text = input.text.trim();
	if (!input.manual || !text) {
		return;
	}
	announcePetVoice({ category: 'interaction', fallbackText: text }, settings, deps);
};
