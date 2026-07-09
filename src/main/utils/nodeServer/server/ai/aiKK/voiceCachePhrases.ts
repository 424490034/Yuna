import { LogicFuncProps } from '../../../router';
import type { VoiceCachePhrase } from '../../../types/ai/aikkVoiceTypes';
import { KK_VOICE_PHRASES } from '../../../types/ai/aikkVoiceTypes';

/** 语音缓存短语列表请求类型 */
type VoiceCachePhrasesProps = LogicFuncProps<VoiceCachePhrase[], void>;

/** 获取预设的常用语音短语列表 */
export default async function (
  _requestData: VoiceCachePhrasesProps
): Promise<VoiceCachePhrase[]> {
  /** 直接返回预设短语常量列表 */
  return [...KK_VOICE_PHRASES];
}
