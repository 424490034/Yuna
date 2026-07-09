/**
 * Agent 身份配置面板
 * 配置 Agent 的显示名称、Emoji、头像等身份信息
 */
import { useCallback, useState } from 'react';
import { UserOutlined, SmileOutlined, LinkOutlined } from '@ant-design/icons';
import { Button } from '../../../components/ui/button';
import { Input } from '../../../components/ui/input';
import { Label } from '../../../components/ui/label';
import { useAgentsStore } from '../../../stores/agents';
import { useAgentEdit } from '../../../apis/agent';
import { useMessage } from '../../../../../hooks/useMessage';
import type { AgentDetail, IdentityConfig } from '../../../types/agent';

const inputClasses =
  'h-[44px] rounded-xl font-mono text-[13px] bg-muted border-border focus-visible:ring-2 focus-visible:ring-blue-500/50 focus-visible:border-blue-500 shadow-sm transition-all text-foreground placeholder:text-foreground/40';
const labelClasses = 'text-[14px] text-foreground/80 font-bold mb-2 block';

/* 常用 Emoji 列表 */
const COMMON_EMOJIS = [
  '🤖',
  '🧠',
  '💡',
  '⚡',
  '🔮',
  '🎯',
  '🚀',
  '🌟',
  '🎭',
  '🦾',
  '🔮',
  '🎪',
  '🎨',
  '🌈',
  '🔥',
  '💎',
];

interface AgentIdentityPanelProps {
  agent: AgentDetail;
}

export function AgentIdentityPanel({ agent }: AgentIdentityPanelProps) {
  const { success, error } = useMessage();
  const setAgentDetail = useAgentsStore((s) => s.setAgentDetail);
  const updateAgentNameInList = useAgentsStore((s) => s.updateAgentNameInList);
  const [, editAgentRefetch] = useAgentEdit();

  const [identity, setIdentity] = useState<IdentityConfig>(
    agent.identity ?? {
      name: agent.name,
      emoji: '',
      avatar: '',
    },
  );
  const [saving, setSaving] = useState(false);
  const [hasChanges, setHasChanges] = useState(false);

  /* 更新身份字段 */
  const updateField = useCallback(
    <K extends keyof IdentityConfig>(key: K, value: IdentityConfig[K]) => {
      setIdentity((prev) => ({ ...prev, [key]: value }));
      setHasChanges(true);
    },
    [],
  );

  /* 保存配置 */
  const handleSave = useCallback(async () => {
    if (!hasChanges) return;
    setSaving(true);
    try {
      const response = await editAgentRefetch({
        data: { agentId: agent.id, identity },
      });
      const responseData = response.data;
      if (responseData.success === false) {
        throw new Error(responseData.error || '更新身份配置失败');
      }
      if (responseData.agent) {
        setAgentDetail(responseData.agent);
        updateAgentNameInList(agent.id, identity.name || agent.name);
      }
      success('身份配置已保存');
      setHasChanges(false);
    } catch (err) {
      error(`保存失败: ${String(err)}`);
    } finally {
      setSaving(false);
    }
  }, [agent.id, agent.name, hasChanges, identity, editAgentRefetch, setAgentDetail, updateAgentNameInList, success, error]);

  return (
    <div className="space-y-6">
      {/* 头像预览区 */}
      <div className="flex items-center gap-6">
        <div className="relative">
          <div className="h-[80px] w-[80px] rounded-2xl bg-gradient-to-br from-violet-500/20 to-purple-500/20 border border-violet-500/30 flex items-center justify-center text-[36px] shadow-lg">
            {identity.emoji || identity.avatar ? (
              identity.emoji ? (
                <span>{identity.emoji}</span>
              ) : (
                <img
                  src={identity.avatar}
                  alt={identity.name || agent.name}
                  className="h-full w-full rounded-2xl object-cover"
                />
              )
            ) : (
              <UserOutlined style={{ fontSize: 32, color: 'hsl(var(--muted-foreground))' }} />
            )}
          </div>
          {identity.emoji && (
            <div className="absolute -bottom-1 -right-1 h-6 w-6 rounded-full bg-violet-500 flex items-center justify-center text-[12px] shadow-md">
              ✓
            </div>
          )}
        </div>

        <div className="flex-1 space-y-2">
          <p className="text-[14px] text-foreground/80 font-bold">头像预览</p>
          <p className="text-[13px] text-muted-foreground">
            选择 Emoji 或上传自定义头像链接
          </p>
        </div>
      </div>

      {/* Emoji 选择器 */}
      <div className="space-y-3">
        <Label className={labelClasses}>
          <SmileOutlined style={{ marginRight: 6 }} />
          选择 Emoji
        </Label>
        <div className="flex flex-wrap gap-2">
          {COMMON_EMOJIS.map((emoji) => (
            <button
              key={emoji}
              type="button"
              onClick={() => updateField('emoji', emoji === identity.emoji ? '' : emoji)}
              className={`h-[40px] w-[40px] rounded-xl text-[20px] transition-all ${
                identity.emoji === emoji
                  ? 'bg-violet-500/20 border-2 border-violet-500 shadow-md scale-110'
                  : 'bg-muted border border-border hover:bg-muted/80 hover:scale-105'
              }`}
            >
              {emoji}
            </button>
          ))}
        </div>
        <p className="text-[12px] text-muted-foreground">
          点击选择或取消选择，留空则使用默认图标
        </p>
      </div>

      {/* 显示名称 */}
      <div className="space-y-2">
        <Label htmlFor="identity-name" className={labelClasses}>
          显示名称
        </Label>
        <Input
          id="identity-name"
          value={identity.name ?? ''}
          onChange={(event) => updateField('name', event.target.value)}
          placeholder={agent.name}
          className={inputClasses}
        />
        <p className="text-[12px] text-muted-foreground">
          留空则使用 Agent 默认名称
        </p>
      </div>

      {/* 自定义头像链接 */}
      <div className="space-y-2">
        <Label htmlFor="identity-avatar" className={labelClasses}>
          <LinkOutlined style={{ marginRight: 6 }} />
          自定义头像链接
        </Label>
        <Input
          id="identity-avatar"
          value={identity.avatar ?? ''}
          onChange={(event) => updateField('avatar', event.target.value)}
          placeholder="https://example.com/avatar.png"
          className={inputClasses}
        />
        <p className="text-[12px] text-muted-foreground">
          输入图片 URL，优先级高于 Emoji
        </p>
      </div>

      {/* 保存按钮 */}
      <div className="flex justify-end pt-4 border-t border-border">
        <Button
          onClick={() => void handleSave()}
          disabled={!hasChanges || saving}
          className="h-[44px] px-6 rounded-xl bg-violet-500 hover:bg-violet-600 text-white font-medium shadow-lg shadow-violet-500/20 disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {saving ? '保存中...' : '保存配置'}
        </Button>
      </div>
    </div>
  );
}
