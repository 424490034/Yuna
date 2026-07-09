/**
 * Agent 群聊配置面板
 * 配置 Agent 在群聊中的行为，如提及模式、历史消息限制等
 */
import { useCallback, useState } from 'react';
import { MessageOutlined, PlusOutlined, DeleteOutlined, HistoryOutlined } from '@ant-design/icons';
import { Button } from '../../../components/ui/button';
import { Input } from '../../../components/ui/input';
import { Label } from '../../../components/ui/label';
import { useAgentsStore } from '../../../stores/agents';
import { useAgentEdit } from '../../../apis/agent';
import { useMessage } from '../../../../../hooks/useMessage';
import type { AgentDetail, GroupChatConfig } from '../../../types/agent';

const labelClasses = 'text-[14px] text-foreground/80 font-bold mb-2 block';
const inputClasses =
  'h-[44px] rounded-xl font-mono text-[13px] bg-muted border-border focus-visible:ring-2 focus-visible:ring-blue-500/50 focus-visible:border-blue-500 shadow-sm transition-all text-foreground placeholder:text-foreground/40';

/* 预设提及模式 */
const PRESET_PATTERNS = [
  { value: '@\\w+', label: '@用户名', description: '匹配 @username 格式' },
  { value: '@\\[.+?\\]', label: '@[名称]', description: '匹配 @[显示名称] 格式' },
  { value: '@.+?(?=\\s|$)', label: '@任意', description: '匹配 @ 后到空格或结尾' },
];

interface AgentGroupChatPanelProps {
  agent: AgentDetail;
}

export function AgentGroupChatPanel({ agent }: AgentGroupChatPanelProps) {
  const { success, error } = useMessage();
  const setAgentDetail = useAgentsStore((s) => s.setAgentDetail);
  const [, editAgentRefetch] = useAgentEdit();

  const [config, setConfig] = useState<GroupChatConfig>(
    agent.groupChat ?? {
      mentionPatterns: [],
      historyLimit: 50,
    },
  );
  const [saving, setSaving] = useState(false);
  const [hasChanges, setHasChanges] = useState(false);
  const [newPattern, setNewPattern] = useState('');

  /* 更新配置字段 */
  const updateField = useCallback(
    <K extends keyof GroupChatConfig>(key: K, value: GroupChatConfig[K]) => {
      setConfig((prev) => ({ ...prev, [key]: value }));
      setHasChanges(true);
    },
    [],
  );

  /* 添加提及模式 */
  const addPattern = useCallback(
    (pattern: string) => {
      if (!pattern.trim()) return;
      const current = config.mentionPatterns ?? [];
      if (current.includes(pattern.trim())) return;
      setConfig((prev) => ({
        ...prev,
        mentionPatterns: [...(prev.mentionPatterns ?? []), pattern.trim()],
      }));
      setHasChanges(true);
      setNewPattern('');
    },
    [config.mentionPatterns],
  );

  /* 移除提及模式 */
  const removePattern = useCallback((index: number) => {
    setConfig((prev) => ({
      ...prev,
      mentionPatterns: (prev.mentionPatterns ?? []).filter((_, i) => i !== index),
    }));
    setHasChanges(true);
  }, []);

  /* 保存配置 */
  const handleSave = useCallback(async () => {
    if (!hasChanges) return;
    setSaving(true);
    try {
      const response = await editAgentRefetch({
        data: { agentId: agent.id, groupChat: config },
      });
      const responseData = response.data;
      if (responseData.success === false) {
        throw new Error(responseData.error || '更新群聊配置失败');
      }
      if (responseData.agent) {
        setAgentDetail(responseData.agent);
      }
      success('群聊配置已保存');
      setHasChanges(false);
    } catch (err) {
      error(`保存失败: ${String(err)}`);
    } finally {
      setSaving(false);
    }
  }, [agent.id, hasChanges, config, editAgentRefetch, setAgentDetail, success, error]);

  return (
    <div className="space-y-6">
      {/* 提及模式配置 */}
      <div className="space-y-3">
        <Label className={labelClasses}>
          <MessageOutlined style={{ marginRight: 6 }} />
          提及模式（正则表达式）
        </Label>

        {/* 已添加的模式列表 */}
        <div className="space-y-2">
          {(config.mentionPatterns ?? []).map((pattern, index) => (
            <div
              key={`${pattern}-${index}`}
              className="flex items-center gap-2 p-3 rounded-xl bg-amber-500/10 border border-amber-500/30"
            >
              <code className="flex-1 text-[13px] font-mono text-amber-600 break-all">
                {pattern}
              </code>
              <button
                type="button"
                onClick={() => removePattern(index)}
                className="h-8 w-8 rounded-lg flex items-center justify-center text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors"
              >
                <DeleteOutlined style={{ fontSize: 14 }} />
              </button>
            </div>
          ))}
          {(config.mentionPatterns ?? []).length === 0 && (
            <div className="p-4 rounded-xl bg-muted border border-dashed border-border text-center text-muted-foreground text-[13px]">
              暂无提及模式，Agent 将响应所有群聊消息
            </div>
          )}
        </div>

        {/* 预设模式快捷按钮 */}
        <div className="space-y-2">
          <p className="text-[12px] text-muted-foreground">快捷添加预设模式：</p>
          <div className="flex flex-wrap gap-2">
            {PRESET_PATTERNS.map((preset) => (
              <button
                key={preset.value}
                type="button"
                onClick={() => addPattern(preset.value)}
                className="px-3 py-1.5 rounded-lg text-[12px] font-medium bg-amber-500/10 border border-amber-500/30 text-amber-600 hover:bg-amber-500/20 transition-colors"
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>

        {/* 自定义模式输入 */}
        <div className="flex gap-2">
          <Input
            value={newPattern}
            onChange={(event) => setNewPattern(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                addPattern(newPattern);
              }
            }}
            placeholder="输入自定义正则表达式..."
            className={inputClasses}
          />
          <Button
            variant="outline"
            onClick={() => addPattern(newPattern)}
            disabled={!newPattern.trim()}
            className="h-[44px] px-4 rounded-xl border-amber-500/30 bg-amber-500/10 hover:bg-amber-500/20 text-amber-600"
          >
            <PlusOutlined style={{ fontSize: 14 }} />
          </Button>
        </div>

        <p className="text-[12px] text-muted-foreground">
          设置后，Agent 仅在消息匹配任一模式时响应。留空则响应所有群聊消息
        </p>
      </div>

      {/* 历史消息限制 */}
      <div className="space-y-2">
        <Label htmlFor="groupchat-history" className={labelClasses}>
          <HistoryOutlined style={{ marginRight: 6 }} />
          历史消息限制
        </Label>
        <Input
          id="groupchat-history"
          type="number"
          min={0}
          max={500}
          value={config.historyLimit ?? 50}
          onChange={(event) =>
            updateField('historyLimit', parseInt(event.target.value, 10) || 0)
          }
          className={inputClasses}
        />
        <p className="text-[12px] text-muted-foreground">
          子智能体可见的历史消息条数，0 表示不限制
        </p>
      </div>

      {/* 说明卡片 */}
      <div className="p-4 rounded-xl bg-amber-500/5 border border-amber-500/20">
        <p className="text-[13px] text-amber-600/80 font-medium mb-2">💡 使用说明</p>
        <ul className="text-[12px] text-muted-foreground space-y-1.5">
          <li>• 提及模式使用正则表达式匹配群聊消息</li>
          <li>• 匹配成功后 Agent 才会响应该消息</li>
          <li>• 历史消息限制可减少 token 消耗</li>
          <li>• 建议根据群聊活跃度调整历史消息数量</li>
        </ul>
      </div>

      {/* 保存按钮 */}
      <div className="flex justify-end pt-4 border-t border-border">
        <Button
          onClick={() => void handleSave()}
          disabled={!hasChanges || saving}
          className="h-[44px] px-6 rounded-xl bg-amber-500 hover:bg-amber-600 text-white font-medium shadow-lg shadow-amber-500/20 disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {saving ? '保存中...' : '保存配置'}
        </Button>
      </div>
    </div>
  );
}
