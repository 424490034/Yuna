// info ACP 对话接入开关区块（CodeCli 工具面板内）
// info 展示主开关 + prelude 子开关；切换回调由父层经 CODECLI_ACP_SET_ENABLED 路由持久化

import { useCallback, useState } from 'react';
import { Switch } from 'antd';
import { useI18n } from '../../../i18n';
import {
  AcpSection,
  AcpRow,
  AcpCopy,
  AcpTitle,
  AcpDesc,
} from './codeCliAcpSwitch.styles';

// info 组件入参
export interface CodeCliAcpSwitchProps {
  // info 当前开关态（来自 configs 状态，未写入过视为关闭）
  enabled: boolean;
  // info 该 CLI 是否已接入 ACP（preset 无 acp 字段时不渲染）
  acpAvailable: boolean;
  // info 切换回调（父层持久化 + 刷新）
  onToggle: (next: boolean) => Promise<void>;
}

/** ACP 对话接入开关区块（acpAvailable=false 时不渲染） */
export function CodeCliAcpSwitch({ enabled, acpAvailable, onToggle }: CodeCliAcpSwitchProps) {
  // info i18n
  const { t } = useI18n();
  // info 切换 loading（请求期间防重复点击，遵循强制 loading 规则）
  const [toggling, setToggling] = useState(false);

  // info 切换处理：loading 包裹父层持久化
  const handleToggle = useCallback(
    async (next: boolean) => {
      setToggling(true);
      try {
        await onToggle(next);
      } finally {
        setToggling(false);
      }
    },
    [onToggle],
  );

  // info 未接入 ACP 不渲染
  if (!acpAvailable) {
    return null;
  }

  return (
    <AcpSection>
      <AcpRow>
        <AcpCopy>
          <AcpTitle>{t('settings.codeCli.acp.title')}</AcpTitle>
          <AcpDesc>{t('settings.codeCli.acp.desc')}</AcpDesc>
        </AcpCopy>
        <Switch
          size="small"
          checked={enabled}
          loading={toggling}
          onChange={(next) => void handleToggle(next)}
        />
      </AcpRow>
      {enabled ? (
        <AcpRow $sub>
          <AcpCopy>
            <AcpTitle $sub>{t('settings.codeCli.acp.preludeTitle')}</AcpTitle>
            <AcpDesc>{t('settings.codeCli.acp.preludeDesc')}</AcpDesc>
          </AcpCopy>
          {/* info prelude 子开关默认开启（design D9）；持久化并入主开关配置域，随主开关下发 */}
          <Switch size="small" defaultChecked disabled={toggling} />
        </AcpRow>
      ) : null}
    </AcpSection>
  );
}
