// info ACP 回合卡死提示条：订阅 acpStreamStore 可见草稿 stall 状态
// info warning 提示「疑似卡住」并提供强制停止入口；aborting 展示自动中止中；无提示不渲染

import { memo, useCallback, useEffect, useState } from 'react';
import { App } from 'antd';
import {
  getAcpVisibleThreadId,
  setAcpTurnActive,
  useAcpVisibleBound,
  useAcpVisibleDraft,
} from '../../utils/acpStreamStore';
import { CODE_CLI_TOOL_PRESET_MAP } from '../../../../../../../../shared/data/presets/codeCliTools';
import { CodeCli } from '../../../../../../../../shared/types/codeCli';
import { useCodeCliAcpStop } from '../../apis/codeCliAcp';
import { useI18n } from '../../i18n';
import {
  StallBanner,
  StallDot,
  StallHint,
  StallStopButton,
  StallTextWrap,
  StallTitle,
} from './agentChatAcpStallBanner.styles';

/** ACP 回合卡死提示条：warning/aborting 两态展示 + 强制停止 */
export const AgentChatAcpStallBanner = memo(function AgentChatAcpStallBanner() {
  const { t } = useI18n();
  const { message } = App.useApp();
  const bound = useAcpVisibleBound();
  const draft = useAcpVisibleDraft();
  const [, fetchStop] = useCodeCliAcpStop();
  // info 请求进行中标记（AGENTS 强制 loading：请求期间禁用防重复提交）
  const [stopping, setStopping] = useState(false);
  const stall = draft?.stall ?? null;

  // info 回合结束/恢复活动：复位停止中标记（避免下一轮按钮残留 loading）
  useEffect(() => {
    if (!stall) {
      setStopping(false);
    }
  }, [stall]);

  // info 工具展示名（绑定 cliId → preset 名）
  const toolName = bound ? CODE_CLI_TOOL_PRESET_MAP[bound.cliId as CodeCli]?.name ?? bound.cliId : '';

  /** 强制停止当前回合（主进程 cancel → 3s 升级 kill） */
  const handleStop = useCallback(() => {
    const threadId = getAcpVisibleThreadId();
    if (!threadId || stopping) {
      return;
    }
    setStopping(true);
    fetchStop({ data: { threadId } })
      .then((res) => {
        const data = res.data?.data as { error?: { message?: string } } | undefined;
        if (data?.error) {
          message.error(data.error.message || t('agent.acp.stall.stopFailed'));
          setStopping(false);
          return;
        }
        // info 立即收敛本地回合标记（主进程随后推 turn_finished 兜底）
        setAcpTurnActive(threadId, false);
      })
      .catch(() => {
        message.error(t('agent.acp.stall.stopFailed'));
        setStopping(false);
      });
  }, [stopping, fetchStop, message, t]);

  if (!stall) {
    return null;
  }

  const seconds = Math.max(1, Math.round(stall.idleMs / 1000));
  return (
    <StallBanner data-tone={stall.phase}>
      <StallDot $tone={stall.phase} aria-hidden />
      <StallTextWrap>
        <StallTitle>
          {stall.phase === 'aborting'
            ? t('agent.acp.stall.aborting', { name: toolName })
            : t('agent.acp.stall.warning', { name: toolName, seconds })}
        </StallTitle>
        <StallHint>{t('agent.acp.stall.hint')}</StallHint>
      </StallTextWrap>
      <StallStopButton type="button" onClick={handleStop} disabled={stopping}>
        {stopping ? t('agent.acp.stall.stopping') : t('agent.acp.stall.stop')}
      </StallStopButton>
    </StallBanner>
  );
});
