/** 消息朗读播放态管理（同一时刻只允许一条消息处于播放态） */

import { useCallback, useEffect, useRef, useState } from 'react';
import { useSpeakVoice, useStopVoice } from '../apis/voice';
import { extractAssistantTextForDisplay } from '../utils/agentStructuredMessage';
import { splitSpeechSegments, toSpeechText } from '../utils/speechText';

/** 单条消息的朗读状态 */
export type SpeechPlaybackState = 'idle' | 'pending' | 'playing';

/** 朗读播放态管理结果 */
export interface SpeechPlaybackController {
  /** 切换指定消息的朗读（播放中再次点击则停止） */
  toggle: (key: string, text: string) => Promise<void>;
  /** 停止当前朗读 */
  stop: () => Promise<void>;
  /** 读取指定消息的朗读状态 */
  stateFor: (key: string) => SpeechPlaybackState;
  /** 最近一次朗读失败的消息 key */
  failedKey: string | null;
}

/**
 * 管理消息朗读播放态
 *
 * @param resetKey 会话切换标识；变化或组件卸载时停止播放，避免串音
 * @returns 播放态控制器
 */
export function useSpeechPlayback(resetKey: string | null): SpeechPlaybackController {
  const [, requestSpeak] = useSpeakVoice();
  const [, requestStop] = useStopVoice();
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [pendingKey, setPendingKey] = useState<string | null>(null);
  const [failedKey, setFailedKey] = useState<string | null>(null);
  // info 是否存在播放（含请求中）；仅在有播放时卸载/切会话才需要发停止请求
  const playingRef = useRef(false);

  /** 停止播放并复位状态 */
  const stop = useCallback(async (): Promise<void> => {
    playingRef.current = false;
    try {
      await requestStop();
    } catch {
      // info 停止失败不阻断状态复位（下一条朗读会重建队列）
    }
    setActiveKey(null);
  }, [requestStop]);

  /** 切换指定消息的朗读 */
  const toggle = useCallback(
    async (key: string, text: string): Promise<void> => {
      if (pendingKey !== null) {
        return;
      }
      if (activeKey === key) {
        await stop();
        return;
      }
      if (activeKey !== null) {
        await stop();
      }
      // info 先还原结构化消息的可读正文，再逐段切分，避免把协议包络读出来
      const readable = extractAssistantTextForDisplay(text);
      const spoken = splitSpeechSegments(toSpeechText(readable)).join('\n');
      if (!spoken) {
        return;
      }
      setFailedKey(null);
      setPendingKey(key);
      playingRef.current = true;
      try {
        const response = await requestSpeak({ data: { text: spoken } });
        if (response.data?.ok) {
          setActiveKey(key);
        } else {
          playingRef.current = false;
          setFailedKey(key);
        }
      } catch {
        playingRef.current = false;
        setFailedKey(key);
      } finally {
        setPendingKey(null);
      }
    },
    [activeKey, pendingKey, requestSpeak, stop]
  );

  /** 读取指定消息的朗读状态 */
  const stateFor = useCallback(
    (key: string): SpeechPlaybackState => {
      if (pendingKey === key) {
        return 'pending';
      }
      return activeKey === key ? 'playing' : 'idle';
    },
    [activeKey, pendingKey]
  );

  // info 停止函数经 ref 镜像，避免依赖变化导致清理副作用频繁触发
  const stopRef = useRef(requestStop);
  stopRef.current = requestStop;
  useEffect(() => {
    return () => {
      if (!playingRef.current) {
        return;
      }
      playingRef.current = false;
      try {
        void stopRef.current().catch(() => {});
      } catch {
        // info 测试替身未初始化请求函数时忽略，避免卸载阶段抛错
      }
    };
  }, [resetKey]);

  return { toggle, stop, stateFor, failedKey };
}
