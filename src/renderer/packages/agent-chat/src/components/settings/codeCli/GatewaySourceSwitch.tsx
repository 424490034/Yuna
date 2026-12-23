// info 网关来源切换卡片：内置 API 网关 / 已配置的本地模型网关

import styled from 'styled-components';
import type { CliGatewaySource } from '../../../vendor/shared/types/codeCli';
import { FontSize } from '../../../vendor/renderer/packages/ide/src/styles/FontSize';
import { useI18n } from '../../../i18n';
import { codeCliTheme } from './codeCliTheme';

// info 双卡布局容器
const Wrap = styled.div`
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
  margin-bottom: 16px;
`;

// info 单张来源卡片（按钮语义，支持选中态与禁用态）
const Card = styled.button<{ $active: boolean }>`
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 4px;
  padding: 10px 12px;
  text-align: left;
  cursor: ${({ $active }) => ($active ? 'default' : 'pointer')};
  border-radius: ${codeCliTheme.radiusCard};
  border: 1px solid
    ${({ $active }) =>
      $active ? codeCliTheme.accent : codeCliTheme.borderDefault};
  background: ${({ $active }) =>
    $active ? codeCliTheme.tintSoft : codeCliTheme.bgSurface};
  transition: border-color 0.15s ease, background 0.15s ease;

  &:hover {
    border-color: ${codeCliTheme.accent};
  }

  &:disabled {
    cursor: not-allowed;
    opacity: 0.6;
  }
`;

// info 卡片标题
const CardTitle = styled.span`
  font-size: ${FontSize.Small};
  font-weight: 600;
  color: ${codeCliTheme.textPrimary};
`;

// info 卡片描述
const CardDesc = styled.span`
  font-size: ${FontSize.XSmall};
  line-height: 1.5;
  color: ${codeCliTheme.textSecondary};
`;

// info 网关来源切换卡片 Props
export interface GatewaySourceSwitchProps {
  // info 当前来源
  source: CliGatewaySource;
  // info 切换回调
  onChange: (source: CliGatewaySource) => void;
  // info 是否禁用
  disabled?: boolean;
}

// info 网关来源切换卡片
export function GatewaySourceSwitch({
  source,
  onChange,
  disabled,
}: GatewaySourceSwitchProps) {
  const { t } = useI18n();
  return (
    <Wrap role="radiogroup" aria-label={t('settings.codeCli.dialog.gateway.sourceLabel')}>
      <Card
        type="button"
        role="radio"
        aria-checked={source === 'builtin'}
        $active={source === 'builtin'}
        disabled={disabled}
        onClick={() => onChange('builtin')}
      >
        <CardTitle>
          {t('settings.codeCli.dialog.gateway.sourceBuiltinTitle')}
        </CardTitle>
        <CardDesc>
          {t('settings.codeCli.dialog.gateway.sourceBuiltinDesc')}
        </CardDesc>
      </Card>
      <Card
        type="button"
        role="radio"
        aria-checked={source === 'configured'}
        $active={source === 'configured'}
        disabled={disabled}
        onClick={() => onChange('configured')}
      >
        <CardTitle>
          {t('settings.codeCli.dialog.gateway.sourceConfiguredTitle')}
        </CardTitle>
        <CardDesc>
          {t('settings.codeCli.dialog.gateway.sourceConfiguredDesc')}
        </CardDesc>
      </Card>
    </Wrap>
  );
}
