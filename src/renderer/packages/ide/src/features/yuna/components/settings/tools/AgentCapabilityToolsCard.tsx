/**
 * AgentCapabilityToolsCard — Agent 能力工具总开关卡片
 *
 * 口径：单开关控制四项内核能力工具；保存期间禁用并显示 loading。
 */

import { useCallback } from 'react';
import { message, Switch } from 'antd';
import { useI18n } from '../../../i18n';
import { useAgentCapabilityToolsSetting } from './useAgentCapabilityToolsSetting';

/** 卡片入参 */
export interface AgentCapabilityToolsCardProps {
  /** 渲染进程 shell（缺省回退 window.yunaShell） */
  shell?: NonNullable<Window['yunaShell']> | null;
}

/** Agent 能力工具总开关卡片 */
export function AgentCapabilityToolsCard(props: AgentCapabilityToolsCardProps) {
  const { t } = useI18n();
  const { enabled, loading, saving, update } = useAgentCapabilityToolsSetting(
    props.shell,
  );

  const handleChange = useCallback(
    (next: boolean) => {
      void update(next).catch(() => {
        message.error(t('settings.builtinTools.saveFailed'));
      });
    },
    [t, update],
  );

  return (
    <div className="ref-settings-agent-card">
      <div className="ref-settings-agent-card-row">
        <span className="ref-settings-agent-card-title">
          {t('settings.agentCapabilityTools.title')}
        </span>
        <Switch
          checked={enabled}
          loading={loading || saving}
          disabled={loading || saving}
          onChange={handleChange}
        />
      </div>
      <p className="ref-settings-agent-card-desc">
        {t('settings.agentCapabilityTools.description')}
      </p>
    </div>
  );
}
