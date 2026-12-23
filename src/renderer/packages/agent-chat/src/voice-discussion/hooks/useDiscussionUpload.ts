/**
 * 语音讨论音频上行 hook：采音段上传（stt）/ 打断能量上行（vad，节流，携带最近转写文本）/ 静音上行（mute）。
 * 分段缓存按 segmentId 保存最近 N 段 wavBase64（FIFO 淘汰），供识别失败重试重传；
 * vad 帧附 lastText/lastTextTs 供主进程 backchannel 让位裁决（M7）。
 */

import { useCallback, useMemo, useRef } from 'react';
import type { MutableRefObject } from 'react';
import { useRequest } from '../../vendor/renderer/packages/ide/src/hooks/useRequest';
import { NodeIPCServerUrl } from '../../vendor/renderer/packages/ide/src/consts/request';
import {
  SEGMENT_CACHE_LIMIT,
  VAD_THROTTLE_MS,
  type DiscussionAudioBody,
} from '../types/discussionClient';

/** 音频上行 API（供采音回调与会话指令复用） */
export interface DiscussionUploadApi {
  /** 上传一段采音（本地递增 segmentId，缓存最近 5 段） */
  uploadSegment: (wavBase64: string) => void;
  /** 识别失败重试（以原 segmentId 重传缓存音频，无缓存返回 false） */
  retrySegment: (segmentId: string) => boolean;
  /** 打断能量上行（≥100ms 节流） */
  sendVad: (rms: number) => void;
  /** 静音上行 */
  sendMute: (muted: boolean) => Promise<void>;
  /** 记录最近一次用户转写（vad 上行附带给主进程让位裁决） */
  setLastText: (text: string) => void;
  /** 重置段序号与缓存（开新会话 / 关闭时调用） */
  resetUpload: () => void;
}

/** hook 入参 */
export interface UseDiscussionUploadParams {
  /** 当前会话 id 镜像（上行读取） */
  sessionIdRef: MutableRefObject<string>;
  /** 错误提示 */
  showError: (message: string) => void;
}

/** 语音讨论音频上行 hook */
export function useDiscussionUpload({ sessionIdRef, showError }: UseDiscussionUploadParams): DiscussionUploadApi {
  /** 音频上行请求（手动触发） */
  const [, runAudio] = useRequest<unknown, DiscussionAudioBody>(
    { url: NodeIPCServerUrl.AiDiscussionAudio, method: 'post' },
    { manual: true },
  );
  /** 最新音频上行函数镜像（回调内读取，避免闭包过期） */
  const runAudioRef = useRef(runAudio);
  runAudioRef.current = runAudio;
  /** 分段音频缓存（segmentId → wavBase64，FIFO 淘汰） */
  const segmentCacheRef = useRef(new Map<string, string>());
  /** 本地段序号（seg-<n> 递增） */
  const segmentSeqRef = useRef(0);
  /** 最近一次 VAD 上行时间戳（节流） */
  const lastVadTsRef = useRef(0);
  /** 最近一次用户转写文本 + 产生时刻（vad 上行附带，backchannel 让位裁决） */
  const lastTextRef = useRef<{ text: string; ts: number } | null>(null);

  /** 上传一段采音（segmentId 本地递增，缓存最近 5 段） */
  const uploadSegment = useCallback(
    (wavBase64: string): void => {
      const sessionId = sessionIdRef.current;
      if (!sessionId || !wavBase64) {
        return;
      }
      segmentSeqRef.current += 1;
      const segmentId = `seg-${segmentSeqRef.current}`;
      const cache = segmentCacheRef.current;
      cache.set(segmentId, wavBase64);
      // info FIFO 淘汰超容量旧段
      while (cache.size > SEGMENT_CACHE_LIMIT) {
        const oldest = cache.keys().next().value;
        if (oldest === undefined) {
          break;
        }
        cache.delete(oldest);
      }
      void runAudioRef.current({ data: { type: 'stt', sessionId, segmentId, audioBase64: wavBase64 } });
    },
    [sessionIdRef],
  );

  /** 识别失败重试（以原 segmentId 重传缓存音频） */
  const retrySegment = useCallback(
    (segmentId: string): boolean => {
      const sessionId = sessionIdRef.current;
      const wavBase64 = segmentCacheRef.current.get(segmentId);
      if (!sessionId || !wavBase64) {
        return false;
      }
      void runAudioRef.current({ data: { type: 'stt', sessionId, segmentId, audioBase64: wavBase64 } });
      return true;
    },
    [sessionIdRef],
  );

  /** 打断能量上行（≥100ms 节流；携带最近转写文本供主进程 backchannel 让位） */
  const sendVad = useCallback(
    (rms: number): void => {
      const sessionId = sessionIdRef.current;
      if (!sessionId) {
        return;
      }
      const now = Date.now();
      if (now - lastVadTsRef.current < VAD_THROTTLE_MS) {
        return;
      }
      lastVadTsRef.current = now;
      const last = lastTextRef.current;
      void runAudioRef.current({
        data: {
          type: 'vad',
          sessionId,
          level: rms,
          ts: now,
          ...(last ? { lastText: last.text, lastTextTs: last.ts } : {}),
        },
      });
    },
    [sessionIdRef],
  );

  /** 记录最近一次用户转写文本（asr-final 到达时调用） */
  const setLastText = useCallback((text: string): void => {
    if (!text) {
      return;
    }
    lastTextRef.current = { text, ts: Date.now() };
  }, []);

  /** 静音上行（失败转错误提示，不回滚本地静音态） */
  const sendMute = useCallback(
    async (muted: boolean): Promise<void> => {
      const sessionId = sessionIdRef.current;
      if (!sessionId) {
        return;
      }
      try {
        await runAudioRef.current({ data: { type: 'mute', sessionId, muted } });
      } catch (err) {
        showError(err instanceof Error ? err.message : String(err));
      }
    },
    [sessionIdRef, showError],
  );

  /** 重置段序号与缓存 */
  const resetUpload = useCallback((): void => {
    segmentSeqRef.current = 0;
    segmentCacheRef.current.clear();
    lastVadTsRef.current = 0;
    lastTextRef.current = null;
  }, []);

  // info 稳定 API 对象：内部回调均为 useCallback 稳定引用，包裹后 upload 身份跨渲染不变，
  // 保证 actionsContext 与会话指令 action 身份稳定
  return useMemo(
    () => ({ uploadSegment, retrySegment, sendVad, sendMute, setLastText, resetUpload }),
    [uploadSegment, retrySegment, sendVad, sendMute, setLastText, resetUpload],
  );
}
