// info 本地模型常量与查询参数构造

import type {
  LocalSttTier,
  LocalTtsModelId,
} from '../../../../../../../../../shared/ide/localVoiceModels';
import type {
  LocalModelKind,
  LocalModelQuery,
  LocalModelStatus,
  LocalModelStatusPayload,
} from './localModels.types';

/** 下载中兜底查询间隔（毫秒）：主进程进度事件到达即时刷新，轮询仅兜底丢事件 */
export const DOWNLOAD_FALLBACK_MS = 30_000;

/** 初始状态集合 */
export const INITIAL_STATUSES: Record<LocalModelKind, LocalModelStatus> = {
  embedding: 'not_downloaded',
  ocr: 'not_downloaded',
  stt: 'not_downloaded',
  tts: 'not_downloaded',
  ffmpeg: 'not_downloaded',
};

/** 初始进度集合 */
export const INITIAL_PROGRESS: Record<LocalModelKind, number> = {
  embedding: 0,
  ocr: 0,
  stt: 0,
  tts: 0,
  ffmpeg: 0,
};

/** 初始进度详情集合 */
export const INITIAL_PROGRESS_INFO: Record<LocalModelKind, LocalModelStatusPayload | null> = {
  embedding: null,
  ocr: null,
  stt: null,
  tts: null,
  ffmpeg: null,
};

/** 构造状态查询参数 */
export function buildQuery(
  kind: LocalModelKind,
  sttTier: LocalSttTier,
  ttsModel: LocalTtsModelId,
): LocalModelQuery {
  if (kind === 'stt') return { kind, tier: sttTier };
  if (kind === 'tts') return { kind, modelId: ttsModel };
  return { kind };
}
