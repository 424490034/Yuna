// info 智能体管理页 — Tabs 布局：用户 Agent（CRUD）+ 内置 Agent（启用/禁用/查看）
import React, { useState, useCallback, useMemo } from 'react';
import type { ReactNode } from 'react';
import styled from 'styled-components';
import { Button, Empty, message, Tabs, Input, Spin } from 'antd';
import { PlusOutlined, ReloadOutlined } from '@ant-design/icons';
import { Color } from '../../../../styles/Color';
import { FontSize } from '../../../../styles/FontSize';
import { FontWeight } from '../../../../styles/FontWeight';
import { useFeatureAgentList } from '../../../../apis/aiRuntime/subagent';
import type {
  CreateCustomSubagentParams,
} from '../../../../../../main/utils/aiRuntime/agents/subagents/types';
import { useYunaAgentConfigSource } from './hooks/useYunaAgentConfigSource';
import type { YunaAgentConfig } from './utils/yunaAgentConfigAdapter';
import { BuiltinAgentCard } from './components/BuiltinAgentCard';
import { CustomAgentCard } from './components/CustomAgentCard';
import { FeatureAgentCard } from './components/FeatureAgentCard';
import { AgentFormModal } from './components/AgentFormModal';
import { AgentDetailDrawer } from './components/AgentDetailDrawer';
import { AgentChatContent } from './components/AgentChatContent';
import { GlassCard } from '../../components/GlassCard';
import { AnimatedList } from '../../components/AnimatedList';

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
  margin: 16px 32px 12px;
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

// info 搜索框
const StyledSearch = styled(Input.Search)`
  max-width: 360px;
  margin: 0 32px 12px;
  flex-shrink: 0;
`;

// info Tabs 容器 — 确保内容区域可滚动
const TabsWrapper = styled.div`
  padding: 0 32px;
  flex: 1;
  min-height: 0;
  overflow: hidden;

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

// info 卡片列表容器
const CardList = styled.div`
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding-bottom: 24px;
`;

// info 空状态容器
const EmptyWrapper = styled.div`
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 60px 32px;
  flex: 1;
`;

// info 内置 Agent 提示
const BuiltinHint = styled.p`
  font-size: ${FontSize.XSmall};
  color: ${Color.TextSecondary};
  margin: 0 0 12px;
`;

// info 列表加载态容器
const ListLoading = styled.div`
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 60px 32px;
`;

// info 列表失败态容器
const ListError = styled.div`
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
  padding: 60px 32px;
  color: ${Color.TextSecondary};
  font-size: ${FontSize.Medium};
`;

// info yuna 空配置提示（旧 SubagentRegistry 数据不会自动迁移）
const LegacyEmptyHint = styled.div`
  margin: 0 32px 12px;
  padding: 10px 14px;
  border: 1px solid ${Color.BorderColorTwo};
  border-radius: 8px;
  font-size: ${FontSize.XSmall};
  color: ${Color.TextSecondary};
  background: ${Color.Background};
`;

// info 列表加载/失败统一门面：加载中不渲染空态，失败给出重试入口
function renderAgentsFrame(params: {
  loading: boolean;
  error: unknown;
  onRetry: () => void;
  children: ReactNode;
}): ReactNode {
  if (params.loading) {
    return (
      <ListLoading data-testid="agent-list-loading">
        <Spin />
      </ListLoading>
    );
  }
  if (params.error) {
    return (
      <ListError role="alert">
        <span>Agent 列表加载失败</span>
        <Button size="small" onClick={params.onRetry}>重试</Button>
      </ListError>
    );
  }
  return params.children;
}

// info 编辑模式
type AgentEditMode =
  | { type: 'closed' }
  | { type: 'add' }
  | { type: 'edit'; agent: YunaAgentConfig };

// info 智能体管理页组件
export const AgentManagerPage: React.FC = () => {
  // info yuna 子智能体数据源（settings.agent.subagents 唯一源）
  const yunaSource = useYunaAgentConfigSource();
  const [featureResult, featureRefresh] = useFeatureAgentList();

  // info 编辑/新增弹窗状态
  const [editMode, setEditMode] = useState<AgentEditMode>({ type: 'closed' });
  // info 详情抽屉状态
  const [detailAgent, setDetailAgent] = useState<YunaAgentConfig | null>(null);
  // info 搜索关键词
  const [searchKeyword, setSearchKeyword] = useState('');
  // info 当前激活 Tab
  const [activeTab, setActiveTab] = useState('user');
  // info 聊天 Agent 状态（null 表示显示列表视图）
  const [chatAgent, setChatAgent] = useState<YunaAgentConfig | null>(null);

  // info 列表数据
  const agents = yunaSource.agents;
  const loading = yunaSource.loading;
  // info 用户 Agent 列表加载失败原因
  const listError = yunaSource.error;

  // info 主 Agent 列表数据
  const featureData = featureResult?.data;
  const featureAgents = useMemo(() => featureData?.agents ?? [], [featureData]);
  const featureLoading = !featureResult || (featureResult.loading ?? false);
  // info 主 Agent 列表加载失败原因
  const featureError = featureResult?.error ?? null;

  // info 搜索过滤
  const filteredAgents = useMemo(() => {
    const keyword = searchKeyword.trim().toLowerCase();
    if (!keyword) return agents;
    return agents.filter(
      (a) =>
        a.name.toLowerCase().includes(keyword) ||
        a.id.toLowerCase().includes(keyword),
    );
  }, [agents, searchKeyword]);

  // info 按 source 区分内置和用户
  const builtinAgents = useMemo(
    () => filteredAgents.filter((a) => a.source === 'builtin'),
    [filteredAgents],
  );
  const customAgents = useMemo(
    () => filteredAgents.filter((a) => a.source === 'custom'),
    [filteredAgents],
  );

  // info 刷新列表
  const handleRefresh = useCallback(() => {
    void yunaSource.refresh();
  }, [yunaSource]);

  // info 打开新增弹窗
  const handleAdd = useCallback(() => {
    setEditMode({ type: 'add' });
  }, []);

  // info 查看详情
  const handleShowDetail = useCallback((agent: YunaAgentConfig) => {
    setDetailAgent(agent);
  }, []);

  // info 打开编辑弹窗
  const handleEdit = useCallback((agent: YunaAgentConfig) => {
    setEditMode({ type: 'edit', agent });
  }, []);

  // info 关闭弹窗
  const handleCloseModal = useCallback(() => {
    setEditMode({ type: 'closed' });
  }, []);

  // info 提交表单（内置/自定义统一写回 yuna settings.agent.subagents）
  const handleSubmit = useCallback(
    async (values: CreateCustomSubagentParams, agentId?: string) => {
      if (agentId) {
        await yunaSource.updateAgent(agentId, values);
        message.success('更新成功');
      } else {
        await yunaSource.createAgent(values);
        message.success('添加成功');
      }
      setEditMode({ type: 'closed' });
    },
    [yunaSource],
  );

  // info 删除 Agent：失败给出可见提示，不向卡片抛未处理拒绝
  const handleDelete = useCallback(
    async (agentId: string) => {
      try {
        await yunaSource.removeAgent(agentId);
        message.success('已删除');
      } catch (err) {
        message.error(`删除失败：${err instanceof Error ? err.message : '未知错误'}`);
      }
    },
    [yunaSource],
  );

  // info 内置启停：直接写 yuna enabled
  const handleToggleEnabled = useCallback(
    async (agentId: string, enabled: boolean) => {
      try {
        await yunaSource.setEnabled(agentId, enabled);
        message.success(enabled ? '已启用' : '已停用');
      } catch (err) {
        message.error(`操作失败：${err instanceof Error ? err.message : '未知错误'}`);
      }
    },
    [yunaSource],
  );

  // info 打开聊天
  const handleChat = useCallback((agent: YunaAgentConfig) => {
    setChatAgent(agent);
  }, []);

  // info 从聊天返回列表
  const handleBackFromChat = useCallback(() => {
    setChatAgent(null);
  }, []);

  // info 根据当前激活 Tab 显示不同的 tabBarExtraContent
  const tabBarExtra = useMemo(() => {
    if (activeTab === 'user') {
      return (
        <Button type="primary" icon={<PlusOutlined />} onClick={handleAdd}>
          添加
        </Button>
      );
    }
    return null;
  }, [activeTab, handleAdd]);

  return (
    <Wrapper>
      {/* 聊天视图 */}
      {chatAgent ? (
        <AgentChatContent
          agentId={chatAgent.id}
          agentName={chatAgent.name}
          onBack={handleBackFromChat}
        />
      ) : (
        <>
          {/* 页面头部 */}
          <Header disableHover>
            <TitleSection>
              <Title>智能体</Title>
              <Subtitle>
                管理智能体 — 主 Agent（只读展示）和子智能体（可被 spawn_subagent 调用）
              </Subtitle>
            </TitleSection>
            <Actions>
              <Button
                icon={<ReloadOutlined spin={loading} />}
                onClick={handleRefresh}
              >
                刷新
              </Button>
            </Actions>
          </Header>

          <StyledSearch
            allowClear
            placeholder="搜索 Agent 名称或 ID..."
            value={searchKeyword}
            onChange={(e) => setSearchKeyword(e.target.value)}
            onSearch={(val) => setSearchKeyword(val)}
          />

          {yunaSource.legacyEmpty && (
            <LegacyEmptyHint data-testid="yuna-subagents-empty-hint">
              yuna 设置中暂无子智能体。旧版子智能体数据不会自动迁移，请在此重新创建。
            </LegacyEmptyHint>
          )}

          <TabsWrapper>
            <Tabs
              activeKey={activeTab}
              onChange={setActiveTab}
              tabBarExtraContent={tabBarExtra}
              items={[
                {
                  key: 'feature',
                  label: `主 Agent (${featureAgents.length})`,
                  children: renderAgentsFrame({
                    loading: featureLoading,
                    error: featureError,
                    onRetry: () => {
                      void featureRefresh();
                    },
                    children:
                      featureAgents.length === 0 ? (
                        <EmptyWrapper>
                          <Empty description="暂无主 Agent 数据" />
                        </EmptyWrapper>
                      ) : (
                        <CardList>
                          <AnimatedList
                            items={featureAgents}
                            keyExtractor={(item) => item.id}
                            renderItem={(agent) => (
                              <FeatureAgentCard agent={agent} />
                            )}
                          />
                        </CardList>
                      ),
                  }),
                },
                {
                  key: 'user',
                  label: `用户 Agent (${customAgents.length})`,
                  children: renderAgentsFrame({
                    loading,
                    error: listError,
                    onRetry: handleRefresh,
                    children:
                      customAgents.length === 0 ? (
                        <EmptyWrapper>
                          <Empty description="暂无用户 Agent，点击「添加」创建" />
                        </EmptyWrapper>
                      ) : (
                        <CardList>
                          <AnimatedList
                            items={customAgents}
                            keyExtractor={(item) => item.id}
                            renderItem={(agent) => (
                              <CustomAgentCard
                                agent={agent}
                                onEdit={handleEdit}
                                onDelete={handleDelete}
                                onShowDetail={handleShowDetail}
                                onChat={handleChat}
                              />
                            )}
                          />
                        </CardList>
                      ),
                  }),
                },
                {
                  key: 'builtin',
                  label: `内置 Agent (${builtinAgents.length})`,
                  children: renderAgentsFrame({
                    loading,
                    error: listError,
                    onRetry: handleRefresh,
                    children:
                      builtinAgents.length === 0 ? (
                        <EmptyWrapper>
                          <Empty description="暂无内置 Agent" />
                        </EmptyWrapper>
                      ) : (
                        <>
                          <BuiltinHint>支持编辑但不可删除</BuiltinHint>
                          <CardList>
                            <AnimatedList
                              items={builtinAgents}
                              keyExtractor={(item) => item.id}
                              renderItem={(agent) => (
                                <BuiltinAgentCard
                                  agent={agent}
                                  onEdit={handleEdit}
                                  onShowDetail={handleShowDetail}
                                  onChat={handleChat}
                                  onToggleEnabled={handleToggleEnabled}
                                />
                              )}
                            />
                          </CardList>
                        </>
                      ),
                  }),
                },
              ]}
            />
          </TabsWrapper>
        </>
      )}

      {editMode.type !== 'closed' && (
        <AgentFormModal
          open={true}
          editAgent={editMode.type === 'edit' ? editMode.agent : undefined}
          onClose={handleCloseModal}
          onSubmit={handleSubmit}
        />
      )}

      {/* 详情抽屉 */}
      <AgentDetailDrawer
        agent={detailAgent}
        open={!!detailAgent}
        onClose={() => setDetailAgent(null)}
      />
    </Wrapper>
  );
};

export default AgentManagerPage;
