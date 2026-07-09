import { getNative } from '../desktopWindow';

export interface SpeechSupport {
  realtime: boolean;
  file: boolean;
}

type NativeSpeechExports = {
  startRealTimeRecognition?: (cb: (text: string) => void) => boolean;
  stopRealTimeRecognition?: () => boolean;
  recognizeAudioFile?: (
    path: string,
    cb: (err: unknown, text: string) => void,
  ) => void;
  getSpeechSupport?: () => SpeechSupport;
};

/**
 * 获取语音识别支持状态
 * @returns {SpeechSupport} 支持状态对象
 */
export function getSpeechSupport(): SpeechSupport {
  const native = getNative() as NativeSpeechExports;
  if (native?.getSpeechSupport) {
    return native.getSpeechSupport();
  }
  return { realtime: false, file: false };
}

/**
 * 开始实时语音识别
 * @param callback 识别结果回调，参数为识别到的文本
 * @returns {boolean} 是否成功启动
 */
export function startRealTimeRecognition(
  callback: (text: string) => void,
): boolean {
  const native = getNative() as NativeSpeechExports;
  if (native?.startRealTimeRecognition) {
    return native.startRealTimeRecognition(callback);
  }
  return false;
}

/**
 * 停止实时语音识别
 * @returns {boolean} 是否成功停止
 */
export function stopRealTimeRecognition(): boolean {
  const native = getNative() as NativeSpeechExports;
  if (native?.stopRealTimeRecognition) {
    return native.stopRealTimeRecognition();
  }
  return false;
}

/**
 * 识别音频文件
 * @param filePath 音频文件路径 (WAV格式)
 * @returns {Promise<string>} 识别结果文本
 */
export function recognizeAudioFile(filePath: string): Promise<string> {
  const native = getNative() as NativeSpeechExports;
  return new Promise((resolve, reject) => {
    if (native?.recognizeAudioFile) {
      native.recognizeAudioFile(filePath, (err: unknown, text: string) => {
        if (err) {
          reject(new Error(String(err)));
        } else {
          resolve(text);
        }
      });
    } else {
      reject(new Error('Native function recognizeAudioFile not available'));
    }
  });
}
