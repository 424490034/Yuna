/** KK 语音录音锁 owner */
export const KK_VOICE_OWNER = 'kk-voice-input';

/** KK 语音录音锁 TTL */
export const KK_RECORDING_TTL_MS = 45_000;

/** KK 语音录音续期间隔 */
export const KK_RECORDING_RENEW_INTERVAL_MS = 30_000;

/** Blob 转 DataURL */
export const blobToDataUrl = (blob: Blob): Promise<string> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = reader.result;
      if (typeof result === 'string') {
        resolve(result);
        return;
      }
      reject(new Error('音频读取失败'));
    };
    reader.onerror = () => reject(reader.error ?? new Error('音频读取失败'));
    reader.readAsDataURL(blob);
  });
};

/** STT 处理参数 */
interface ProcessSTTParams {
  /** 录音片段 */
  chunks: Blob[];
  /** 语音转写 API */
  triggerSTT: (params: { data: { audioBase64: string; audioFileName: string } }) => Promise<
    { data?: { text?: string } }
  >;
}

/** 处理录音片段的语音转文字 */
export const processSpeechToText = async ({
  chunks,
  triggerSTT,
}: ProcessSTTParams): Promise<string | null> => {
  if (!chunks.length) {
    return null;
  }
  const blobType = chunks[0]?.type || 'audio/webm';
  const blob = new Blob(chunks, { type: blobType });
  const audioBase64 = await blobToDataUrl(blob);
  const response = await triggerSTT({
    data: {
      audioBase64,
      audioFileName: `kk-voice-${Date.now()}.webm`,
    },
  });
  return response.data?.text?.trim() || null;
};
