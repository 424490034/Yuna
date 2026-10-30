import type { LogicFuncProps } from '../../router';
import { aiLogger } from '../../../logger';
import { systemTtsHost } from '../../../aiRuntime/ide/voice/systemTtsHost';

/** 朗读请求体 */
export interface IdeVoiceSpeakReq {
  /** 待朗读文本 */
  text?: string;
}

/** 朗读接口响应 */
export interface IdeVoiceRpcResp {
  /** 是否受理成功 */
  ok: boolean;
  /** 失败原因 */
  error?: string;
}

type VoiceProps = LogicFuncProps<IdeVoiceSpeakReq, IdeVoiceRpcResp>;

/** 提取可读错误文案 */
function toErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * 朗读指定文本
 *
 * 只负责入队，不等待播放完成，避免长文本把 HTTP 请求挂住；
 * 播放失败由朗读宿主的上报钩子记录。
 */
export default async function ideVoiceSpeak(props: VoiceProps): Promise<IdeVoiceRpcResp> {
  const body = (props?.requestBody?.body ?? {}) as Record<string, unknown>;
  const text = typeof body.text === 'string' ? body.text.trim() : '';
  if (!text) {
    return { ok: false, error: 'empty-text' };
  }
  try {
    void systemTtsHost.speak(text, 0).catch((error: unknown) => {
      aiLogger.warn('[ide-voice] 朗读入队后播放失败:', error);
    });
    return { ok: true };
  } catch (error) {
    return { ok: false, error: toErrorMessage(error) };
  }
}

/** 停止当前朗读并清空队列 */
export async function ideVoiceStop(): Promise<IdeVoiceRpcResp> {
  try {
    systemTtsHost.stop();
    return { ok: true };
  } catch (error) {
    return { ok: false, error: toErrorMessage(error) };
  }
}
