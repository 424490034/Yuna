import { Switch } from 'antd';
import { memo, useCallback } from 'react';
import styled from 'styled-components';
import { Color } from '../../../../styles/Color';
import { FontSize } from '../../../../styles/FontSize';
import { SettingsCard } from './SettingsCard';
import { SettingsRow } from './SettingsRow';
import type { SettingsSectionProps } from './types';

// info 隐私搜索设置区组件
export const PrivacySearchSettingsSection = memo<SettingsSectionProps>(({
  settings,
  saving,
  onSettingsChange,
}) => {
  // info 更新云内容搜索开关
  const handleCloudSearchChange = useCallback(
    (checked: boolean) => onSettingsChange({ enableSearchSuggestions: checked }),
    [onSettingsChange],
  );

  return (
    <SectionWrapper>
      <SectionTitle>隐私与安全</SectionTitle>
      <SettingsCard description="管理地址栏搜索时可使用的数据来源。" title="搜索权限">
        <SettingsRow
          title="云内容搜索"
          description="允许通过 nodeServer 代理搜索服务商获取云端搜索建议。关闭后只展示本地候选。"
          action={<Switch checked={settings.enableSearchSuggestions} disabled={saving} onChange={handleCloudSearchChange} />}
        />
      </SettingsCard>
    </SectionWrapper>
  );
});

PrivacySearchSettingsSection.displayName = 'PrivacySearchSettingsSection';

// info 设置区容器
const SectionWrapper = styled.section`
  display: flex;
  flex-direction: column;
  gap: 16px;
`;

// info 设置区标题
const SectionTitle = styled.h2`
  margin: 0;
  color: ${Color.BookmarkDrawerTextPrimary};
  font-size: ${FontSize.XXLarge};
  font-weight: 400;
`;

