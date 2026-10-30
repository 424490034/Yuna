// info Skills 管理器主页面
// info 包含继承开关、市场浏览和已安装管理两个子视图
import React, { useState, useCallback, useMemo } from 'react';
import styled from 'styled-components';
import { Button, Switch, Tooltip, message } from 'antd';
import { PlusOutlined } from '@ant-design/icons';
import { Color } from '../../../../styles/Color';
import { FontSize } from '../../../../styles/FontSize';
import { FontWeight } from '../../../../styles/FontWeight';
import { SkillMarketView } from './components/SkillMarketView';
import { SkillInstalledView } from './components/SkillInstalledView';
import { InstallFromUrlModal } from './components/InstallFromUrlModal';
import { SystemSkillDialog } from './components/SystemSkillDialog';
import { useSkillMarket } from './hooks/useSkillMarket';
import { useInstalledSkills } from './hooks/useInstalledSkills';
import { GlassCard } from '../../components/GlassCard';
import type { SkillViewTab } from './types';

// info 主容器
const Wrapper = styled.div`
  display: flex;
  flex-direction: column;
  height: 100%;
  width: 100%;
  position: relative;
  z-index: 5;
  overflow: hidden;
`;

// info 页面头部（玻璃态卡片包裹）
const Header = styled(GlassCard)`
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 16px 32px;
  margin: 16px 32px 0;
  border-radius: 16px;
  flex-shrink: 0;
`;

// info 标题区
const TitleSection = styled.div`
  display: flex;
  flex-direction: column;
  gap: 4px;
`;

// info 主标题
const Title = styled.h1`
  font-size: ${FontSize.XXXXLarge};
  font-weight: ${FontWeight.Bold};
  color: ${Color.TextColor};
  margin: 0;
  line-height: 1.3;
`;

// info 副标题
const Subtitle = styled.p`
  font-size: ${FontSize.Medium};
  color: ${Color.TextSecondary};
  margin: 0;
`;

// info 操作区
const Actions = styled.div`
  display: flex;
  align-items: center;
  gap: 10px;
`;

// info 继承开关控制区（Header 右侧）
const InheritControl = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
`;

// info 继承状态文本
const InheritStatus = styled.span`
  font-size: ${FontSize.Small};
  color: ${Color.TextSecondary};
`;

// info 内部 Tab 切换栏（玻璃态卡片包裹）
const TabBar = styled(GlassCard)`
  display: flex;
  align-items: center;
  gap: 0;
  padding: 0 32px;
  margin: 12px 32px 0;
  border-bottom: 1px solid ${Color.BorderColor};
  border-radius: 16px 16px 0 0;
  flex-shrink: 0;
`;

// info 单个 Tab
const TabItem = styled.button<{ $active: boolean }>`
  padding: 10px 20px;
  font-size: ${FontSize.Large};
  font-weight: ${(props) =>
    props.$active ? FontWeight.Medium : FontWeight.Regular};
  color: ${(props) => (props.$active ? Color.Primary : Color.TextSecondary)};
  background: none;
  border: none;
  border-bottom: 2px solid
    ${(props) => (props.$active ? Color.Primary : 'transparent')};
  cursor: pointer;
  transition: all 0.2s ease;
  margin-bottom: -1px;

  &:hover {
    color: ${Color.Primary};
  }
`;

// info 内容区域
const ContentArea = styled.div`
  flex: 1;
  overflow-y: auto;
  min-height: 0;
`;

// info Skills 管理器主页面组件
export const SkillManagerPage: React.FC = () => {
  // info 当前视图 Tab
  const [activeTab, setActiveTab] = useState<SkillViewTab>('installed');

  // info 从 URL 安装弹窗状态
  const [installUrlModalOpen, setInstallUrlModalOpen] = useState(false);

  // info 系统技能发现弹窗状态
  const [systemSkillDialogOpen, setSystemSkillDialogOpen] = useState(false);

  // info 继承开关 loading 状态
  const [inheritLoading, setInheritLoading] = useState(false);

  // info 已安装数据 Hook（列表仍宿主旧源 /skill-manager/list）
  const installedHook = useInstalledSkills();

  // info 市场数据 Hook（搜索/安装走 yuna 通道，安装成功后刷新旧源列表）
  const marketHook = useSkillMarket({ onInstalled: installedHook.refresh });

  // info 已安装 slug 集合（用于市场卡片安装态）
  const installedSlugs = useMemo(
    () => installedHook.allSkills.map((skill) => skill.slug),
    [installedHook.allSkills],
  );

  // info 切换 Tab
  const handleTabChange = useCallback((tab: SkillViewTab) => {
    setActiveTab(tab);
  }, []);

  // info 打开从 URL 安装弹窗
  const handleOpenInstallUrl = useCallback(() => {
    setInstallUrlModalOpen(true);
  }, []);

  // info 关闭从 URL 安装弹窗
  const handleCloseInstallUrl = useCallback(() => {
    setInstallUrlModalOpen(false);
  }, []);

  // info 打开系统技能发现弹窗
  const handleOpenSystemSkill = useCallback(() => {
    setSystemSkillDialogOpen(true);
  }, []);

  // info 关闭系统技能发现弹窗
  const handleCloseSystemSkill = useCallback(() => {
    setSystemSkillDialogOpen(false);
  }, []);

  // info 切换继承开关
  const handleToggleInherit = useCallback(
    async (checked: boolean) => {
      setInheritLoading(true);
      try {
        await installedHook.toggleInherit(checked);
        message.success(
          checked
            ? '已启用 OpenClaw 内置 Skills'
            : '已关闭 OpenClaw 内置 Skills',
        );
      } catch {
        message.error('操作失败');
      } finally {
        setInheritLoading(false);
      }
    },
    [installedHook],
  );

  return (
    <Wrapper>
      {/* 页面头部 */}
      <Header disableHover>
        <TitleSection>
          <Title>Skills</Title>
          <Subtitle>发现和安装 AI 能力扩展</Subtitle>
        </TitleSection>
        <Actions>
          <Tooltip title="关闭后将不再加载 OpenClaw 内置 skills，仅显示自定义安装的 skills">
            <InheritControl>
              <InheritStatus>
                {installedHook.inheritOpenclaw
                  ? '已继承内置技能'
                  : '未继承内置技能'}
              </InheritStatus>
              <Switch
                checked={installedHook.inheritOpenclaw}
                onChange={handleToggleInherit}
                loading={inheritLoading}
              />
            </InheritControl>
          </Tooltip>
          <Button
            icon={<PlusOutlined />}
            onClick={handleOpenInstallUrl}
            type="default"
          >
            从 URL 安装
          </Button>
          <Button
            onClick={handleOpenSystemSkill}
            type="default"
          >
            系统技能
          </Button>
        </Actions>
      </Header>

      {/* 内部 Tab 切换 */}
      <TabBar disableHover>
        <TabItem
          $active={activeTab === 'installed'}
          onClick={() => handleTabChange('installed')}
        >
          我的 Skills
        </TabItem>
        <TabItem
          $active={activeTab === 'market'}
          onClick={() => handleTabChange('market')}
        >
          发现
        </TabItem>
      </TabBar>

      {/* 内容区域 */}
      <ContentArea>
        {activeTab === 'market' ? (
          <SkillMarketView
            skills={marketHook.skills}
            searchKeyword={marketHook.searchKeyword}
            onSearchChange={marketHook.setSearchKeyword}
            loading={marketHook.loading}
            error={marketHook.error}
            onSearch={marketHook.doSearch}
            installedSlugs={installedSlugs}
            installingKey={marketHook.installingKey}
            onInstall={marketHook.installSkill}
          />
        ) : (
          <SkillInstalledView
            inheritOpenclaw={installedHook.inheritOpenclaw}
            bundledSkills={installedHook.bundledSkills}
            customSkills={installedHook.customSkills}
            filteredCustomSkills={installedHook.filteredCustomSkills}
            selectedFilter={installedHook.selectedFilter}
            onFilterChange={installedHook.setSelectedFilter}
            loading={installedHook.loading}
            error={installedHook.error}
            onRefresh={installedHook.refresh}
            onEnable={installedHook.enableSkill}
            onDisable={installedHook.disableSkill}
          />
        )}
      </ContentArea>

      {/* 从 URL 安装弹窗 */}
      <InstallFromUrlModal
        open={installUrlModalOpen}
        onClose={handleCloseInstallUrl}
        onInstalled={installedHook.refresh}
      />

      {/* 系统技能发现弹窗 */}
      <SystemSkillDialog
        open={systemSkillDialogOpen}
        onClose={handleCloseSystemSkill}
        onImported={installedHook.refresh}
      />
    </Wrapper>
  );
};

export default SkillManagerPage;
