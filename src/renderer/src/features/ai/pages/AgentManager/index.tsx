// info 智能体管理页 — Tabs 布局：用户 Agent（CRUD）+ 内置 Agent（启用/禁用/查看）
import React, { useState, useCallback, useMemo } from 'react';
import styled from 'styled-components';
import { Button, Empty, message, Tabs, Input } from 'antd';
import { PlusOutlined, ReloadOutlined } from '@ant-design/icons';
import { Color } from '../../../../styles/Color';
import { FontSize } from '../../../../styles/FontSize';
import { FontWeight } from '../../../../styles/FontWeight';
import { useSubagentList, useSubagentCreate, useSubagentUpdate, useSubagentUpdateBuiltin, useSubagentRemove } from '../../../../apis/aiRuntime/subagent';
import type { SubagentConfig, AgentConfig, CreateCustomSubagentParams, UpdateCustomSubagentParams } from '../../../../../../main/utils/aiRuntime/agents/subagents/types';
import { BuiltinAgentCard } from './components/BuiltinAgentCard';
import { CustomAgentCard } from './components/CustomAgentCard';
import { AgentFormModal } from './components/AgentFormModal';
import { AgentDetailDrawer } from './components/AgentDetailDrawer';

const Wrapper = styled.div`
  display: flex;
  flex-direction: column;
  height: 100%;
  width: 100%;
  position: relative;
  z-index: 5;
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

const Actions = styled.div`
  display: flex;
  align-items: center;
  gap: 10px;
`;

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

const CardList = styled.div`
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding-bottom: 24px;
`;

const EmptyWrapper = styled.div`
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 60px 32px;
  flex: 1;
`;

const BuiltinHint = styled.p`
  font-size: ${FontSize.XSmall};
  color: ${Color.TextSecondary};
  margin: 0 0 12px;
`;

// info 编辑模式
type AgentEditMode =
  | { type: 'closed' }
  | { type: 'add' }
  | { type: 'edit'; agent: SubagentConfig };

export const AgentManagerPage: React.FC = () => {
  const [listResult, listRefresh] = useSubagentList();
  const [, createAgent] = useSubagentCreate();
  const [, updateAgent] = useSubagentUpdate();
  const updateBuiltinAgent = useSubagentUpdateBuiltin();
  const [, removeAgent] = useSubagentRemove();
  const [editMode, setEditMode] = useState<AgentEditMode>({ type: 'closed' });
  const [detailAgent, setDetailAgent] = useState<SubagentConfig | null>(null);
  const [searchKeyword, setSearchKeyword] = useState('');
  const [activeTab, setActiveTab] = useState('user');

  const data = listResult?.data;
  const agents = useMemo(() => data?.agents ?? [], [data]);
  const loading = !listResult || (listResult.loading ?? false);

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
  const builtinAgents = useMemo(() => filteredAgents.filter((a) => a.source === 'builtin'), [filteredAgents]);
  const customAgents = useMemo(() => filteredAgents.filter((a) => a.source === 'custom'), [filteredAgents]);

  const handleRefresh = useCallback(() => { listRefresh(); }, [listRefresh]);

  const handleAdd = useCallback(() => { setEditMode({ type: 'add' }); }, []);

  const handleShowDetail = useCallback((agent: SubagentConfig) => {
    setDetailAgent(agent);
  }, []);

  const handleEdit = useCallback((agent: SubagentConfig) => {
    setEditMode({ type: 'edit', agent });
  }, []);

  const handleCloseModal = useCallback(() => { setEditMode({ type: 'closed' }); }, []);

  const handleSubmit = useCallback(async (values: CreateCustomSubagentParams, agentId?: string) => {
    if (agentId) {
      // info 内置 Agent 使用专用更新端点
      if (agentId.startsWith('builtin:')) {
        await updateBuiltinAgent(agentId, values as unknown as Partial<AgentConfig>);
      } else {
        await updateAgent({ data: { agentId, patch: values as unknown as UpdateCustomSubagentParams['patch'] } });
      }
      message.success('更新成功');
    } else {
      await createAgent({ data: values });
      message.success('添加成功');
    }
    listRefresh();
    setEditMode({ type: 'closed' });
  }, [createAgent, updateAgent, updateBuiltinAgent, listRefresh]);

  const handleDelete = useCallback(async (agentId: string) => {
    await removeAgent({ data: { agentId } });
    message.success('已删除');
    listRefresh();
  }, [removeAgent, listRefresh]);

  // info 根据当前激活 Tab 显示不同的 tabBarExtraContent
  const tabBarExtra = useMemo(() => {
    if (activeTab === 'user') {
      return <Button type="primary" icon={<PlusOutlined />} onClick={handleAdd}>添加</Button>;
    }
    return null;
  }, [activeTab, handleAdd]);

  // info 渲染 Agent 列表
  const renderAgentList = useCallback((agentList: SubagentConfig[], isBuiltin: boolean) => {
    if (agentList.length === 0) {
      return (
        <EmptyWrapper>
          <Empty description={isBuiltin ? '暂无内置 Agent' : '暂无用户 Agent，点击「添加」创建'} />
        </EmptyWrapper>
      );
    }
    return (
      <>
        {isBuiltin && <BuiltinHint>支持编辑但不可删除</BuiltinHint>}
        <CardList>
          {agentList.map((agent) =>
            isBuiltin ? (
              <BuiltinAgentCard
                key={agent.id}
                agent={agent}
                onEdit={handleEdit}
                onShowDetail={handleShowDetail}
              />
            ) : (
              <CustomAgentCard
                key={agent.id}
                agent={agent}
                onEdit={handleEdit}
                onDelete={handleDelete}
                onShowDetail={handleShowDetail}
              />
            ),
          )}
        </CardList>
      </>
    );
  }, [handleShowDetail, handleEdit, handleDelete]);

  return (
    <Wrapper>
      <Header>
        <TitleSection>
          <Title>智能体</Title>
          <Subtitle>管理子智能体，主 Agent 可通过 spawn_subagent 工具调用</Subtitle>
        </TitleSection>
        <Actions>
          <Button icon={<ReloadOutlined spin={loading} />} onClick={handleRefresh}>刷新</Button>
        </Actions>
      </Header>

      <StyledSearch
        allowClear
        placeholder="搜索 Agent 名称或 ID..."
        value={searchKeyword}
        onChange={(e) => setSearchKeyword(e.target.value)}
        onSearch={(val) => setSearchKeyword(val)}
      />

      <TabsWrapper>
        <Tabs
          activeKey={activeTab}
          onChange={setActiveTab}
          tabBarExtraContent={tabBarExtra}
          items={[
            {
              key: 'user',
              label: `用户 Agent (${customAgents.length})`,
              children: renderAgentList(customAgents, false),
            },
            {
              key: 'builtin',
              label: `内置 Agent (${builtinAgents.length})`,
              children: renderAgentList(builtinAgents, true),
            },
          ]}
        />
      </TabsWrapper>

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