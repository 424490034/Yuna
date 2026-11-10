import type { PetSettings } from '../../../../../../../main/utils/petDesktop/petSettings';
import { shouldAnnounce } from './voiceCue';

/** 语音播报内容分类 */
export type VoiceAnnounceCategory =
	| 'approval'
	| 'workStart'
	| 'workEnd'
	| 'subtask'
	| 'longWork'
	| 'milestone'
	| 'interaction';

/** 分类到设置字段映射 */
export const VOICE_ANNOUNCE_FIELD: Record<VoiceAnnounceCategory, keyof PetSettings> = {
	approval: 'voiceAnnounceApproval',
	workStart: 'voiceAnnounceWorkStart',
	workEnd: 'voiceAnnounceWorkEnd',
	subtask: 'voiceAnnounceSubtask',
	longWork: 'voiceAnnounceLongWork',
	milestone: 'voiceAnnounceMilestone',
	interaction: 'voiceAnnounceInteraction',
};

/**
 * 分类播报是否允许（总开关 + 分类开关）
 * @param settings 桌宠设置
 * @param category 播报分类
 * @returns 是否允许播报
 */
export const shouldAnnounceCategory = (
	settings: PetSettings | null | undefined,
	category: VoiceAnnounceCategory,
): boolean =>
	Boolean(
		settings &&
			shouldAnnounce(settings) &&
			settings[VOICE_ANNOUNCE_FIELD[category]] !== false,
	);
