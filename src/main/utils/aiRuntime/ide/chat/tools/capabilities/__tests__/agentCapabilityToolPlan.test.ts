import { resolveAgentCapabilityToolPlan } from '../agentCapabilityToolPlan';
import { collectAgentCapabilityReadiness } from '../agentCapabilityToolReadiness';

describe('resolveAgentCapabilityToolPlan', () => {
  const readiness = { transcribe: true, speak: true, ocr: true, semanticSearch: true };

  it('总开关关闭全部关闭', () => {
    expect(resolveAgentCapabilityToolPlan({ enabled: false, readiness })).toEqual({
      enabled: false,
      transcribe: false,
      speak: false,
      ocr: false,
      semanticSearch: false,
    });
  });

  it('总开关开启按就绪逐项注册', () => {
    expect(
      resolveAgentCapabilityToolPlan({
        enabled: true,
        readiness: { ...readiness, ocr: false },
      }),
    ).toEqual({
      enabled: true,
      transcribe: true,
      speak: true,
      ocr: false,
      semanticSearch: true,
    });
  });
});

describe('collectAgentCapabilityReadiness', () => {
  it('本地 STT 已就绪、TTS 系统、OCR 已下载、Embedding 已就绪', async () => {
    const readiness = await collectAgentCapabilityReadiness({
      readSttSettings: () => ({
        sttEngine: 'local',
        sttLocalModel: 'base',
        sttLanguage: 'auto',
      }),
      isLocalSttAvailable: () => true,
      isCloudSttAvailable: () => false,
      readTtsSettings: () => ({ ttsEngine: 'system', localTtsModel: 'kokoro' }),
      isLocalTtsModelReady: async () => false,
      isOcrModelReady: () => true,
      isEmbeddingModelReady: () => true,
    });
    expect(readiness).toEqual({
      transcribe: true,
      speak: true,
      ocr: true,
      semanticSearch: true,
    });
  });

  it('本地模型未就绪时不注册对应工具', async () => {
    const readiness = await collectAgentCapabilityReadiness({
      readSttSettings: () => ({
        sttEngine: 'local',
        sttLocalModel: 'base',
        sttLanguage: 'auto',
      }),
      isLocalSttAvailable: () => false,
      isCloudSttAvailable: () => false,
      readTtsSettings: () => ({ ttsEngine: 'local', localTtsModel: 'kokoro' }),
      isLocalTtsModelReady: async () => false,
      isOcrModelReady: () => false,
      isEmbeddingModelReady: () => false,
    });
    expect(readiness).toEqual({
      transcribe: false,
      speak: false,
      ocr: false,
      semanticSearch: false,
    });
  });

  it('单项检查异常视为未就绪，不阻断其它项', async () => {
    const readiness = await collectAgentCapabilityReadiness({
      readSttSettings: () => ({
        sttEngine: 'local',
        sttLocalModel: 'base',
        sttLanguage: 'auto',
      }),
      isLocalSttAvailable: () => {
        throw new Error('boom');
      },
      isCloudSttAvailable: () => false,
      readTtsSettings: () => ({ ttsEngine: 'system', localTtsModel: 'kokoro' }),
      isLocalTtsModelReady: async () => true,
      isOcrModelReady: () => true,
      isEmbeddingModelReady: () => true,
    });
    expect(readiness.transcribe).toBe(false);
    expect(readiness.speak).toBe(true);
    expect(readiness.ocr).toBe(true);
    expect(readiness.semanticSearch).toBe(true);
  });
});
