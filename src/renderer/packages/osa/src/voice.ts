import { t } from './i18n'
import { postIde } from './ideRpc'

// info Super Agent 的语音能力复用宿主 IDE 的「外部调用」语音服务（同一 nodeServer）：
// info 语音识别走 /api/ai/audio/stt（本地 whisper 优先、云端兜底，引擎与密钥继承 IDE 设置），
// info 语音合成走 /api/ide/voice/speak（system/edge/local 引擎、避让、缓存都由 IDE 侧处理）。
// info IDE 不在时（独立运行 Super Agent 网页）这些接口不可达，前端按能力降级：识别回浏览器听写，朗读按钮隐藏。

/** nodeServer 的 HTTP RPC：路径沿用原 /api 前缀，统一走 ideRpc 的信封解包与错误处理 */
async function idePost<T>(path: string, body: Record<string, unknown>): Promise<T> {
  return postIde<T>('/api' + path, body)
}

export type SttResult = { text: string; engine?: string }

/**
 * 录音转文字：接 IDE 的语音识别（本地 whisper / 云端，由 IDE 设置决定）。
 * @param blob MediaRecorder 录出的音频（webm/ogg 容器）
 */
export async function transcribeAudio(blob: Blob): Promise<SttResult> {
  const b64 = await new Promise<string>((resolve, reject) => {
    const fr = new FileReader()
    fr.onload = () => resolve(String(fr.result).split(',')[1] ?? '')
    fr.onerror = () => reject(new Error(t('读不出录音内容')))
    fr.readAsDataURL(blob)
  })
  const ext = blob.type.includes('ogg') ? 'ogg' : blob.type.includes('mp4') ? 'm4a' : 'webm'
  return idePost<SttResult>('/ai/audio/stt', { audioBase64: b64, audioFileName: `voice.${ext}` })
}

/** 朗读一段文本（走 IDE 的 TTS 引擎；返回是否受理成功） */
export async function speakText(text: string): Promise<boolean> {
  await idePost('/ide/voice/speak', { text })
  return true
}

/** 停止朗读 */
export function stopSpeaking(): void {
  void idePost('/ide/voice/stop', {}).catch(() => {})
}
