// info ACP 消息队列栏（T27）：回合中入队消息展示 + 编辑/删除/清空
// info 数据源 acpStreamStore 可见草稿 queue（queue_sync 全量覆盖）；操作走 CODECLI_ACP_QUEUE_MANAGE

import { memo, useCallback, useState } from 'react';
import { App } from 'antd';
import { getAcpVisibleThreadId, useAcpVisibleDraft } from '../../utils/acpStreamStore';
import { useCodeCliAcpQueueManage } from '../../apis/codeCliAcp';
import { useI18n } from '../../i18n';
import {
  ClearButton,
  ItemAction,
  ItemInput,
  ItemList,
  ItemRow,
  ItemText,
  QueueBar,
  SummaryRow,
  SummaryText,
} from './agentChatAcpQueueBar.styles';

/** 队列条目行：文本展示/行内编辑切换 + 删除（请求期间禁用防重复提交） */
const QueueEntry = memo(function QueueEntry(props: { queueId: string; text: string; locked: boolean }) {
  const { t } = useI18n();
  const { message } = App.useApp();
  const { queueId, text, locked } = props;
  // info 编辑态与草稿（点编辑进入；Enter/确认提交）
  const [editing, setEditing] = useState(false);
  const [draftText, setDraftText] = useState(text);
  // info 本条目操作 loading（AGENTS 强制 loading：请求期间禁用）
  const [busy, setBusy] = useState(false);
  const [, fetchManage] = useCodeCliAcpQueueManage();

  /** 提交编辑（内容未变或为空时跳过） */
  const commitEdit = useCallback(() => {
    const threadId = getAcpVisibleThreadId();
    const next = draftText.trim();
    if (!threadId || !next || next === text || locked) {
      setEditing(false);
      setDraftText(text);
      return;
    }
    setBusy(true);
    fetchManage({ data: { threadId, op: 'edit', queueId, text: next } })
      .then((res) => {
        if (res.data?.data?.error) {
          message.error(res.data.data.error.message || t('agent.acp.queue.opFailed'));
        }
      })
      .catch(() => {
        message.error(t('agent.acp.queue.opFailed'));
      })
      .finally(() => {
        setBusy(false);
        setEditing(false);
      });
  }, [draftText, text, locked, queueId, fetchManage, message, t]);

  /** 删除条目 */
  const handleRemove = useCallback(() => {
    const threadId = getAcpVisibleThreadId();
    if (!threadId || locked) {
      return;
    }
    setBusy(true);
    fetchManage({ data: { threadId, op: 'remove', queueId } })
      .then((res) => {
        if (res.data?.data?.error) {
          message.error(res.data.data.error.message || t('agent.acp.queue.opFailed'));
        }
      })
      .catch(() => {
        message.error(t('agent.acp.queue.opFailed'));
      })
      .finally(() => setBusy(false));
  }, [locked, queueId, fetchManage, message, t]);

  return (
    <ItemRow>
      {editing ? (
        <ItemInput
          value={draftText}
          autoFocus
          aria-label={t('agent.acp.queue.edit')}
          onChange={(e) => setDraftText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              commitEdit();
            }
            if (e.key === 'Escape') {
              e.preventDefault();
              setEditing(false);
              setDraftText(text);
            }
          }}
          onBlur={commitEdit}
        />
      ) : (
        <ItemText>{text}</ItemText>
      )}
      {editing ? (
        <ItemAction $disabled={busy || locked} disabled={busy || locked} onClick={commitEdit}>
          {t('common.confirm')}
        </ItemAction>
      ) : (
        <ItemAction
          $disabled={busy || locked}
          disabled={busy || locked}
          onClick={() => {
            setDraftText(text);
            setEditing(true);
          }}
        >
          {t('agent.acp.queue.edit')}
        </ItemAction>
      )}
      <ItemAction $danger $disabled={busy || locked} disabled={busy || locked} onClick={handleRemove}>
        {t('agent.acp.queue.remove')}
      </ItemAction>
    </ItemRow>
  );
});

/** ACP 队列栏：队列为空不渲染；清空操作期间整栏禁用 */
export const AgentChatAcpQueueBar = memo(function AgentChatAcpQueueBar() {
  const { t } = useI18n();
  const { message } = App.useApp();
  const draft = useAcpVisibleDraft();
  const queue = draft?.queue ?? [];
  // info 清空操作 loading（请求期间全部条目禁用）
  const [clearing, setClearing] = useState(false);
  const [, fetchManage] = useCodeCliAcpQueueManage();

  /** 清空队列 */
  const handleClear = useCallback(() => {
    const threadId = getAcpVisibleThreadId();
    if (!threadId || clearing) {
      return;
    }
    setClearing(true);
    fetchManage({ data: { threadId, op: 'clear' } })
      .then((res) => {
        if (res.data?.data?.error) {
          message.error(res.data.data.error.message || t('agent.acp.queue.opFailed'));
        }
      })
      .catch(() => {
        message.error(t('agent.acp.queue.opFailed'));
      })
      .finally(() => setClearing(false));
  }, [clearing, fetchManage, message, t]);

  if (queue.length === 0) {
    return null;
  }
  return (
    <QueueBar>
      <SummaryRow>
        <SummaryText>{t('agent.acp.queue.summary', { count: queue.length })}</SummaryText>
        <ClearButton type="button" $disabled={clearing} disabled={clearing} onClick={handleClear}>
          {t('agent.acp.queue.clear')}
        </ClearButton>
      </SummaryRow>
      <ItemList>
        {queue.map((item) => (
          <QueueEntry key={item.id} queueId={item.id} text={item.text} locked={clearing} />
        ))}
      </ItemList>
    </QueueBar>
  );
});
