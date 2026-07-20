// info Skills 管理器主页面
// info 包含继承开关、市场浏览和已安装管理两个子视图
import React, { useState, useCallback } from 'react';
import styled from 'styled-components';
import { Button, Switch, Tooltip, message } from 'antd';
import { PlusOutlined, QuestionCircleOutlined } from '@ant-design/icons';
import { Color } from '../../../../styles/Color';
import { FontSize } from '../../../../styles/FontSize';
import { FontWeight } from '../../../../styles/FontWeight';
import { SkillMarketView } from './components/SkillMarketView';
import { SkillInstalledView } from './components/SkillInstalledView';
import { InstallFromUrlModal } from './components/InstallFromUrlModal';
import { useSkillMarket } from './hooks/useSkillMarket';
import { useInstalledSkills } from './hooks/useInstalledSkills';
import { GlassCard } from '../ToolsManager/components/GlassCard';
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
  align-items: flex-start;
  justify-content: space-between;
  padding: 24px 32px 16px;
  margin: 0 32px;
  margin-top: 16px;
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

// info 继承开关卡片（玻璃态卡片包裹）
const InheritCard = styled(GlassCard)`
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 32px;
  margin: 12px 32px 0;
  border-radius: 12px;
  flex-shrink: 0;
`;

// info 继承开关左侧信息
const InheritInfo = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
`;

// info 继承开关标签
const InheritLabel = styled.span`
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.Medium};
  color: ${Color.TextColor};
`;

// info 继承开关描述
const InheritDesc = styled.span`
  font-size: ${FontSize.XSmall};
  color: ${Color.TextDesc};
  margin-left: 4px;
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
  color: ${(props) =>
    props.$active ? Color.Primary : Color.TextSecondary};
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

  // info 继承开关 loading 状态
  const [inheritLoading, setInheritLoading] = useState(false);

  // info 市场数据 Hook
  const marketHook = useSkillMarket();

  // info 已安装数据 Hook
  const installedHook = useInstalledSkills();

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

  // info 切换继承开关
  const handleToggleInherit = useCallback(
    async (checked: boolean) => {
      setInheritLoading(true);
      try {
        await installedHook.toggleInherit(checked);
        message.success(checked ? '已启用 OpenClaw 内置 Skills' : '已关闭 OpenClaw 内置 Skills');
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
          <Button
            icon={<PlusOutlined />}
            onClick={handleOpenInstallUrl}
            type="default"
          >
            从 URL 安装
          </Button>
        </Actions>
      </Header>

      {/* 继承开关 */}
      <InheritCard disableHover>
        <InheritInfo>
          <InheritLabel>
            🔗 继承 OpenClaw 内置 Skills
            <Tooltip title="关闭后将不再加载 OpenClaw 内置 skills，仅显示自定义安装的 skills">
              <QuestionCircleOutlined
                style={{ marginLeft: 6, fontSize: 14, color: Color.TextDesc, cursor: 'help' }}
              />
            </Tooltip>
          </InheritLabel>
          <InheritDesc>
            {installedHook.inheritOpenclaw
              ? '当前正在使用内置 + 自定义 Skills'
              : '仅使用自定义 Skills，内置 Skills 已暂停'}
          </InheritDesc>
        </InheritInfo>
        <Switch
          checked={installedHook.inheritOpenclaw}
          onChange={handleToggleInherit}
          loading={inheritLoading}
        />
      </InheritCard>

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
    </Wrapper>
  );
};

export default SkillManagerPage;
