import { LogicFuncProps } from '../../../router';
import VoiceCacheService from './services/voiceCacheService';
import type { VoiceCacheGenerateRequest, VoiceCacheGenerateResponse } from '../../../types/ai/aikkVoiceTypes';

/** 语音缓存生成请求类型 */
type VoiceCacheGenerateProps = LogicFuncProps<VoiceCacheGenerateResponse, VoiceCacheGenerateRequest>;

/** 预生成常用短语音缓存，已存在的缓存默认跳过 */
export default async function (
  requestData: VoiceCacheGenerateProps
): Promise<VoiceCacheGenerateResponse> {
  const {
    requestBody: { body },
  } = requestData;

  /** 运行时校验 force 参数类型 */
  const force = typeof body?.force === 'boolean' ? body.force : false;

  /** 获取 VoiceCacheService 单例并生成缓存 */
  const service = VoiceCacheService.getInstance();
  return service.generateCache(force);
}
