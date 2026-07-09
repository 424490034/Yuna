// info 智能体管理页 — 预置子智能体（启用/禁用 + 查看）+ 用户自定义子智能体（CRUD）
import React, { useState, useCallback, useMemo } from 'react';
import styled from 'styled-components';
import { Button, Empty, message } from 'antd';
import { PlusOutlined, ReloadOutlined } from '@ant-design/icons';
import { Color } from '../../../../styles/Color';
import { FontSize } from '../../../../styles/FontSize';
import { FontWeight } from '../../../../styles/FontWeight';
import { useSubagentList, useSubagentCreate, useSubagentUpdate, useSubagentRemove, useSubagentToggleBuiltin } from '../../../../apis/aiRuntime/subagent';
import type { SubagentConfig, CreateCustomSubagentParams, UpdateCustomSubagentParams } from '../../../../../../main/utils/aiRuntime/agents/subagents/types';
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

const SectionTitle = styled.h2`
  font-size: ${FontSize.Large};
  font-weight: ${FontWeight.Bold};
  color: ${Color.TextColor};
  margin: 16px 32px 8px;
  flex-shrink: 0;
`;

const CardList = styled.div`
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 8px 32px 24px;
`;

// info 整体滚动容器（Header 以下统一滚动）
const ScrollContent = styled.div`
  flex: 1;
  overflow-y: auto;
  min-height: 0;
`;

const EmptyWrapper = styled.div`
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 60px 32px;
  flex: 1;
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
  const [, removeAgent] = useSubagentRemove();
  const [, toggleBuiltin] = useSubagentToggleBuiltin();

  const [editMode, setEditMode] = useState<AgentEditMode>({ type: 'closed' });
  const [detailAgent, setDetailAgent] = useState<SubagentConfig | null>(null);

  const data = listResult?.data;
  const agents = useMemo(() => data?.agents ?? [], [data]);
  const builtinStates = useMemo(() => data?.builtinStates ?? {}, [data]);
  const loading = !listResult || (listResult.loading ?? false);

  // info 过滤预置和自定义
  const builtinAgents = useMemo(() => agents.filter((a) => a.source === 'builtin'), [agents]);
  const customAgents = useMemo(() => agents.filter((a) => a.source === 'custom'), [agents]);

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
      await updateAgent({ data: { agentId, patch: values as unknown as UpdateCustomSubagentParams['patch'] } });
      message.success('更新成功');
    } else {
      await createAgent({ data: values });
      message.success('添加成功');
    }
    listRefresh();
    setEditMode({ type: 'closed' });
  }, [createAgent, updateAgent, listRefresh]);

  const handleDelete = useCallback(async (agentId: string) => {
    await removeAgent({ data: { agentId } });
    message.success('已删除');
    listRefresh();
  }, [removeAgent, listRefresh]);

  const handleToggleBuiltin = useCallback(async (agentId: string, enabled: boolean) => {
    await toggleBuiltin({ data: { agentId, enabled } });
    message.success(enabled ? '已启用' : '已禁用');
    listRefresh();
  }, [toggleBuiltin, listRefresh]);

  return (
    <Wrapper>
      <Header>
        <TitleSection>
          <Title>智能体</Title>
          <Subtitle>管理子智能体，主 Agent 可通过 spawn_subagent 工具调用</Subtitle>
        </TitleSection>
        <Actions>
          <Button icon={<ReloadOutlined spin={loading} />} onClick={handleRefresh}>刷新</Button>
          <Button type="primary" icon={<PlusOutlined />} onClick={handleAdd}>新增智能体</Button>
        </Actions>
      </Header>

      <ScrollContent>
      {loading ? (
        <EmptyWrapper><Empty description="加载中..." /></EmptyWrapper>
      ) : (
        <>
          {/* 预置区 */}
          <SectionTitle>预置子智能体（系统内置，可启用/禁用）</SectionTitle>
          {builtinAgents.length === 0 ? (
            <EmptyWrapper><Empty description="暂无预置子智能体" /></EmptyWrapper>
          ) : (
            <CardList>
              {builtinAgents.map((agent) => (
                <BuiltinAgentCard
                  key={agent.id}
                  agent={agent}
                  enabled={builtinStates[agent.id] ?? true}
                  onToggle={handleToggleBuiltin}
                  onShowDetail={handleShowDetail}
                />
              ))}
            </CardList>
          )}

          {/* 自定义区 */}
          <SectionTitle>自定义子智能体（用户创建，可编辑/删除）</SectionTitle>
          {customAgents.length === 0 ? (
            <EmptyWrapper><Empty description="暂无自定义子智能体，点击「新增智能体」创建" /></EmptyWrapper>
          ) : (
            <CardList>
              {customAgents.map((agent) => (
                <CustomAgentCard
                  key={agent.id}
                  agent={agent}
                  onEdit={handleEdit}
                  onDelete={handleDelete}
                  onShowDetail={handleShowDetail}
                />
              ))}
            </CardList>
          )}
        </>
      )}
      </ScrollContent>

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
