/**
 * 压缩分隔线「查看压缩前」跳回 hook（AC3 接线）：
 * 以分隔线消息 id 为锚调 thread:resumeFromSummary，恢复压缩前上下文到当前视图；
 * 成功回执经主进程结果消息进会话流，消息刷新由 done 事件既有链（loadMessages）驱动；
 * 失败回调可操作文案；请求期间登记 resumingId 供入口按钮 loading/禁用。
 */
import { useCallback, useRef, useState } from 'react';
import { useI18n } from '../i18n/I18nContext';

/** RPC 回执最小形状（按字段安全读取，不信任远端形状） */
type ResumeRpcResult = { ok?: boolean; error?: string };

/** hook 入参 */
type UseCompactionDividerResumeParams = {
  /** 目标线程 id（分隔线所在会话；缺失时跳回不可用） */
  threadId: string | null;
  /** 操作反馈通道（失败可操作文案；成功不重复打扰） */
  onFeedback?: (ok: boolean, text: string) => void;
};

/** hook 返回 */
export interface UseCompactionDividerResumeResult {
  /** 请求进行中的分隔线消息 id（null=空闲；入口按钮据此 loading/禁用） */
  resumingId: string | null;
  /** 触发跳回（dividerMessageId=分隔线消息 id，主进程按边界标识换算压缩标记） */
  resume: (dividerMessageId: string) => Promise<void>;
}

/**
 * 压缩分隔线跳回：
 * shell.invoke 走 /ide/chat/rpc 真实通道（平台环境）；请求互斥防重复触发；
 * 任何失败路径（壳缺失/回执失败/传输异常）都落到 onFeedback 可操作文案。
 */
export function useCompactionDividerResume({
  threadId,
  onFeedback,
}: UseCompactionDividerResumeParams): UseCompactionDividerResumeResult {
  const { t } = useI18n();
  /** 请求进行中的分隔线消息 id（渲染层 loading 数据源） */
  const [resumingId, setResumingId] = useState<string | null>(null);
  /** 在途互斥标记（ref 持有，避免回调身份随状态抖动重建） */
  const resumingRef = useRef(false);

  /** 触发跳回（互斥：同一时刻仅允许一个请求） */
  const resume = useCallback(
    async (dividerMessageId: string): Promise<void> => {
      if (resumingRef.current || !threadId) {
        return;
      }
      resumingRef.current = true;
      setResumingId(dividerMessageId);
      try {
        const shell = window.yunaShell;
        if (!shell) {
          onFeedback?.(false, t('agent.compactionDivider.resumeUnavailable'));
          return;
        }
        const result = (await shell.invoke('thread:resumeFromSummary', {
          threadId,
          dividerEntryId: dividerMessageId,
        })) as ResumeRpcResult | null;
        if (result?.ok) {
          // info 成功：回执已随主进程结果消息进会话流，刷新由 done 事件既有链驱动，不再重复提示
          return;
        }
        onFeedback?.(
          false,
          t('agent.compactionDivider.resumeFailed', { reason: result?.error ?? '' }),
        );
      } catch {
        onFeedback?.(false, t('agent.compactionDivider.resumeFailed', { reason: '' }));
      } finally {
        resumingRef.current = false;
        setResumingId(null);
      }
    },
    [threadId, onFeedback, t],
  );

  return { resumingId, resume };
}
