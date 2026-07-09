import { memo, useCallback, useMemo, useState } from 'react';
import styled from 'styled-components';
import type { EdgeElectronSettingsDTO } from '../../../apis/edge/settings';
import { Color } from '../../../styles/Color';
import { FontSize } from '../../../styles/FontSize';
import { FontWeight } from '../../../styles/FontWeight';
import { FaviconSettingsSection } from './settings/FaviconSettingsSection';
import { HomePageSettingsSection } from './settings/HomePageSettingsSection';
import { OmniboxSettingsSection } from './settings/OmniboxSettingsSection';
import { PrivacySearchSettingsSection } from './settings/PrivacySearchSettingsSection';
import { SettingsSearchBar } from './settings/SettingsSearchBar';
import { SettingsSidebar } from './settings/SettingsSidebar';
import type { SettingsNavItem, SettingsSectionKey } from './settings/types';

// info Edge Electron设置页属性
interface ElectronSettingsPageProps {
  // info Edge Electron设置
  settings: EdgeElectronSettingsDTO;

  // info 保存中状态
  saving: boolean;

  // info 返回浏览器页
  onBack: () => void;

  // info 设置变更
  onSettingsChange: (data: Partial<EdgeElectronSettingsDTO>) => Promise<void>;
}

// info 设置导航项
const SETTINGS_NAV_ITEMS: SettingsNavItem[] = [
  { key: 'startup', label: '起始页面' },
  { key: 'search', label: '搜索引擎和地址栏' },
  { key: 'privacy', label: '隐私与安全' },
  { key: 'favicon', label: 'Favicon 缓存管理' },
];

// info Edge Electron 设置页
export const ElectronSettingsPage = memo<ElectronSettingsPageProps>(({
  settings,
  saving,
  onBack,
  onSettingsChange,
}) => {
  // info 当前激活设置分区
  const [activeSectionKey, setActiveSectionKey] = useState<SettingsSectionKey>('startup');

  // info 设置搜索关键词
  const [keyword, setKeyword] = useState('');

  // info 当前分区标题
  const activeSectionTitle = useMemo(() => {
    return SETTINGS_NAV_ITEMS.find((item) => item.key === activeSectionKey)?.label || '起始页面';
  }, [activeSectionKey]);

  // info 搜索关键词是否匹配起始页
  const showStartupSection = useMemo(() => {
    const normalizedKeyword = keyword.trim();

    if (!normalizedKeyword) {
      return activeSectionKey === 'startup';
    }

    return ['起始页面', '新标签', '主页', '默认地址'].some((item) => item.includes(normalizedKeyword));
  }, [activeSectionKey, keyword]);

  // info 搜索关键词是否匹配搜索设置
  const showSearchSection = useMemo(() => {
    const normalizedKeyword = keyword.trim();

    if (!normalizedKeyword) {
      return activeSectionKey === 'search';
    }

    return ['搜索', '地址栏', '候选', '书签', '历史', '标签页'].some((item) => item.includes(normalizedKeyword));
  }, [activeSectionKey, keyword]);

  // info 搜索关键词是否匹配隐私设置
  const showPrivacySection = useMemo(() => {
    const normalizedKeyword = keyword.trim();

    if (!normalizedKeyword) {
      return activeSectionKey === 'privacy';
    }

    return ['隐私', '安全', '搜索权限', '云内容', '搜索历史'].some((item) => item.includes(normalizedKeyword));
  }, [activeSectionKey, keyword]);

  // info 搜索关键词是否匹配 Favicon 缓存管理
  const showFaviconSection = useMemo(() => {
    const normalizedKeyword = keyword.trim();

    if (!normalizedKeyword) {
      return activeSectionKey === 'favicon';
    }

    return ['Favicon', 'favicon', '图标', '缓存', '清理', '批量重抓'].some((item) =>
      item.includes(normalizedKeyword),
    );
  }, [activeSectionKey, keyword]);

  // info 切换分区
  const handleActiveSectionChange = useCallback((key: SettingsSectionKey) => {
    setActiveSectionKey(key);
    setKeyword('');
  }, []);

  return (
    <SettingsWrapper>
      <SettingsSidebar
        items={SETTINGS_NAV_ITEMS}
        activeKey={activeSectionKey}
        onActiveKeyChange={handleActiveSectionChange}
      />
      <SettingsMain>
        <TopBar>
          <BackButton onClick={onBack} type="button">返回浏览器</BackButton>
          <SettingsSearchBar value={keyword} onChange={setKeyword} />
        </TopBar>
        <ContentScroll>
          <ContentInner>
            {keyword.trim() ? <SectionHint>搜索结果</SectionHint> : null}
            {!keyword.trim() ? <PageTitle>{activeSectionTitle}</PageTitle> : null}
            {showStartupSection ? (
              <HomePageSettingsSection
                settings={settings}
                saving={saving}
                onSettingsChange={onSettingsChange}
              />
            ) : null}
            {showSearchSection ? (
              <OmniboxSettingsSection
                settings={settings}
                saving={saving}
                onSettingsChange={onSettingsChange}
              />
            ) : null}
            {showPrivacySection ? (
              <PrivacySearchSettingsSection
                settings={settings}
                saving={saving}
                onSettingsChange={onSettingsChange}
              />
            ) : null}
            {showFaviconSection ? <FaviconSettingsSection /> : null}
          </ContentInner>
        </ContentScroll>
      </SettingsMain>
    </SettingsWrapper>
  );
});

ElectronSettingsPage.displayName = 'ElectronSettingsPage';

// info 设置页容器
const SettingsWrapper = styled.div`
  flex: 1;
  min-height: 0;
  display: flex;
  background: ${Color.BackgroundSecondary};
  color: ${Color.BookmarkDrawerTextPrimary};
`;

// info 设置主区域
const SettingsMain = styled.main`
  min-width: 0;
  flex: 1;
  display: flex;
  flex-direction: column;
  background: ${Color.WhiteBg};
`;

// info 顶部操作栏
const TopBar = styled.div`
  height: 72px;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 18px;
  padding: 0 32px;
  border-bottom: 1px solid ${Color.BorderColor};
  background: ${Color.WhiteBg};
`;

// info 返回按钮
const BackButton = styled.button`
  height: 34px;
  border: 1px solid ${Color.BorderColor};
  border-radius: 17px;
  padding: 0 14px;
  color: ${Color.BookmarkDrawerTextPrimary};
  background: ${Color.WhiteBg};
  cursor: pointer;
  font-size: ${FontSize.Small};

  &:hover {
    background: ${Color.BookmarkDrawerHoverBackground};
  }
`;

// info 内容滚动区
const ContentScroll = styled.div`
  flex: 1;
  min-height: 0;
  overflow: auto;
`;

// info 内容主体
const ContentInner = styled.div`
  width: min(720px, calc(100% - 64px));
  display: flex;
  flex-direction: column;
  gap: 16px;
  margin: 0 auto;
  padding: 32px 0 56px;
`;

// info 页面标题
const PageTitle = styled.h1`
  margin: 0 0 4px;
  color: ${Color.BookmarkDrawerTextPrimary};
  font-size: ${FontSize.XXXLarge};
  font-weight: ${FontWeight.Regular};
`;

// info 搜索结果提示
const SectionHint = styled.div`
  color: ${Color.BookmarkDrawerTextSecondary};
  font-size: ${FontSize.Small};
`;
