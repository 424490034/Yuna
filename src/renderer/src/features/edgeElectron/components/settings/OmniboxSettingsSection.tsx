import { Switch } from 'antd';
import { memo, useCallback } from 'react';
import type { ChangeEvent } from 'react';
import styled from 'styled-components';
import { Color } from '../../../../styles/Color';
import { FontSize } from '../../../../styles/FontSize';
import { SettingsCard } from './SettingsCard';
import { SettingsRow } from './SettingsRow';
import type { SettingsSectionProps } from './types';

// info 搜索引擎和地址栏设置区组件
export const OmniboxSettingsSection = memo<SettingsSectionProps>(({
  settings,
  saving,
  onSettingsChange,
}) => {
  // info 更新书签候选开关
  const handleBookmarkSuggestionsChange = useCallback(
    (checked: boolean) => onSettingsChange({ enableBookmarkSuggestions: checked }),
    [onSettingsChange],
  );

  // info 更新搜索建议开关
  const handleSearchSuggestionsChange = useCallback(
    (checked: boolean) => onSettingsChange({ enableSearchSuggestions: checked }),
    [onSettingsChange],
  );

  // info 更新搜索引擎
  const handleSearchProviderChange = useCallback(
    (event: ChangeEvent<HTMLSelectElement>) => {
      const value = event.target.value;
      if (value === 'bing' || value === 'google') {
        void onSettingsChange({ defaultSearchProvider: value });
      }
    },
    [onSettingsChange],
  );

  // info 更新候选数量
  const handleSuggestionLimitChange = useCallback(
    (event: ChangeEvent<HTMLSelectElement>) => {
      return onSettingsChange({ suggestionLimit: Number(event.target.value) });
    },
    [onSettingsChange],
  );

  return (
    <SectionWrapper>
      <SectionTitle>搜索引擎和地址栏</SectionTitle>
      <SettingsCard description="配置地址栏候选来源和搜索建议行为。" title="地址栏候选">
        <SettingsRow
          title="搜索引擎"
          description="地址栏输入搜索词时使用的搜索引擎。"
          action={(
            <LimitSelect
              value={settings.defaultSearchProvider}
              disabled={saving}
              onChange={handleSearchProviderChange}
            >
              <option value="bing">Bing</option>
              <option value="google">Google</option>
            </LimitSelect>
          )}
        />
        <SettingsRow
          title="书签建议"
          description="输入地址或关键词时显示本地书签匹配项。"
          action={<Switch checked={settings.enableBookmarkSuggestions} disabled={saving} onChange={handleBookmarkSuggestionsChange} />}
        />
        <SettingsRow
          title="搜索建议"
          description="开启后通过 nodeServer 代理搜索服务商获取云端建议，默认关闭。"
          action={<Switch checked={settings.enableSearchSuggestions} disabled={saving} onChange={handleSearchSuggestionsChange} />}
        />
        <SettingsRow
          title="候选数量"
          description="控制地址栏最多展示的候选条数。"
          action={(
            <LimitSelect value={settings.suggestionLimit} disabled={saving} onChange={handleSuggestionLimitChange}>
              <option value={4}>4 条</option>
              <option value={6}>6 条</option>
              <option value={8}>8 条</option>
            </LimitSelect>
          )}
        />
      </SettingsCard>
    </SectionWrapper>
  );
});

OmniboxSettingsSection.displayName = 'OmniboxSettingsSection';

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

// info 候选数量选择框
const LimitSelect = styled.select`
  height: 34px;
  border: 1px solid ${Color.BorderColor};
  border-radius: 17px;
  padding: 0 12px;
  color: ${Color.BookmarkDrawerTextPrimary};
  background: ${Color.WhiteBg};
  outline: none;
`;

