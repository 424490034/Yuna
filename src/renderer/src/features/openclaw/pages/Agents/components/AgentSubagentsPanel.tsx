/**
 * Agent 子智能体配置面板
 * 配置 Agent 可调用的子智能体权限、默认模型等
 */
import { useCallback, useState } from 'react';
import {
  TeamOutlined,
  SettingOutlined,
  ThunderboltOutlined,
  ClockCircleOutlined,
} from '@ant-design/icons';
import { Button } from '../../../components/ui/button';
import { Input } from '../../../components/ui/input';
import { Label } from '../../../components/ui/label';
import { Switch } from '../../../components/ui/switch';
import { useAgentsStore } from '../../../stores/agents';
import { useAgentEdit } from '../../../apis/agent';
import { useMessage } from '../../../../../hooks/useMessage';
import type { AgentDetail, SubagentConfig, ThinkingLevel } from '../../../types/agent';

const labelClasses = 'text-[14px] text-foreground/80 font-bold mb-2 block';
const inputClasses =
  'h-[44px] rounded-xl font-mono text-[13px] bg-muted border-border focus-visible:ring-2 focus-visible:ring-blue-500/50 focus-visible:border-blue-500 shadow-sm transition-all text-foreground placeholder:text-foreground/40';

/* 思考级别选项 */
const THINKING_LEVELS: { value: ThinkingLevel; label: string }[] = [
  { value: 'off', label: '关闭' },
  { value: 'minimal', label: '最小' },
  { value: 'low', label: '低' },
  { value: 'medium', label: '中等' },
  { value: 'high', label: '高' },
  { value: 'xhigh', label: '极高' },
  { value: 'adaptive', label: '自适应' },
];

interface AgentSubagentsPanelProps {
  agent: AgentDetail;
  allAgents: { id: string; name: string }[];
}

export function AgentSubagentsPanel({ agent, allAgents }: AgentSubagentsPanelProps) {
  const { success, error } = useMessage();
  const setAgentDetail = useAgentsStore((s) => s.setAgentDetail);
  const [, editAgentRefetch] = useAgentEdit();

  const [config, setConfig] = useState<SubagentConfig>(
    agent.subagents ?? {
      allowAgents: [],
      model: '',
      requireAgentId: false,
      maxConcurrent: 1,
      maxSpawnDepth: 1,
      maxChildrenPerAgent: 5,
      runTimeoutSeconds: 300,
      thinking: 'low',
    },
  );
  const [saving, setSaving] = useState(false);
  const [hasChanges, setHasChanges] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);

  /* 更新配置字段 */
  const updateField = useCallback(
    <K extends keyof SubagentConfig>(key: K, value: SubagentConfig[K]) => {
      setConfig((prev) => ({ ...prev, [key]: value }));
      setHasChanges(true);
    },
    [],
  );

  /* 切换 Agent 选择 */
  const toggleAgent = useCallback((agentId: string) => {
    setConfig((prev) => {
      const current = prev.allowAgents ?? [];
      const exists = current.includes(agentId);
      const updated = exists
        ? current.filter((id) => id !== agentId)
        : [...current, agentId];
      return { ...prev, allowAgents: updated };
    });
    setHasChanges(true);
  }, []);

  /* 切换允许所有 */
  const toggleAllowAll = useCallback((checked: boolean) => {
    setConfig((prev) => ({
      ...prev,
      allowAgents: checked ? ['*'] : [],
    }));
    setHasChanges(true);
  }, []);

  /* 保存配置 */
  const handleSave = useCallback(async () => {
    if (!hasChanges) return;
    setSaving(true);
    try {
      const response = await editAgentRefetch({
        data: { agentId: agent.id, subagents: config },
      });
      const responseData = response.data;
      if (responseData.success === false) {
        throw new Error(responseData.error || '更新子智能体配置失败');
      }
      if (responseData.agent) {
        setAgentDetail(responseData.agent);
      }
      success('子智能体配置已保存');
      setHasChanges(false);
    } catch (err) {
      error(`保存失败: ${String(err)}`);
    } finally {
      setSaving(false);
    }
  }, [agent.id, hasChanges, config, editAgentRefetch, setAgentDetail, success, error]);

  const allowAll = config.allowAgents?.includes('*') ?? false;
  const availableAgents = allAgents.filter((a) => a.id !== agent.id);

  return (
    <div className="space-y-6">
      {/* 允许的子智能体 */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <Label className={labelClasses}>
            <TeamOutlined style={{ marginRight: 6 }} />
            允许调用的子智能体
          </Label>
          <div className="flex items-center gap-2">
            <span className="text-[13px] text-muted-foreground">允许所有</span>
            <Switch checked={allowAll} onCheckedChange={toggleAllowAll} />
          </div>
        </div>

        {!allowAll ? (
          <div className="grid grid-cols-2 gap-2">
            {availableAgents.map((targetAgent) => {
              const isSelected = config.allowAgents?.includes(targetAgent.id) ?? false;
              return (
                <button
                  key={targetAgent.id}
                  type="button"
                  onClick={() => toggleAgent(targetAgent.id)}
                  className={`flex items-center gap-2 p-3 rounded-xl text-left transition-all ${
                    isSelected
                      ? 'bg-emerald-500/20 border-2 border-emerald-500 shadow-md'
                      : 'bg-muted border border-border hover:bg-muted/80'
                  }`}
                >
                  <div
                    className={`h-5 w-5 rounded-md flex items-center justify-center ${
                      isSelected ? 'bg-emerald-500 text-white' : 'bg-muted border border-border'
                    }`}
                  >
                    {isSelected && <span className="text-[12px]">✓</span>}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-[14px] font-medium text-foreground truncate">
                      {targetAgent.name}
                    </p>
                    <p className="text-[12px] text-muted-foreground font-mono truncate">
                      {targetAgent.id}
                    </p>
                  </div>
                </button>
              );
            })}
            {availableAgents.length === 0 && (
              <div className="col-span-2 p-4 rounded-xl bg-muted border border-dashed border-border text-center text-muted-foreground text-[13px]">
                暂无其他可用的智能体
              </div>
            )}
          </div>
        ) : (
          <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/30">
            <p className="text-[14px] text-emerald-600">
              ✓ 已启用允许所有子智能体，此 Agent 可以 spawn 任意智能体
            </p>
          </div>
        )}

        <p className="text-[12px] text-muted-foreground">
          选择此 Agent 可以通过 sessions_spawn 调用的子智能体
        </p>
      </div>

      {/* 子智能体默认模型 */}
      <div className="space-y-2">
        <Label htmlFor="subagent-model" className={labelClasses}>
          子智能体默认模型
        </Label>
        <Input
          id="subagent-model"
          value={config.model ?? ''}
          onChange={(event) => updateField('model', event.target.value)}
          placeholder="继承主智能体模型"
          className={inputClasses}
        />
        <p className="text-[12px] text-muted-foreground">
          留空则继承主智能体的模型配置
        </p>
      </div>

      {/* 思考级别 */}
      <div className="space-y-2">
        <Label htmlFor="subagent-thinking" className={labelClasses}>
          <ThunderboltOutlined style={{ marginRight: 6 }} />
          默认思考级别
        </Label>
        <div className="flex flex-wrap gap-2">
          {THINKING_LEVELS.map((level) => {
            const isSelected = (config.thinking ?? 'low') === level.value;
            return (
              <button
                key={level.value}
                type="button"
                onClick={() => updateField('thinking', level.value)}
                className={`px-4 py-2 rounded-xl text-[13px] font-medium transition-all ${
                  isSelected
                    ? 'bg-emerald-500/20 border-2 border-emerald-500 text-emerald-600'
                    : 'bg-muted border border-border hover:bg-muted/80 text-foreground/80'
                }`}
              >
                {level.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* 强制要求 AgentId */}
      <div className="flex items-center justify-between p-4 rounded-xl bg-muted border border-border">
        <div>
          <p className="text-[14px] font-medium text-foreground">强制要求指定 Agent ID</p>
          <p className="text-[12px] text-muted-foreground mt-1">
            启用后，sessions_spawn 必须显式指定目标 agentId
          </p>
        </div>
        <Switch
          checked={config.requireAgentId ?? false}
          onCheckedChange={(checked) => updateField('requireAgentId', checked)}
        />
      </div>

      {/* 高级配置 */}
      <div className="space-y-3">
        <button
          type="button"
          onClick={() => setShowAdvanced(!showAdvanced)}
          className="flex items-center gap-2 text-[14px] text-foreground/80 font-medium hover:text-foreground transition-colors"
        >
          <SettingOutlined style={{ fontSize: 14 }} />
          高级配置
          <span
            className="text-[12px] transition-transform"
            style={{ transform: showAdvanced ? 'rotate(180deg)' : 'rotate(0deg)' }}
          >
            ▼
          </span>
        </button>

        {showAdvanced && (
          <div className="space-y-4 p-4 rounded-xl bg-muted/50 border border-border">
            {/* 最大并发数 */}
            <div className="space-y-2">
              <Label htmlFor="subagent-max-concurrent" className={labelClasses}>
                最大并发数
              </Label>
              <Input
                id="subagent-max-concurrent"
                type="number"
                min={1}
                max={10}
                value={config.maxConcurrent ?? 1}
                onChange={(event) =>
                  updateField('maxConcurrent', parseInt(event.target.value, 10) || 1)
                }
                className={inputClasses}
              />
            </div>

            {/* 最大嵌套深度 */}
            <div className="space-y-2">
              <Label htmlFor="subagent-max-depth" className={labelClasses}>
                最大嵌套深度
              </Label>
              <Input
                id="subagent-max-depth"
                type="number"
                min={1}
                max={5}
                value={config.maxSpawnDepth ?? 1}
                onChange={(event) =>
                  updateField('maxSpawnDepth', parseInt(event.target.value, 10) || 1)
                }
                className={inputClasses}
              />
            </div>

            {/* 每个智能体最大子智能体数 */}
            <div className="space-y-2">
              <Label htmlFor="subagent-max-children" className={labelClasses}>
                每个智能体最大子智能体数
              </Label>
              <Input
                id="subagent-max-children"
                type="number"
                min={1}
                max={20}
                value={config.maxChildrenPerAgent ?? 5}
                onChange={(event) =>
                  updateField('maxChildrenPerAgent', parseInt(event.target.value, 10) || 5)
                }
                className={inputClasses}
              />
            </div>

            {/* 运行超时 */}
            <div className="space-y-2">
              <Label htmlFor="subagent-timeout" className={labelClasses}>
                <ClockCircleOutlined style={{ marginRight: 6 }} />
                运行超时（秒）
              </Label>
              <Input
                id="subagent-timeout"
                type="number"
                min={0}
                max={3600}
                value={config.runTimeoutSeconds ?? 300}
                onChange={(event) =>
                  updateField('runTimeoutSeconds', parseInt(event.target.value, 10) || 0)
                }
                className={inputClasses}
              />
              <p className="text-[12px] text-muted-foreground">0 表示不限制</p>
            </div>
          </div>
        )}
      </div>

      {/* 保存按钮 */}
      <div className="flex justify-end pt-4 border-t border-border">
        <Button
          onClick={() => void handleSave()}
          disabled={!hasChanges || saving}
          className="h-[44px] px-6 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white font-medium shadow-lg shadow-emerald-500/20 disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {saving ? '保存中...' : '保存配置'}
        </Button>
      </div>
    </div>
  );
}
