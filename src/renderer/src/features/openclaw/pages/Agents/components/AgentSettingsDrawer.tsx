/**
 * Agent 设置抽屉组件
 * 支持 Tab 切换模式，包含基本信息、身份、子智能体、群聊、技能等配置
 */
import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { LoadingOutlined } from '@ant-design/icons';
import { Tabs } from 'antd';
import type { TabsProps } from 'antd';
import { Drawer } from '../../../../../components/Drawer';
import { ConfirmDialog } from '../../../components/ui/confirm-dialog';
import { useAgentsStore } from '../../../stores/agents';
import { useAgentDetail } from '../../../apis/agent';
import type { AgentSummary } from '../../../types/agent';
import { AgentModelModal } from './AgentModelModal';
import { AgentIdentityPanel } from './AgentIdentityPanel';
import { AgentSubagentsPanel } from './AgentSubagentsPanel';
import { AgentGroupChatPanel } from './AgentGroupChatPanel';
import { AgentSkillsPanel } from './AgentSkillsPanel';
import { AgentToolsPanel } from './AgentToolsPanel';
import { AgentAdvancedPanel } from './AgentAdvancedPanel';
import { AgentBasicPanel } from './AgentBasicPanel';
import { SETTING_TABS } from './constants';
import type { SettingTabKey, AssignedChannel, ChannelGroupItem } from './types';

/* Agent 设置抽屉属性 */
interface AgentSettingsDrawerProps {
  open: boolean;
  agent: AgentSummary | null;
  channelGroups: ChannelGroupItem[];
  allAgents: AgentSummary[];
  onClose: () => void;
}

/* Agent 设置抽屉组件 */
export function AgentSettingsDrawer({
  open,
  agent,
  channelGroups,
  allAgents,
  onClose,
}: AgentSettingsDrawerProps) {
  const defaultModelRef = useAgentsStore((s) => s.defaultModelRef);
  const selectedAgentDetail = useAgentsStore((s) => s.selectedAgentDetail);
  const detailLoading = useAgentsStore((s) => s.detailLoading);
  const setAgentDetail = useAgentsStore((s) => s.setAgentDetail);
  const setDetailLoading = useAgentsStore((s) => s.setDetailLoading);
  const clearSelectedAgentDetail = useAgentsStore((s) => s.clearSelectedAgentDetail);

  /* Agent 详情请求 hook */
  const [, detailRefetch] = useAgentDetail();

  const [showModelModal, setShowModelModal] = useState(false);
  const [showCloseConfirm, setShowCloseConfirm] = useState(false);
  const [activeTab, setActiveTab] = useState<SettingTabKey>('basic');
  const [hasChanges, setHasChanges] = useState(false);

  /* 使用 ref 保存 detailRefetch，避免其引用变化导致 useEffect 重复触发重置 activeTab */
  const detailRefetchRef = useRef(detailRefetch);
  detailRefetchRef.current = detailRefetch;

  /* 打开时加载 Agent 详情，仅在 open/agent 变化时触发 */
  useEffect(() => {
    if (open && agent) {
      setActiveTab('basic');
      setHasChanges(false);
      setDetailLoading(true);
      detailRefetchRef.current({ data: { agentId: agent.id } })
        .then((response) => {
          const responseData = response.data;
          if (responseData.success === false) {
            return;
          }
          if (responseData.agent) {
            setAgentDetail(responseData.agent);
          }
        })
        .catch(() => {
          /* 请求失败，详情保持为空 */
        })
        .finally(() => {
          setDetailLoading(false);
        });
    }
    if (!open) {
      clearSelectedAgentDetail();
    }
  }, [open, agent, setAgentDetail, setDetailLoading, clearSelectedAgentDetail]);

  /* 处理关闭请求 */
  const handleRequestClose = useCallback(() => {
    if (hasChanges) {
      setShowCloseConfirm(true);
      return;
    }
    onClose();
  }, [hasChanges, onClose]);

  /* 确认关闭 */
  const handleConfirmClose = useCallback(() => {
    setShowCloseConfirm(false);
    setHasChanges(false);
    onClose();
  }, [onClose]);

  /* 计算已分配渠道 */
  const assignedChannels: AssignedChannel[] = useMemo(() => {
    if (!agent) return [];
    return channelGroups.flatMap((group) =>
      group.accounts
        .filter((account) => account.agentId === agent.id)
        .map((account) => ({
          channelType:
            group.channelType as AgentSummary['channelTypes'][number],
          accountId: account.accountId,
          name:
            account.accountId === 'default'
              ? '主账号'
              : account.name || account.accountId,
          error: account.lastError,
        })),
    );
  }, [agent, channelGroups]);

  if (!agent) return null;

  /* 渲染 Tab 内容 */
  const renderTabContent = (tabKey: SettingTabKey) => {
    if (tabKey === 'basic') {
      return (
        <AgentBasicPanel
          agent={agent}
          assignedChannels={assignedChannels}
          defaultModelRef={defaultModelRef}
          onOpenModelModal={() => setShowModelModal(true)}
        />
      );
    }

    /* 其他 Tab 需要加载详情 */
    if (detailLoading) {
      return (
        <div className="flex items-center justify-center py-12 p-6">
          <LoadingOutlined
            style={{ fontSize: 24 }}
            className="animate-spin text-muted-foreground"
          />
        </div>
      );
    }

    if (!selectedAgentDetail) {
      return (
        <div className="flex items-center justify-center py-12 text-muted-foreground text-[14px] p-6">
          加载配置失败，请重试
        </div>
      );
    }

    switch (tabKey) {
      case 'identity':
        return (
          <div className="p-6">
            <AgentIdentityPanel agent={selectedAgentDetail} />
          </div>
        );
      case 'subagents':
        return (
          <div className="p-6">
            <AgentSubagentsPanel
              agent={selectedAgentDetail}
              allAgents={allAgents.filter((a) => a.id !== agent.id)}
            />
          </div>
        );
      case 'groupChat':
        return (
          <div className="p-6">
            <AgentGroupChatPanel agent={selectedAgentDetail} />
          </div>
        );
      case 'skills':
        return (
          <div className="p-6">
            <AgentSkillsPanel agent={selectedAgentDetail} />
          </div>
        );
      case 'tools':
        return (
          <div className="p-6">
            <AgentToolsPanel agent={selectedAgentDetail} />
          </div>
        );
      case 'advanced':
        return (
          <div className="p-6">
            <AgentAdvancedPanel agent={selectedAgentDetail} />
          </div>
        );
      default:
        return null;
    }
  };

  /* 构建 Tab items */
  const tabItems: TabsProps['items'] = SETTING_TABS.map((tab) => ({
    key: tab.key,
    label: (
      <span className="flex items-center gap-2">
        {tab.icon}
        {tab.label}
      </span>
    ),
    children: renderTabContent(tab.key),
  }));

  return (
    <>
      <Drawer
        open={open}
        title={`${agent.name} 设置`}
        onClose={handleRequestClose}
        width={640}
      >
        {/* Tab 导航 */}
        <Tabs
          activeKey={activeTab}
          onChange={(key) => setActiveTab(key as SettingTabKey)}
          items={tabItems}
          className="px-6 pt-4"
        />
      </Drawer>

      <AgentModelModal
        open={showModelModal}
        agent={agent}
        onClose={() => setShowModelModal(false)}
      />

      <ConfirmDialog
        open={showCloseConfirm}
        title="未保存的更改"
        message="您有未保存的更改，确定要关闭吗？"
        confirmLabel="放弃更改"
        cancelLabel="取消"
        onConfirm={handleConfirmClose}
        onCancel={() => setShowCloseConfirm(false)}
      />
    </>
  );
}
