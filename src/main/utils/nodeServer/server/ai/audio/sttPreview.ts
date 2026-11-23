/**
 * STT 预览转写（录音期间的慢预览节流）
 *
 * 口径：
 * - 仅使用本地语音模型做预览，避免预览请求产生云端费用；
 * - 解码耗时达到预览节奏即由节流器累计，连续偏慢后直接返回 throttled；
 * - 预览失败不抛出硬错误，由渲染端静默停用预览，最终转写仍走正式接口。
 */

import fs from 'fs';
import path from 'path';
import { randomUUID } from 'crypto';
import type { LogicFuncProps } from '../../../router';
import { CACHE_PATH } from '../../../../../config/folderAssets';
import { aiLogger } from '../../../../logger';
import {
  resolveVoiceSttLanguageCode,
  resolveVoiceSttSettings,
} from '../../../../aiRuntime/ide/voice/voiceSettingsCore';
import {
  isLocalSttAvailable,
  transcribeWithLocalStt,
} from '../../../../aiRuntime/ide/voice/localSttRuntime';
import {
  createSttPreviewThrottle,
  type SttPreviewThrottle,
} from '../../../../aiRuntime/ide/voice/sttPreviewThrottleCore';
import {
  voiceTranscriptionScheduler,
  VoiceTranscriptionQueueError,
} from '../../../../aiRuntime/ide/voice/voiceTranscriptionScheduler';
import type {
  SttPreviewRequest,
  SttPreviewResponse,
} from '../../../../../../shared/ide/sttPreview';

export type { SttPreviewRequest, SttPreviewResponse };

/** 会话空闲回收时间（毫秒） */
const SESSION_IDLE_TTL_MS = 5 * 60 * 1000;

/** 预览滑窗时长（毫秒）：只解码最近一段，控制单次预览成本 */
const PREVIEW_WINDOW_MS = 8_000;

/** 预览会话状态 */
interface PreviewSession {
  /** 预览节流器 */
  throttle: SttPreviewThrottle;
  /** 最近触达时间 */
  touchedAt: number;
}

/** 预览会话表（按录音会话 id） */
const sessions = new Map<string, PreviewSession>();

/** 回收空闲预览会话 */
function pruneIdleSessions(now: number): void {
  for (const [id, session] of sessions) {
    if (now - session.touchedAt > SESSION_IDLE_TTL_MS) {
      sessions.delete(id);
    }
  }
}

/** 构造失败响应 */
function failed(error: string): SttPreviewResponse {
  return { ok: false, status: 'failed', text: '', error };
}

/** 预览转写处理器 */
export default async function sttPreview(
  requestData: LogicFuncProps<SttPreviewResponse, SttPreviewRequest>,
): Promise<SttPreviewResponse> {
  const body = requestData.requestBody.body;
  const sessionId = typeof body?.sessionId === 'string' ? body.sessionId.trim() : '';
  const audioBase64 = typeof body?.audioBase64 === 'string' ? body.audioBase64 : '';
  if (!sessionId) {
    return failed('invalid-session-id');
  }
  if (!audioBase64) {
    return failed('missing-audio');
  }

  const now = Date.now();
  pruneIdleSessions(now);
  const existing = sessions.get(sessionId);
  const throttle = existing?.throttle ?? createSttPreviewThrottle();
  sessions.set(sessionId, { throttle, touchedAt: now });
  if (!throttle.enabled) {
    return { ok: true, status: 'throttled', text: '' };
  }

  const settings = resolveVoiceSttSettings();
  const tier = settings.sttLocalModel;
  if (!isLocalSttAvailable(tier)) {
    sessions.delete(sessionId);
    return { ok: true, status: 'unavailable', text: '' };
  }

  const ext = body.audioFileName ? path.extname(body.audioFileName) : '';
  const tempPath = path.join(CACHE_PATH, `ai-stt-preview-${randomUUID()}${ext || '.webm'}`);
  const payload = audioBase64.startsWith('data:')
    ? (audioBase64.split(',')[1] ?? '')
    : audioBase64;
  const language = resolveVoiceSttLanguageCode(settings.sttLanguage);
  await fs.promises.writeFile(tempPath, Buffer.from(payload, 'base64'));
  const startedAt = Date.now();
  try {
    // info 预览走低优先级有界队列：最终转写永远先出队，同会话新预览取消旧排队
    const text = await voiceTranscriptionScheduler.run(
      { priority: 'preview', key: `stt-preview:${sessionId}` },
      () =>
        transcribeWithLocalStt(tempPath, {
          tier,
          language,
          windowMs: PREVIEW_WINDOW_MS,
        }),
    );
    throttle.noteDecode(Date.now() - startedAt);
    return {
      ok: true,
      status: throttle.enabled ? 'ok' : 'throttled',
      text,
    };
  } catch (error) {
    // info 队列满/被新预览取消：静默按节流处理，不视为预览故障
    if (error instanceof VoiceTranscriptionQueueError) {
      return { ok: true, status: 'throttled', text: '' };
    }
    throttle.noteDecode(Date.now() - startedAt);
    aiLogger.info('[AIAudioSTTPreview] 预览转写失败，停用当前会话预览', error);
    if (!throttle.enabled) {
      return { ok: true, status: 'throttled', text: '' };
    }
    return failed('preview-failed');
  } finally {
    try {
      await fs.promises.unlink(tempPath);
    } catch {
      // info 临时文件已被清理
    }
  }
}
