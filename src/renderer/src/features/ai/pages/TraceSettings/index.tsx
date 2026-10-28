// info 设置页面 - Tab 切换架构
// info 精灵球配置（AIKK）+ 联网搜索 + 文档处理
import React, { useState } from 'react';
import styled from 'styled-components';
import { Tabs } from 'antd';
import { Color } from '../../../../styles/Color';
import { FontSize } from '../../../../styles/FontSize';
import { FontWeight } from '../../../../styles/FontWeight';
import { AIKKSettings } from './components/AIKK/AIKKSettings';
import { WebSearchSettings } from './components/WebSearchSettings';
import { FileProcessingTabContent } from './components/FileProcessingTabContent';

const Wrapper = styled.div`
  display: flex;
  flex-direction: column;
  height: 100%;
  width: 100%;
  overflow: hidden;
`;

const Header = styled.div`
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  padding: 24px 32px 16px;
  flex-shrink: 0;
`;

const TitleSection = styled.div`
  display: flex;
  flex-direction: column;
  gap: 4px;
`;

const Title = styled.h1`
  font-size: ${FontSize.XXXXLarge};
  font-weight: ${FontWeight.Bold};
  color: ${Color.TextColor};
  margin: 0;
  line-height: 1.3;
`;

const Subtitle = styled.p`
  font-size: ${FontSize.Medium};
  color: ${Color.TextSecondary};
  margin: 0;
`;

const TabContent = styled.div`
  flex: 1;
  overflow-y: auto;
  padding: 0 32px 16px;
  min-height: 0;
`;

/** 设置页面 Tab 配置 */
const SETTINGS_TABS = [
  {
    key: 'aikk',
    label: '精灵球配置',
    children: <AIKKSettings />,
  },
  {
    key: 'websearch',
    label: '联网搜索',
    children: <WebSearchSettings />,
  },
  {
    key: 'fileprocessing',
    label: '文档处理',
    children: <FileProcessingTabContent />,
  },
] as const;

/** 设置页面主组件 */
export const TraceSettingsPage: React.FC = () => {
  /** 当前激活的 Tab */
  const [activeTab, setActiveTab] = useState<string>('aikk');

  return (
    <Wrapper>
      <Header>
        <TitleSection>
          <Title>设置</Title>
          <Subtitle>
            精灵球配置、联网搜索与文档处理
          </Subtitle>
        </TitleSection>
      </Header>

      <TabContent>
        <Tabs
          activeKey={activeTab}
          onChange={setActiveTab}
          items={SETTINGS_TABS.map((tab) => ({
            key: tab.key,
            label: tab.label,
            children: tab.children,
          }))}
          size="middle"
        />
      </TabContent>
    </Wrapper>
  );
};

export default TraceSettingsPage;
