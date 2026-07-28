// info 设置页面 - Tab 切换架构
// info 精灵球配置（AIKK）+ 链路追踪 + 联网搜索 + 编码 CLI + 文档处理 + 定时任务 + 快捷助手
import React, { useState, useCallback } from 'react';
import styled from 'styled-components';
import { Tabs, Switch, Tooltip, Spin } from 'antd';
import { QuestionCircleOutlined } from '@ant-design/icons';
import { Color } from '../../../../styles/Color';
import { FontSize } from '../../../../styles/FontSize';
import { FontWeight } from '../../../../styles/FontWeight';
import { useTraceSettings } from './hooks/useTraceSettings';
import { TraceDebugCard } from './components/TraceDebugCard';
import { AIKKSettings } from './components/AIKK/AIKKSettings';
import { WebSearchSettings } from './components/WebSearchSettings';
import { CodeCliSettings } from './components/CodeCliSettings';
import { FileProcessingTabContent } from './components/FileProcessingTabContent';
import { ScheduledTasksSettings } from './components/ScheduledTasksSettings';
import { QuickAssistantSettings } from './components/QuickAssistantSettings';
import { ShortcutSettings } from './components/ShortcutSettings';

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

const ToggleCard = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 16px 20px;
  margin-bottom: 12px;
  border-radius: 12px;
  border: 1px solid ${Color.BorderColorTwo};
  background: rgba(255, 255, 255, 0.5);
  flex-shrink: 0;
`;

const LeftSection = styled.div`
  display: flex;
  flex-direction: column;
  gap: 4px;
  flex: 1;
  overflow: hidden;
`;

const NameRow = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
`;

const FeatureName = styled.span`
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.Medium};
  color: ${Color.TextColor};
`;

const FeatureDesc = styled.span`
  font-size: ${FontSize.Small};
  color: ${Color.TextSecondary};
  line-height: 1.4;
`;

const InfoBanner = styled.div`
  margin-bottom: 12px;
  padding: 10px 16px;
  border-radius: 8px;
  background: rgba(33, 201, 144, 0.08);
  border: 1px solid ${Color.Success};
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: ${FontSize.Small};
  color: #1a7a5a;
  flex-shrink: 0;
`;

const LoadingWrapper = styled.div`
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
`;

/** 链路追踪设置内容组件 */
const TraceSettingsContent: React.FC = () => {
  const { isTraceEnabled, loading, toggleTrace } = useTraceSettings();

  const handleChange = useCallback(
    (checked: boolean) => toggleTrace(checked),
    [toggleTrace],
  );

  if (loading) {
    return (
      <LoadingWrapper>
        <Spin tip="加载中..." />
      </LoadingWrapper>
    );
  }

  return (
    <>
      <ToggleCard>
        <LeftSection>
          <NameRow>
            <FeatureName>OTel 链路追踪</FeatureName>
            <Tooltip title="开启后会记录 AI 请求的 span 数据用于性能分析和问题排查。切换即时生效（开启时初始化 tracer，关闭时 flush 并释放资源）。">
              <QuestionCircleOutlined
                style={{
                  fontSize: 13,
                  color: Color.TextDesc,
                  cursor: 'help',
                }}
              />
            </Tooltip>
          </NameRow>
          <FeatureDesc>
            开启后记录 AI 请求的 span 数据用于性能分析和问题排查（切换即时生效）
          </FeatureDesc>
        </LeftSection>
        <Switch
          checked={isTraceEnabled}
          onChange={handleChange}
          checkedChildren="启用"
          unCheckedChildren="禁用"
        />
      </ToggleCard>

      {isTraceEnabled ? (
        <>
          <InfoBanner>
            <span>✓</span>
            链路追踪已启用，AI 请求的 span 数据将写入本地 trace 存储。
          </InfoBanner>
          <TraceDebugCard />
        </>
      ) : (
        <InfoBanner
          style={{
            background: 'rgba(249, 96, 87, 0.06)',
            borderColor: Color.TextRed,
            color: '#a52828',
          }}
        >
          <span>○</span>
          链路追踪已禁用，AI 请求不会产生 span 数据（零开销）。
        </InfoBanner>
      )}
    </>
  );
};

/** 设置页面 Tab 配置 */
const SETTINGS_TABS = [
  {
    key: 'aikk',
    label: '精灵球配置',
    children: <AIKKSettings />,
  },
  {
    key: 'trace',
    label: '链路追踪',
    children: <TraceSettingsContent />,
  },
  {
    key: 'websearch',
    label: '联网搜索',
    children: <WebSearchSettings />,
  },
  {
    key: 'codecli',
    label: '编码 CLI',
    children: <CodeCliSettings />,
  },
  {
    key: 'fileprocessing',
    label: '文档处理',
    children: <FileProcessingTabContent />,
  },
  {
    key: 'scheduledtasks',
    label: '定时任务',
    children: <ScheduledTasksSettings />,
  },
  {
    key: 'quickassistant',
    label: '快捷助手',
    children: <QuickAssistantSettings />,
  },
  {
    key: 'shortcuts',
    label: '快捷键',
    children: <ShortcutSettings />,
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
            精灵球配置、链路追踪、联网搜索、编码
            CLI、文档处理、定时任务与快捷助手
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
