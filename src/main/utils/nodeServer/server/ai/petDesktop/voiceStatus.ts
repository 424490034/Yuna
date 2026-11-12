/**
 * petDesktop/voiceStatus — 桌宠语音能力自检
 *
 * 聚合 ide 语音设置（桌宠入口 profile）与本地模型就绪态，供桌宠启动时判断 TTS/STT 是否可用：
 * - TTS：入口解析后的引擎 +（本地引擎时）模型下载快照状态 + 播报音量；
 * - STT：转写设置引擎 +（本地引擎时）模型档位就绪与 transformers 依赖。
 */
import { LogicFuncProps } from '../../../router';
import {
  resolveTtsProfileForEntry,
  resolveVoiceSttSettings,
} from '../../../../aiRuntime/ide/voice/voiceSettingsCore';
import { isLocalSttAvailable } from '../../../../aiRuntime/ide/voice/localSttRuntime';
import { isTransformersResolvable } from '../../../../aiRuntime/ide/voice/localSttContract';
import { queryLocalModelReady } from '../localModel';
import type { PetVoiceStatus } from '../../../../routerWin/kkDesktop/types';

type VoiceStatusProps = LogicFuncProps<PetVoiceStatus, undefined>;

/** /ai/petDesktop/voice-status 入口：桌宠语音能力自检 */
export default async (_requestData: VoiceStatusProps): Promise<PetVoiceStatus> => {
  /** TTS 参数（桌宠入口覆盖 > 全局 TTS 设置） */
  const tts = resolveTtsProfileForEntry('pet');
  /** STT 设置 */
  const stt = resolveVoiceSttSettings();

  /** 本地 TTS 模型就绪（非本地引擎时恒 true） */
  let ttsModelReady = true;
  if (tts.engine === 'local') {
    try {
      ttsModelReady = await queryLocalModelReady({ kind: 'tts', modelId: tts.localTtsModel });
    } catch {
      ttsModelReady = false;
    }
  }

  /** STT 本地模型就绪（非本地引擎时恒 true） */
  let sttLocalReady = true;
  if (stt.sttEngine !== 'cloud') {
    try {
      sttLocalReady =
        isLocalSttAvailable(stt.sttLocalModel) ||
        await queryLocalModelReady({ kind: 'stt', tier: stt.sttLocalModel });
    } catch {
      sttLocalReady = isLocalSttAvailable(stt.sttLocalModel);
    }
  }

  /** transformers 依赖是否存在（本地引擎前置依赖） */
  const transformersOk = isTransformersResolvable();
  /** GPT-SoVITS 走独立 Python 服务，不依赖 transformers */
  const ttsNeedsTransformers = tts.engine === 'local' && tts.localTtsModel !== 'gptsovits';

  return {
    tts: {
      engine: tts.engine,
      ok:
        tts.engine === 'local'
          ? ttsModelReady && (!ttsNeedsTransformers || transformersOk)
          : true,
      modelReady: ttsModelReady,
      ...(tts.engine === 'local' ? { model: tts.localTtsModel } : {}),
      volume: tts.volume,
    },
    stt: {
      engine: stt.sttEngine,
      model: stt.sttLocalModel,
      ok: stt.sttEngine === 'cloud' ? true : sttLocalReady && transformersOk,
      localReady: sttLocalReady,
      transformersOk,
    },
  };
};
