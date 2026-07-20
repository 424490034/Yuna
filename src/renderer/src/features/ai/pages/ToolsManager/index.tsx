// info ToolsManager 页面 — 合并 Skills 和 MCP 管理
import React, { useState, useCallback, useEffect } from 'react';
import styled from 'styled-components';
import { Tabs, Typography, message } from 'antd';
import { SkillManagerPage } from '../SkillManager';
import { McpManagerPage } from '../McpManager';
import { FontSize } from '../../../../styles/FontSize';
import { GlassCard } from './components/GlassCard';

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
  flex-direction: column;
  padding: 24px 32px 16px;
  margin: 16px 32px 0;
  border-radius: 16px;
  flex-shrink: 0;
`;

// info Tabs 容器（玻璃态卡片包裹）
const TabsContainer = styled(GlassCard)`
  flex: 1;
  min-height: 0;
  overflow: hidden;
  margin: 12px 32px 16px;
  padding: 0 16px;
  border-radius: 16px;

  .ant-tabs {
    height: 100%;
  }

  .ant-tabs-content {
    height: 100%;
  }

  .ant-tabs-tabpane {
    height: 100%;
    overflow-y: auto;
  }
`;

// info 页面内容容器
const PageContent = styled.div`
  height: 100%;
  width: 100%;
`;

type TabKey = 'skills' | 'mcp';

export const ToolsManagerPage: React.FC = () => {
  const [activeTab, setActiveTab] = useState<TabKey>('skills');
  // info 协议安装预填充的 server 配置列表（由 mcp:// URL 触发）
  const [protocolServers, setProtocolServers] = useState<
    Array<Record<string, unknown>> | null
  >(null);

  const handleTabChange = useCallback((key: string) => {
    setActiveTab(key as TabKey);
  }, []);

  // info 监听 MCP 协议安装事件（由主进程 mcpProtocolHandler 推送）
  useEffect(() => {
    const unsubscribe = window.electron.ipcRenderer.on(
      'mcp:protocol-install',
      (servers: unknown) => {
        if (Array.isArray(servers) && servers.length > 0) {
          // info 切换到 MCP Tab
          setActiveTab('mcp');
          // info 设置预填充数据，触发 McpManager 打开导入弹窗
          setProtocolServers(
            servers as Array<Record<string, unknown>>,
          );
          message.info(
            `检测到 MCP 协议安装链接，共 ${servers.length} 个服务器`,
          );
        }
      },
    );

    return () => {
      if (typeof unsubscribe === 'function') {
        unsubscribe();
      }
    };
  }, []);

  // info McpManager 消费 protocolServers 后清除
  const handleProtocolConsumed = useCallback(() => {
    setProtocolServers(null);
  }, []);

  return (
    <Wrapper>
      {/* 页面头部 */}
      <Header disableHover>
        <Typography.Title level={4} style={{ margin: 0 }}>
          工具管理
        </Typography.Title>
        <Typography.Text
          type="secondary"
          style={{ fontSize: FontSize.Medium, marginTop: 4 }}
        >
          管理 Skills 技能和 MCP 服务器
        </Typography.Text>
      </Header>

      {/* Tab 切换 */}
      <TabsContainer disableHover>
        <Tabs
          activeKey={activeTab}
          onChange={handleTabChange}
          items={[
            {
              key: 'skills',
              label: 'Skills',
              children: (
                <PageContent>
                  <SkillManagerPage />
                </PageContent>
              ),
            },
            {
              key: 'mcp',
              label: 'MCP',
              children: (
                <PageContent>
                  <McpManagerPage
                    protocolServers={protocolServers}
                    onProtocolConsumed={handleProtocolConsumed}
                  />
                </PageContent>
              ),
            },
          ]}
        />
      </TabsContainer>
    </Wrapper>
  );
};

export default ToolsManagerPage;