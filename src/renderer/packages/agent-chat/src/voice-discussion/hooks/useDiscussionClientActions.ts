/**
 * 语音讨论会话指令 hook：start / resume / end / close / depth / setMuted / confirmPending / 最小化还原 / 附件上行。
 * 统一走 session 端点 POST，响应快照经 ctx.applySnapshot 全量落状态；错误统一转提示回调。
 */

import { useCallback, useRef } from 'react';
import type { MutableRefObject } from 'react';
import type { DiscussionDepth, DiscussionSnapshot, PendingFrameChange } from '../../vendor/shared/ide/discussionSettings';
import { useRequest } from '../../vendor/renderer/packages/ide/src/hooks/useRequest';
import { NodeIPCServerUrl } from '../../vendor/renderer/packages/ide/src/consts/request';
import type { DiscussionRecorderState } from './useDiscussionRecorder';
import type { DiscussionUploadApi } from './useDiscussionUpload';
import type {
  DiscussionClientActions,
  DiscussionSessionBody,
  DiscussionSessionBodyResponse,
} from '../types/discussionClient';

/** 指令 hook 上下文（主 hook 注入的状态与通道能力） */
export interface DiscussionActionsContext {
  /** 当前会话 id 镜像（指令必填参数读取） */
  sessionIdRef: MutableRefObject<string>;
  /** 最新 pending 变更镜像（restore 返回值读取） */
  pendingRef: MutableRefObject<PendingFrameChange | null>;
  /** 应用服务端快照（含会话 id / 静音同步） */
  applySnapshot: (snapshot: DiscussionSnapshot) => void;
  /** 静音本地置位（不 POST；POST 由 upload.sendMute 负责） */
  syncMuted: (muted: boolean) => void;
  /** 采音 hook 最新实例镜像（start/resume 启动采音、end/close 停止采音） */
  recorderRef: MutableRefObject<DiscussionRecorderState>;
  /** 停止 TTS 播放（close 时调用） */
  stopAll: () => void;
  /** 错误提示 */
  showError: (message: string) => void;
  /** 清除错误提示与自动清除定时器 */
  clearError: () => void;
  /** 核心状态重置为 idle 全空 */
  resetCore: () => void;
  /** 连接 SSE（幂等；带 sessionId 时首帧回该会话真实快照） */
  connectSse: (sessionId?: string) => void;
  /** 断开 SSE */
  disconnectSse: () => void;
  /** 最小化状态控制 */
  setMinimized: (next: boolean) => void;
  /** 音频上行 API（静音上行 / 段缓存重置） */
  upload: DiscussionUploadApi;
}

/** 从会话指令响应提取错误文案 */
function extractError(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/** 读取当前窗口 id（URL query；主进程线程桥 chat:send 归属用，与 apis/service.ts 同口径） */
function readYunaWinId(): string {
  if (typeof window === 'undefined') {
    return '';
  }
  return new URLSearchParams(window.location.search).get('yunaWinId') ?? '';
}

/** 语音讨论会话指令 hook */
export function useDiscussionClientActions(ctx: DiscussionActionsContext): DiscussionClientActions {
  /** 会话指令请求（手动触发） */
  const [, runSession] = useRequest<DiscussionSessionBodyResponse, DiscussionSessionBody>(
    { url: NodeIPCServerUrl.AiDiscussionSession, method: 'post' },
    { manual: true },
  );
  /** 最新会话指令函数镜像（回调内读取，避免闭包过期） */
  const runSessionRef = useRef(runSession);
  runSessionRef.current = runSession;

  /** 派发会话指令并应用响应快照（异常转错误提示） */
  const postSession = useCallback(
    async (body: DiscussionSessionBody): Promise<void> => {
      try {
        const resp = await runSessionRef.current({ data: body });
        const snapshot = resp?.data?.snapshot ?? null;
        if (snapshot) {
          ctx.applySnapshot(snapshot);
        }
      } catch (err) {
        ctx.showError(extractError(err));
      }
    },
    [ctx],
  );

  /** 开新会话：断开旧 SSE/停旧采音与播放 → 清旧状态 → start 指令 → 应用快照 → 连接 SSE → 启动采音 */
  const start = useCallback(async (): Promise<void> => {
    // info 先彻底断开旧连接与音频链路，避免旧会话快照/事件/SST 串入新会话
    ctx.disconnectSse();
    ctx.sessionIdRef.current = '';
    ctx.recorderRef.current.stop();
    ctx.stopAll();
    ctx.syncMuted(false);
    ctx.setMinimized(false);
    ctx.upload.resetUpload();
    ctx.resetCore();
    ctx.clearError();
    try {
      const resp = await runSessionRef.current({ data: { action: 'start', yunaWinId: readYunaWinId() } });
      const snapshot = resp?.data?.snapshot ?? null;
      if (snapshot) {
        ctx.applySnapshot(snapshot);
        // info 带会话 id 连接：SSE 首帧回真实快照（断线重连沿用该 id）
        ctx.connectSse(snapshot.sessionId);
        await ctx.recorderRef.current.start();
      }
    } catch (err) {
      ctx.showError(extractError(err));
    }
  }, [ctx]);

  /** 恢复会话（缺省取最近可恢复会话；brief-ready 会话恢复后进入讨论窗继续，主进程置回 listening） */
  const resume = useCallback(
    async (targetSessionId?: string): Promise<boolean> => {
      // info 先断开旧连接并停旧采音/播放；保留旧核心状态直到 resume 快照到达，避免触发新会话自动 start
      ctx.disconnectSse();
      ctx.sessionIdRef.current = '';
      ctx.recorderRef.current.stop();
      ctx.stopAll();
      ctx.syncMuted(false);
      ctx.setMinimized(false);
      ctx.upload.resetUpload();
      ctx.clearError();
      try {
        const resp = await runSessionRef.current({
          data: { action: 'resume', sessionId: targetSessionId, yunaWinId: readYunaWinId() },
        });
        const snapshot = resp?.data?.snapshot ?? null;
        if (!snapshot) {
          return false;
        }
        ctx.applySnapshot(snapshot);
        // info 带会话 id 连接：SSE 首帧回真实快照（断线重连沿用该 id）
        ctx.connectSse(snapshot.sessionId);
        await ctx.recorderRef.current.start();
        return true;
      } catch (err) {
        ctx.showError(extractError(err));
        return false;
      }
    },
    [ctx],
  );

  /** 结束讨论并收敛：停采音，保留窗口等 brief-ready */
  const end = useCallback(async (): Promise<void> => {
    const sessionId = ctx.sessionIdRef.current;
    if (!sessionId) {
      return;
    }
    try {
      await postSession({ action: 'end', sessionId });
    } finally {
      ctx.recorderRef.current.stop();
    }
  }, [ctx, postSession]);

  /** 结束讨论但不生成卡片：POST finish 清理主进程会话并停采音 */
  const finish = useCallback(async (): Promise<void> => {
    const sessionId = ctx.sessionIdRef.current;
    if (!sessionId) {
      return;
    }
    try {
      await postSession({ action: 'finish', sessionId });
    } finally {
      ctx.recorderRef.current.stop();
    }
  }, [ctx, postSession]);

  /** 取消讨论（X 右上角关闭）：fire-and-forget 通知主进程中止会话（不收敛不落盘不产卡）；本地收尾由 close 负责 */
  const cancel = useCallback((): void => {
    const sessionId = ctx.sessionIdRef.current;
    if (!sessionId) {
      return;
    }
    void runSessionRef
      .current({ data: { action: 'cancel', sessionId } })
      .catch(() => undefined);
  }, [ctx]);

  /** 关闭窗口：断开 SSE + 清会话 id / 停上传（recorder.stop 的 flush 尾段因无会话 id 被丢弃）+ 停采音 + 停播放 + 状态全量清空 */
  const close = useCallback((): void => {
    ctx.disconnectSse();
    ctx.sessionIdRef.current = '';
    ctx.upload.resetUpload();
    ctx.recorderRef.current.stop();
    ctx.stopAll();
    ctx.syncMuted(false);
    ctx.setMinimized(false);
    ctx.resetCore();
    ctx.clearError();
  }, [ctx]);

  /** 切讨论深度 */
  const setDepth = useCallback(
    async (depth: DiscussionDepth): Promise<void> => {
      const sessionId = ctx.sessionIdRef.current;
      if (!sessionId) {
        return;
      }
      await postSession({ action: 'depth', sessionId, depth });
    },
    [ctx, postSession],
  );

  /** 麦克风静音切换：本地置位 + 采音镜像 + audio mute 上行 */
  const setMuted = useCallback(
    async (muted: boolean): Promise<void> => {
      ctx.syncMuted(muted);
      await ctx.upload.sendMute(muted);
    },
    [ctx],
  );

  /** 主持人模式开关：POST setModerator（快照回包带 moderatorOn 状态） */
  const setModerator = useCallback(
    async (moderatorOn: boolean): Promise<void> => {
      const sessionId = ctx.sessionIdRef.current;
      if (!sessionId) {
        return;
      }
      await postSession({ action: 'setModerator', sessionId, moderatorOn });
    },
    [ctx, postSession],
  );

  /** 发言即打断开关：POST setInterrupt（快照回包带 interruptOn 状态） */
  const setInterrupt = useCallback(
    async (interruptOn: boolean): Promise<void> => {
      const sessionId = ctx.sessionIdRef.current;
      if (!sessionId) {
        return;
      }
      await postSession({ action: 'setInterrupt', sessionId, interruptOn });
    },
    [ctx, postSession],
  );

  /** 确认根问题变更 */
  const confirmPending = useCallback(
    async (changeId: string, accept: boolean): Promise<void> => {
      const sessionId = ctx.sessionIdRef.current;
      if (!sessionId) {
        return;
      }
      await postSession({ action: 'confirmPending', sessionId, changeId, accept });
    },
    [ctx, postSession],
  );

  /** 最小化为 MiniPill */
  const minimize = useCallback((): void => {
    ctx.setMinimized(true);
  }, [ctx]);

  /** 还原窗口（存在 pending 变更时返回 true，UI 据此滚动定位） */
  const restore = useCallback((): boolean => {
    ctx.setMinimized(false);
    return ctx.pendingRef.current !== null;
  }, [ctx]);

  /** 上行文本附件：session attach 指令（快照回包带 file 消息入流） */
  const sendAttachment = useCallback(
    async (name: string, content: string): Promise<void> => {
      const sessionId = ctx.sessionIdRef.current;
      if (!sessionId) {
        return;
      }
      await postSession({ action: 'attach', sessionId, name, content });
    },
    [ctx, postSession],
  );

  return {
    start,
    resume,
    end,
    finish,
    cancel,
    close,
    setDepth,
    setMuted,
    setModerator,
    setInterrupt,
    confirmPending,
    minimize,
    restore,
    sendAttachment,
    uploadSegment: ctx.upload.uploadSegment,
    sendVad: ctx.upload.sendVad,
    retrySegment: ctx.upload.retrySegment,
  };
}
