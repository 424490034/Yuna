import { LogicFuncProps } from '../../../router';
import VoiceCacheService from './services/voiceCacheService';
import type { VoiceCacheListResponse } from '../../../types/ai/aikkVoiceTypes';

/** 语音缓存列表请求类型 */
type VoiceCacheListProps = LogicFuncProps<VoiceCacheListResponse, void>;

/** 获取语音缓存列表，包含所有已缓存的短语音条目 */
export default async function (
  _requestData: VoiceCacheListProps
): Promise<VoiceCacheListResponse> {
  /** 获取 VoiceCacheService 单例并返回缓存列表 */
  const service = VoiceCacheService.getInstance();
  return service.getCacheList();
}
