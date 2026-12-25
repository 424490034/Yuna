/**
 * Reverse engineering 工作区：会话列表、会话视图与练习 / 设置入口。
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import { LOCAL_LLM_UNAVAILABLE_MESSAGE } from '../../../../../../../../shared/localLlm/contracts';
import type { ReSession } from '../../../../../../../../shared/localLlm/re';
import { localLlmApi } from '../../apis/localLlmApi';
import { useReSessions } from '../../hooks/useReSessions';
import { useVoiceAutoRead } from '../../hooks/useVoiceAutoRead';
import { useLocalLlmT } from '../../i18n/useLocalLlmT';
import { ReCreateDialog } from './ReCreateDialog';
import { ReListView } from './ReListView';
import { RePracticeDialog } from './RePracticeDialog';
import { ReSessionView } from './ReSessionView';
import { ReSettingsDialog } from './ReSettingsDialog';

// Reverse engineering 工作区
export function ReWorkspace(): ReactElement {
  // 本地模型窗口翻译函数
  const t = useLocalLlmT();
  // 当前会话
  const [session, setSession] = useState<ReSession | null>(null);
  // 输入
  const [input, setInput] = useState('');
  // 发送中
  const [sending, setSending] = useState(false);
  // 自动朗读
  const autoSpeak = useVoiceAutoRead();
  // 练习窗口
  const [practiceOpen, setPracticeOpen] = useState(false);
  // 设置窗口
  const [settingsOpen, setSettingsOpen] = useState(false);
  // 编辑中的目标
  const [targetText, setTargetText] = useState('');
  // 编辑中的目标说明
  const [goalText, setGoalText] = useState('');
  // 底部锚点
  const bottomRef = useRef<HTMLDivElement | null>(null);

  // 会话管理（列表 / 打开 / 新建 / 删除 / 导出）
  const re = useReSessions({
    onCloneInput: (text) => setInput(text),
    onSessionChange: (next) => setSession(next),
  });

  // 会话切换时同步目标字段
  useEffect(() => {
    setTargetText(session?.target ?? '');
    setGoalText(session?.goal ?? '');
  }, [session]);

  // 滚动到底部
  useEffect(() => {
    bottomRef.current?.scrollIntoView?.({ block: 'end' });
  }, [session, sending]);

  // 更新会话字段
  const patchSession = useCallback(
    async (patch: Parameters<typeof localLlmApi.reSessionUpdate>[1]) => {
      if (!session) return;
      try {
        const updated = await localLlmApi.reSessionUpdate(session.id, patch);
        if (updated) setSession(updated);
        await re.refresh();
      } catch {
        re.setError(t(`llm.${LOCAL_LLM_UNAVAILABLE_MESSAGE}`));
      }
    },
    [re, session, t],
  );

  // 发送消息
  const send = useCallback(async () => {
    const text = input.trim();
    if (!text || sending || !session) return;
    setInput('');
    setSending(true);
    re.setError(null);
    try {
      const result = await localLlmApi.reTurn(session.id, text);
      setSession(result.session);
      const last = result.session.messages[result.session.messages.length - 1];
      if (last && last.role === 'assistant') autoSpeak(last.content);
      await re.refresh();
    } catch {
      re.setError(t(`llm.${LOCAL_LLM_UNAVAILABLE_MESSAGE}`));
    } finally {
      setSending(false);
    }
  }, [autoSpeak, input, re, sending, session, t]);

  if (!session) {
    return (
      <>
        <ReListView
          overview={re.overview}
          toolCount={re.toolCount}
          error={re.error}
          exportMessage={re.exportMessage}
          sessions={re.sessions}
          opening={re.opening}
          exporting={re.exporting}
          onNew={() => re.setCreating(true)}
          onPractice={() => setPracticeOpen(true)}
          onExport={() => void re.exportTraces()}
          onSettings={() => setSettingsOpen(true)}
          onOpen={(id) => void re.open(id)}
          onDelete={(id) => void re.remove(id)}
        />
        {re.creating ? (
          <ReCreateDialog
            open={re.creating}
            draft={re.draft}
            creating={re.submitting}
            onChange={re.patchCreate}
            onOk={() => void re.create()}
            onCancel={() => re.setCreating(false)}
          />
        ) : null}
        {practiceOpen ? (
          <RePracticeDialog
            open={practiceOpen}
            onClose={() => setPracticeOpen(false)}
            onStartTask={(task, target) => {
              void re.startTask(task, target).then((ok) => {
                if (ok) setPracticeOpen(false);
              });
            }}
          />
        ) : null}
        {settingsOpen ? (
          <ReSettingsDialog open={settingsOpen} onClose={() => setSettingsOpen(false)} />
        ) : null}
      </>
    );
  }

  return (
    <ReSessionView
      session={session}
      toolCount={re.toolCount}
      error={re.error}
      input={input}
      sending={sending}
      targetText={targetText}
      goalText={goalText}
      bottomRef={bottomRef}
      onBack={() => {
        setSession(null);
        void re.refresh();
      }}
      onTarget={(value) => setTargetText(value)}
      onTargetCommit={() => {
        if (targetText !== session.target) void patchSession({ target: targetText });
      }}
      onGoal={(value) => setGoalText(value)}
      onGoalCommit={() => {
        if (goalText !== session.goal) void patchSession({ goal: goalText });
      }}
      onOutcome={(value) => void patchSession({ outcome: value })}
      onInput={(value) => setInput(value)}
      onSend={() => void send()}
    />
  );
}
