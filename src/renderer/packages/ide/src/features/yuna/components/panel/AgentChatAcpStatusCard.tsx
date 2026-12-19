// info ACP 连接状态卡（订阅 acpStreamStore 会话状态驱动渲染）：
// info 订阅 acpStreamStore 可见草稿 sessionState，非 active 时在消息流内渲染状态卡；
// info connecting → spinner 徽标；error → 红卡 + 重试（auth_required 附带打开设置引导）；
// info active/无草稿不渲染。历史会话打开后由 STATE 快照水合展示「已休眠/未启动」由用户决定启动。

import { memo, useCallback } from 'react';
import { App } from 'antd';
import { getAcpVisibleThreadId, useAcpVisibleBound, useAcpVisibleDraft } from '../../utils/acpStreamStore';
import { CODE_CLI_TOOL_PRESET_MAP } from '../../../../../../../../shared/data/presets/codeCliTools';
import { CodeCli } from '../../../../../../../../shared/types/codeCli';
import { useCodeCliAcpStartSession } from '../../apis/codeCliAcp';
import { useI18n } from '../../i18n';
import {
  ConnectCard,
  ConnectBadge,
  ConnectText,
  ErrorHint,
  RetryButton,
} from './agentChatAcpStatusCard.styles';

/** ACP 连接状态卡：非 active 会话的连接过程/失败态展示（active 或无绑定不渲染） */
export const AgentChatAcpStatusCard = memo(function AgentChatAcpStatusCard() {
  const { t } = useI18n();
  const { message } = App.useApp();
  const bound = useAcpVisibleBound();
  const draft = useAcpVisibleDraft();
  const [, fetchStart] = useCodeCliAcpStartSession();
  // info 启动请求进行中标记（AGENTS 强制 loading：按钮请求期间禁用防重复提交）
  const starting = draft?.sessionState === 'connecting';
  const state = draft?.sessionState;

  // info 工具展示名（绑定 cliId → preset 名）
  const toolName = bound ? CODE_CLI_TOOL_PRESET_MAP[bound.cliId as CodeCli]?.name ?? bound.cliId : '';

  // info 重试/启动：ensure 语义 start-session（服务端幂等），成功后由 state_change 推送收敛卡片
  // info 绑定记录的 model（目录 id）随请求透传，重试路径与首次启动保持同一凭证来源
  const handleStart = useCallback(() => {
    const threadId = getAcpVisibleThreadId();
    if (!threadId || starting) {
      return;
    }
    fetchStart({
      data: {
        threadId,
        cliId: bound?.cliId ?? '',
        ...(bound?.model ? { model: bound.model } : {}),
      },
    })
      .then((res) => {
        const data = res.data?.data as { error?: { message?: string } } | undefined;
        if (data?.error) {
          message.error(data.error.message || t('agent.acp.status.startFailed'));
        }
      })
      .catch(() => {
        message.error(t('agent.acp.status.startFailed'));
      });
  }, [bound?.cliId, bound?.model, starting, fetchStart, message, t]);

  // info 无绑定或已 active：不渲染（active 后状态卡消失，由 aionui 相同语义）
  if (!bound || !state || state === 'active') {
    return null;
  }

  // info error 态：红卡 + 原因 + 重试（auth_required 附带打开编码 CLI 设置引导）
  if (state === 'error') {
    const isAuth = draft?.stateMessage ? /auth/i.test(draft.stateMessage) : false;
    // info 未安装/适配器缺失同样给设置入口（重试会尝试自动补装）
    const isNotInstalled = draft?.stateMessage
      ? /未安装|not installed|ENOENT|not recognized|command not found/i.test(draft.stateMessage)
      : false;
    return (
      <ConnectCard data-tone="error">
        <ConnectBadge data-tone="error" aria-hidden />
        <ConnectText>{t('agent.acp.status.error', { name: toolName })}</ConnectText>
        {draft?.stateMessage ? <ErrorHint>{draft.stateMessage}</ErrorHint> : null}
        <RetryButton
          $loading={starting}
          onClick={handleStart}
          disabled={!bound.cliId}
        >
          {t('agent.acp.status.retry')}
        </RetryButton>
        {isAuth || isNotInstalled ? (
          <RetryButton onClick={() => window.dispatchEvent(new CustomEvent('yuna-shell:openSettings', { detail: { nav: 'codeCli' } }))}>
            {t('agent.acp.status.openSettings')}
          </RetryButton>
        ) : null}
      </ConnectCard>
    );
  }

  // info connecting：spinner 徽标 + 启动中文案；dormant/suspending/recovering：展示休眠卡 + 启动按钮
  const dormantLike = state === 'dormant' || state === 'suspending' || state === 'recovering';
  return (
    <ConnectCard data-tone={dormantLike ? 'dormant' : 'connecting'}>
      {dormantLike ? (
        <ConnectBadge data-tone="dormant" aria-hidden />
      ) : (
        <ConnectBadge data-tone="connecting" aria-hidden />
      )}
      <ConnectText>
        {dormantLike
          ? t('agent.acp.status.dormant', { name: toolName })
          : t('agent.acp.status.connecting', { name: toolName })}
      </ConnectText>
      {dormantLike ? (
        <RetryButton $loading={starting} onClick={handleStart} disabled={!bound.cliId}>
          {t('agent.acp.status.start')}
        </RetryButton>
      ) : null}
    </ConnectCard>
  );
});
