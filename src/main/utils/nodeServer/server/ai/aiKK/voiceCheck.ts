import { LogicFuncProps } from '../../../router';
import type { TTSCheckResult, TTSEngineType } from '../../../types/ai/aikkVoiceTypes';
import { VoiceConfigStore } from './services/voiceConfigStore';
import MiniMaxTTS from './services/minimaxTts';
import EdgeTTS from './services/edgeTts';

/** TTS 依赖检查请求类型 */
type VoiceCheckProps = LogicFuncProps<TTSCheckResult, void>;

/** 检查 TTS 依赖环境，检测 Python、Edge TTS 和 MiniMax API 可用性 */
export default async function (
  _requestData: VoiceCheckProps
): Promise<TTSCheckResult> {
  /** 获取语音配置 */
  const store = VoiceConfigStore.getInstance();
  const config = store.getConfig();

  /** 并行检测 Python 环境和 Edge TTS 可用性 */
  const [pythonResult, edgeResult] = await Promise.all([
    EdgeTTS.checkPython(),
    EdgeTTS.checkAvailable(),
  ]);

  /** 检测 MiniMax API 连通性 */
  const minimaxTts = new MiniMaxTTS(config.minimax);
  const minimaxResult = await minimaxTts.checkConnection();

  /** 根据检测结果推荐引擎 */
  const { recommended, recommendedReason } = determineRecommended(
    pythonResult.available,
    edgeResult.available,
    minimaxResult.available
  );

  return {
    python: pythonResult,
    edgeTTS: edgeResult,
    minimax: minimaxResult,
    recommended,
    recommendedReason,
  };
}

/** 根据检测结果推荐 TTS 引擎 */
function determineRecommended(
  pythonAvailable: boolean,
  edgeAvailable: boolean,
  minimaxAvailable: boolean
): { recommended: TTSEngineType | 'none'; recommendedReason: string } {
  /** MiniMax 优先：音质好、无需本地依赖 */
  if (minimaxAvailable) {
    return {
      recommended: 'minimax',
      recommendedReason: 'MiniMax API 可用，推荐使用（音质更好、无需本地依赖）',
    };
  }

  /** Edge TTS 次选：免费、需要 Python 环境 */
  if (pythonAvailable && edgeAvailable) {
    return {
      recommended: 'edge',
      recommendedReason: 'Edge TTS 可用（免费，需 Python + edge-tts 模块）',
    };
  }

  /** 仅有 Python 环境 */
  if (pythonAvailable) {
    return {
      recommended: 'edge',
      recommendedReason: 'Python 环境可用，但 edge-tts 模块未安装，请执行 pip install edge-tts',
    };
  }

  /** 均不可用 */
  return {
    recommended: 'none',
    recommendedReason: '无可用的 TTS 引擎，请安装 Python 环境或配置 MiniMax API Key',
  };
}
