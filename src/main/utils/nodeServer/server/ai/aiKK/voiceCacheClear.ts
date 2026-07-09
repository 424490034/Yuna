import { LogicFuncProps } from '../../../router';
import VoiceCacheService from './services/voiceCacheService';
import type { VoiceCacheClearResponse } from '../../../types/ai/aikkVoiceTypes';

/** 语音缓存清理请求类型 */
type VoiceCacheClearProps = LogicFuncProps<VoiceCacheClearResponse, void>;

/** 清理所有语音缓存文件和索引 */
export default async function (
  _requestData: VoiceCacheClearProps
): Promise<VoiceCacheClearResponse> {
  /** 获取 VoiceCacheService 单例并清理缓存 */
  const service = VoiceCacheService.getInstance();
  return service.clearCache();
}
