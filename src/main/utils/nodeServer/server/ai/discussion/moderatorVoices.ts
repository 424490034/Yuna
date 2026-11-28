// info 主持人模式音色映射：固定角色确定性映射 + custom/未知角色按 id+name 哈希轮转候选池
// info 映射缺失/音色不在池内时静默回退 DEFAULT_VOICE_ID（空串），由合成层回退用户默认音色
import type { DiscussionSpeaker } from '../../../../../../shared/ide/discussionSettings';
import type { DiscussionTtsSettings } from '../../../../../../shared/ide/discussionVoiceSettings';

/** 默认音色标识（空串语义：使用用户配置默认音色） */
export const DEFAULT_VOICE_ID = '';

/** 角色音色候选池（OpenAI 兼容标准音色；主持人占用池首） */
export const MODERATOR_VOICE_POOL = ['alloy', 'echo', 'onyx', 'nova', 'shimmer'];

/** 固定角色音色映射（team_lead 归入主持人音色） */
export const MODERATOR_VOICE_MAP: Record<string, string> = {
  moderator: MODERATOR_VOICE_POOL[0] ?? DEFAULT_VOICE_ID,
  team_lead: MODERATOR_VOICE_POOL[0] ?? DEFAULT_VOICE_ID,
  frontend: MODERATOR_VOICE_POOL[1] ?? DEFAULT_VOICE_ID,
  backend: MODERATOR_VOICE_POOL[2] ?? DEFAULT_VOICE_ID,
  qa: MODERATOR_VOICE_POOL[3] ?? DEFAULT_VOICE_ID,
  reviewer: MODERATOR_VOICE_POOL[4] ?? DEFAULT_VOICE_ID,
};

/** 字符串确定性哈希（32 位整数；custom 轮转候选池用） */
function hashString(value: string): number {
  let hash = 0;
  for (let i = 0; i < value.length; i += 1) {
    hash = (hash * 31 + value.charCodeAt(i)) | 0;
  }
  return Math.abs(hash);
}

/**
 * 解析发言人音色：固定角色取映射，custom/未知按 id+name 哈希轮转候选池
 * @param speaker 发言人信息（缺省即单助手路径）
 * @param tts 生效 TTS 配置（预留用户偏好扩展位）
 * @param map 固定映射表（测试注入损坏表用）
 */
export function resolveSpeakerVoice(
  speaker: DiscussionSpeaker | undefined,
  tts: DiscussionTtsSettings,
  map: Record<string, string> = MODERATOR_VOICE_MAP,
): string {
  // info 单助手路径直接回默认音色
  if (!speaker) {
    return DEFAULT_VOICE_ID;
  }
  // info 固定角色命中映射即用；custom/未知走哈希轮转保证同人稳定
  const fixed = map[speaker.roleType];
  const candidate = fixed ?? MODERATOR_VOICE_POOL[hashString(`${speaker.id}:${speaker.name}`) % MODERATOR_VOICE_POOL.length] ?? DEFAULT_VOICE_ID;
  // info 映射值必须命中候选池内非空项，否则静默回默认
  if (candidate && MODERATOR_VOICE_POOL.includes(candidate)) {
    return candidate;
  }
  return DEFAULT_VOICE_ID;
}
