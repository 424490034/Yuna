// info ACP 对话接入开关区块（CodeCli 工具面板内）
// info 展示主开关 + prelude 子开关；切换回调由父层经 CODECLI_ACP_SET_ENABLED 路由持久化

import { useCallback, useState } from 'react';
import { Button, Switch } from 'antd';
import { useI18n } from '../../../i18n';
import type { AcpAdapterState } from '../../../apis/codeCliAcp';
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
  // info adapter 状态（仅 adapter 型 CLI 传入；undefined 时不渲染适配器行）
  adapter?: AcpAdapterState;
  // info 手动安装/修复 adapter
  onInstallAdapter?: () => Promise<void>;
}

/** ACP 对话接入开关区块（acpAvailable=false 时不渲染） */
export function CodeCliAcpSwitch({
  enabled,
  acpAvailable,
  onToggle,
  adapter,
  onInstallAdapter,
}: CodeCliAcpSwitchProps) {
  // info i18n
  const { t } = useI18n();
  // info 切换 loading（请求期间防重复点击，遵循强制 loading 规则）
  const [toggling, setToggling] = useState(false);
  // info adapter 安装 loading
  const [adapterBusy, setAdapterBusy] = useState(false);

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

  // info adapter 手动安装/重试：请求期间 loading 防重复点击
  const handleInstallAdapter = useCallback(async () => {
    if (!onInstallAdapter || adapterBusy) {
      return;
    }
    setAdapterBusy(true);
    try {
      await onInstallAdapter();
    } finally {
      setAdapterBusy(false);
    }
  }, [adapterBusy, onInstallAdapter]);

  // info 未接入 ACP 不渲染
  if (!acpAvailable) {
    return null;
  }

  // info adapter 状态文案
  const adapterText = adapter
    ? adapter.status === 'error'
      ? t('settings.codeCli.acp.adapterError', { message: adapter.error ?? '' })
      : adapter.status === 'installed'
        ? t('settings.codeCli.acp.adapterInstalled', { version: adapter.version ?? '' })
        : adapter.status === 'installing' || adapter.status === 'updating'
          ? t('settings.codeCli.acp.adapterInstalling')
          : t('settings.codeCli.acp.adapterNotInstalled')
    : '';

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
      {adapter ? (
        <AcpRow $sub>
          <AcpCopy>
            <AcpTitle $sub>{t('settings.codeCli.acp.adapterTitle')}</AcpTitle>
            <AcpDesc>
              {t('settings.codeCli.acp.adapterDesc')}
              {' '}
              {adapterText}
            </AcpDesc>
          </AcpCopy>
          {adapter.status !== 'installed' ? (
            <Button
              size="small"
              loading={adapterBusy || adapter.status === 'installing'}
              disabled={adapterBusy || adapter.status === 'installing'}
              onClick={() => void handleInstallAdapter()}
            >
              {adapter.status === 'error'
                ? t('settings.codeCli.acp.adapterRetry')
                : t('settings.codeCli.acp.adapterRetry')}
            </Button>
          ) : null}
        </AcpRow>
      ) : null}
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
