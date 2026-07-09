/**
 * Agent 基本信息面板组件
 * 显示 Agent 名称、ID、模型和绑定渠道信息
 */
import { useState, useCallback } from 'react';
import { LoadingOutlined } from '@ant-design/icons';
import { Button } from '../../../components/ui/button';
import { Input } from '../../../components/ui/input';
import { Label } from '../../../components/ui/label';
import { useAgentsStore } from '../../../stores/agents';
import { useAgentEdit } from '../../../apis/agent';
import { useMessage } from '../../../../../hooks/useMessage';
import type { ChannelType } from '../../../types/channel';
import { CHANNEL_NAMES } from '../../../types/channel';
import { INPUT_CLASSES, LABEL_CLASSES } from './constants';
import type { AssignedChannel } from './types';

/* 渠道图标映射 */
const CHANNEL_ICON_MAP: Record<string, string> = {
  telegram: '📱',
  discord: '💬',
  whatsapp: '📞',
  wechat: '💬',
  dingtalk: '🔔',
  feishu: '🐦',
  wecom: '💼',
  qqbot: '🐧',
};

/* 渠道图标组件属性 */
interface ChannelLogoProps {
  type: string;
}

/* 渠道图标组件 */
function ChannelLogo({ type }: ChannelLogoProps) {
  return <span className="text-[20px]">{CHANNEL_ICON_MAP[type] || '💬'}</span>;
}

/* Agent 基本信息面板属性 */
interface AgentBasicPanelProps {
  agent: {
    id: string;
    name: string;
    isDefault: boolean;
    modelDisplay: string;
    inheritedModel?: boolean;
    modelRef?: string | null;
    channelTypes: string[];
  };
  assignedChannels: AssignedChannel[];
  defaultModelRef: string | null | undefined;
  onOpenModelModal: () => void;
}

/* Agent 基本信息面板组件 */
export function AgentBasicPanel({
  agent,
  assignedChannels,
  defaultModelRef,
  onOpenModelModal,
}: AgentBasicPanelProps) {
  const { success, error } = useMessage();
  const updateAgentNameInList = useAgentsStore((s) => s.updateAgentNameInList);
  const [, editAgentRefetch] = useAgentEdit();

  /* 保存名称 */
  const handleSaveName = useCallback(
    async (name: string, originalName: string) => {
      if (!name.trim() || name.trim() === originalName) return false;
      try {
        const response = await editAgentRefetch({
          data: { agentId: agent.id, name: name.trim() },
        });
        const responseData = response.data;
        if (responseData.success === false) {
          throw new Error(responseData.error || '更新 Agent 名称失败');
        }
        if (responseData.agent) {
          updateAgentNameInList(agent.id, name.trim());
        }
        success('Agent 已更新');
        return true;
      } catch (err) {
        error(`更新失败: ${String(err)}`);
        return false;
      }
    },
    [agent.id, editAgentRefetch, updateAgentNameInList, success, error],
  );

  return (
    <div className="space-y-6 p-6">
      {/* 名称配置 */}
      <NameField
        name={agent.name}
        isDefault={agent.isDefault}
        onSave={handleSaveName}
      />

      {/* Agent ID 和模型 */}
      <div className="grid gap-4 md:grid-cols-2">
        {/* Agent ID */}
        <div className="space-y-1 rounded-2xl bg-muted border border-transparent p-4">
          <p className="text-[11px] uppercase tracking-[0.08em] text-muted-foreground/80 font-medium">
            Agent ID
          </p>
          <p className="font-mono text-[13px] text-foreground">{agent.id}</p>
        </div>

        {/* 模型 */}
        <button
          type="button"
          onClick={onOpenModelModal}
          className="space-y-1 rounded-2xl bg-muted border border-transparent p-4 text-left hover:bg-muted transition-colors"
        >
          <p className="text-[11px] uppercase tracking-[0.08em] text-muted-foreground/80 font-medium">
            模型
          </p>
          <p className="text-[13.5px] text-foreground">
            {agent.modelDisplay}
            {agent.inheritedModel ? ' (继承)' : ''}
          </p>
          <p className="font-mono text-[12px] text-foreground/70 break-all">
            {agent.modelRef || defaultModelRef || '-'}
          </p>
        </button>
      </div>

      {/* 绑定渠道 */}
      <BoundChannels
        assignedChannels={assignedChannels}
        channelTypes={agent.channelTypes}
      />
    </div>
  );
}

/* 名称字段属性 */
interface NameFieldProps {
  name: string;
  isDefault: boolean;
  onSave: (name: string, originalName: string) => Promise<boolean>;
}

/* 名称字段组件 */
function NameField({ name, isDefault, onSave }: NameFieldProps) {
  const [currentName, setCurrentName] = useState(name);
  const [saving, setSaving] = useState(false);

  /* 处理保存 */
  const handleSave = useCallback(async () => {
    setSaving(true);
    await onSave(currentName, name);
    setSaving(false);
  }, [currentName, name, onSave]);

  /* 检查是否有变更 */
  const hasChanges = currentName.trim() !== name && currentName.trim() !== '';

  return (
    <div className="space-y-2.5">
      <Label htmlFor="agent-settings-name" className={LABEL_CLASSES}>
        名称
      </Label>
      <div className="flex gap-2">
        <Input
          id="agent-settings-name"
          value={currentName}
          onChange={(event) => setCurrentName(event.target.value)}
          readOnly={isDefault}
          className={INPUT_CLASSES}
        />
        {!isDefault && (
          <Button
            variant="outline"
            onClick={() => void handleSave()}
            disabled={saving || !hasChanges}
            className="h-[44px] text-[13px] font-medium rounded-xl px-4 border-border bg-muted hover:bg-muted shadow-none text-foreground/80 hover:text-foreground"
          >
            {saving ? (
              <LoadingOutlined
                style={{ fontSize: 16 }}
                className="animate-spin"
              />
            ) : (
              '保存'
            )}
          </Button>
        )}
      </div>
    </div>
  );
}

/* 绑定渠道属性 */
interface BoundChannelsProps {
  assignedChannels: AssignedChannel[];
  channelTypes: string[];
}

/* 绑定渠道组件 */
function BoundChannels({ assignedChannels, channelTypes }: BoundChannelsProps) {
  const hasNoChannels =
    assignedChannels.length === 0 && channelTypes.length === 0;
  const hasChannelTypesOnly =
    assignedChannels.length === 0 && channelTypes.length > 0;

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h3 className="text-xl font-serif text-foreground font-normal tracking-tight">
            绑定渠道
          </h3>
          <p className="text-[14px] text-foreground/70 mt-1">
            此 Agent 绑定的消息渠道账号
          </p>
        </div>
      </div>

      {hasNoChannels ? (
        <div className="rounded-2xl border border-dashed border-border bg-muted p-4 text-[13.5px] text-muted-foreground">
          暂无绑定的渠道账号
        </div>
      ) : (
        <div className="space-y-3">
          {assignedChannels.map((channel) => (
            <ChannelItem
              key={`${channel.channelType}-${channel.accountId}`}
              channel={channel}
            />
          ))}
          {hasChannelTypesOnly && (
            <div className="rounded-2xl border border-dashed border-border bg-muted p-4 text-[13.5px] text-muted-foreground">
              渠道配置在渠道页面管理
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/* 渠道项属性 */
interface ChannelItemProps {
  channel: AssignedChannel;
}

/* 渠道项组件 */
function ChannelItem({ channel }: ChannelItemProps) {
  return (
    <div className="flex items-center justify-between rounded-2xl bg-muted border border-transparent p-4">
      <div className="flex items-center gap-3 min-w-0">
        <div className="h-[40px] w-[40px] shrink-0 flex items-center justify-center text-foreground bg-muted border border-border rounded-full shadow-sm">
          <ChannelLogo type={channel.channelType} />
        </div>
        <div className="min-w-0">
          <p className="text-[15px] font-semibold text-foreground">
            {channel.name}
          </p>
          <p className="text-[13.5px] text-muted-foreground">
            {CHANNEL_NAMES[channel.channelType as ChannelType] ??
              channel.channelType}{' '}
            · {channel.accountId === 'default' ? '主账号' : channel.accountId}
          </p>
          {channel.error && (
            <p className="text-xs text-destructive mt-1">{channel.error}</p>
          )}
        </div>
      </div>
      <div className="shrink-0" />
    </div>
  );
}
