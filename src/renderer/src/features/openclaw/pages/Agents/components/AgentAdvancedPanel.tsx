/**
 * Agent 高级配置面板
 * 配置心跳、运行时、沙箱、记忆搜索等高级设置
 */
import { useCallback, useState } from 'react';
import { SettingOutlined, InfoCircleOutlined } from '@ant-design/icons';
import { Button } from '../../../components/ui/button';
import { Input } from '../../../components/ui/input';
import { Label } from '../../../components/ui/label';
import { useAgentsStore } from '../../../stores/agents';
import { useAgentEdit } from '../../../apis/agent';
import { useMessage } from '../../../../../hooks/useMessage';
import type { AgentDetail } from '../../../types/agent';

const labelClasses = 'text-[14px] text-foreground/80 font-bold mb-2 block';
const inputClasses =
  'h-[44px] rounded-xl font-mono text-[13px] bg-muted border-border focus-visible:ring-2 focus-visible:ring-blue-500/50 focus-visible:border-blue-500 shadow-sm transition-all text-foreground placeholder:text-foreground/40';

interface AgentAdvancedPanelProps {
  agent: AgentDetail;
}

export function AgentAdvancedPanel({ agent }: AgentAdvancedPanelProps) {
  const { success, error } = useMessage();
  const setAgentDetail = useAgentsStore((s) => s.setAgentDetail);
  const [, editAgentRefetch] = useAgentEdit();

  /* 心跳配置 */
  const [heartbeatEnabled, setHeartbeatEnabled] = useState(agent.heartbeat?.enabled ?? false);
  const [heartbeatInterval, setHeartbeatInterval] = useState(agent.heartbeat?.intervalSeconds?.toString() ?? '60');
  const [heartbeatTimeout, setHeartbeatTimeout] = useState(agent.heartbeat?.timeoutSeconds?.toString() ?? '120');

  /* 记忆搜索配置 */
  const [memorySearchEnabled, setMemorySearchEnabled] = useState(agent.memorySearch?.enabled ?? false);
  const [memorySearchTopK, setMemorySearchTopK] = useState(agent.memorySearch?.topK?.toString() ?? '5');
  const [memorySearchThreshold, setMemorySearchThreshold] = useState(agent.memorySearch?.threshold?.toString() ?? '0.5');

  /* 人类延迟配置 */
  const [humanDelayEnabled, setHumanDelayEnabled] = useState(agent.humanDelay?.enabled ?? false);
  const [humanDelayMinMs, setHumanDelayMinMs] = useState(agent.humanDelay?.minMs?.toString() ?? '500');
  const [humanDelayMaxMs, setHumanDelayMaxMs] = useState(agent.humanDelay?.maxMs?.toString() ?? '2000');

  /* 运行时配置 */
  const [runtimeType, setRuntimeType] = useState<'embedded' | 'acp'>(agent.runtime?.type ?? 'embedded');

  /* 沙箱配置 */
  const [sandboxEnabled, setSandboxEnabled] = useState(agent.sandbox?.enabled ?? false);
  const [sandboxFsPolicy, setSandboxFsPolicy] = useState<'none' | 'ro' | 'rw'>(agent.sandbox?.fsPolicy ?? 'none');

  const [saving, setSaving] = useState(false);
  const [hasChanges, setHasChanges] = useState(false);

  /* 标记变更 */
  const markChanged = useCallback(() => {
    setHasChanges(true);
  }, []);

  /* 保存配置 */
  const handleSave = useCallback(async () => {
    if (!hasChanges) return;
    setSaving(true);
    try {
      const response = await editAgentRefetch({
        data: {
          agentId: agent.id,
          heartbeat: {
            enabled: heartbeatEnabled,
            intervalSeconds: heartbeatEnabled ? parseInt(heartbeatInterval, 10) : undefined,
            timeoutSeconds: heartbeatEnabled ? parseInt(heartbeatTimeout, 10) : undefined,
          },
          memorySearch: {
            enabled: memorySearchEnabled,
            topK: memorySearchEnabled ? parseInt(memorySearchTopK, 10) : undefined,
            threshold: memorySearchEnabled ? parseFloat(memorySearchThreshold) : undefined,
          },
          humanDelay: {
            enabled: humanDelayEnabled,
            minMs: humanDelayEnabled ? parseInt(humanDelayMinMs, 10) : undefined,
            maxMs: humanDelayEnabled ? parseInt(humanDelayMaxMs, 10) : undefined,
          },
          runtime: {
            type: runtimeType,
          },
          sandbox: {
            enabled: sandboxEnabled,
            fsPolicy: sandboxEnabled ? sandboxFsPolicy : undefined,
          },
        },
      });
      const responseData = response.data;
      if (responseData.success === false) {
        throw new Error(responseData.error || '更新高级配置失败');
      }
      if (responseData.agent) {
        setAgentDetail(responseData.agent);
      }
      success('高级配置已保存');
      setHasChanges(false);
    } catch (err) {
      error(`保存失败: ${String(err)}`);
    } finally {
      setSaving(false);
    }
  }, [agent.id, hasChanges, heartbeatEnabled, heartbeatInterval, heartbeatTimeout, memorySearchEnabled, memorySearchTopK, memorySearchThreshold, humanDelayEnabled, humanDelayMinMs, humanDelayMaxMs, runtimeType, sandboxEnabled, sandboxFsPolicy, editAgentRefetch, setAgentDetail, success, error]);

  return (
    <div className="space-y-6">
      {/* 心跳配置 */}
      <div className="p-4 rounded-xl bg-muted/50 border border-border">
        <div className="flex items-center justify-between mb-3">
          <Label className={`${labelClasses} mb-0`}>
            <SettingOutlined style={{ marginRight: 6 }} />
            心跳检测
          </Label>
          <button
            type="button"
            onClick={() => {
              setHeartbeatEnabled(!heartbeatEnabled);
              markChanged();
            }}
            className={`px-3 py-1 rounded-lg text-[12px] font-medium transition-all ${
              heartbeatEnabled
                ? 'bg-green-500 text-white'
                : 'bg-muted text-muted-foreground'
            }`}
          >
            {heartbeatEnabled ? '已启用' : '已禁用'}
          </button>
        </div>
        {heartbeatEnabled && (
          <div className="grid grid-cols-2 gap-3">
            <div>
              <p className="text-[12px] text-muted-foreground mb-1">检测间隔（秒）</p>
              <Input
                type="number"
                value={heartbeatInterval}
                onChange={(event) => {
                  setHeartbeatInterval(event.target.value);
                  markChanged();
                }}
                className={inputClasses}
              />
            </div>
            <div>
              <p className="text-[12px] text-muted-foreground mb-1">超时时间（秒）</p>
              <Input
                type="number"
                value={heartbeatTimeout}
                onChange={(event) => {
                  setHeartbeatTimeout(event.target.value);
                  markChanged();
                }}
                className={inputClasses}
              />
            </div>
          </div>
        )}
      </div>

      {/* 记忆搜索配置 */}
      <div className="p-4 rounded-xl bg-muted/50 border border-border">
        <div className="flex items-center justify-between mb-3">
          <Label className={`${labelClasses} mb-0`}>
            <SettingOutlined style={{ marginRight: 6 }} />
            记忆搜索
          </Label>
          <button
            type="button"
            onClick={() => {
                setMemorySearchEnabled(!memorySearchEnabled);
                markChanged();
              }}
            className={`px-3 py-1 rounded-lg text-[12px] font-medium transition-all ${
              memorySearchEnabled
                ? 'bg-green-500 text-white'
                : 'bg-muted text-muted-foreground'
            }`}
          >
            {memorySearchEnabled ? '已启用' : '已禁用'}
          </button>
        </div>
        {memorySearchEnabled && (
          <div className="grid grid-cols-2 gap-3">
            <div>
              <p className="text-[12px] text-muted-foreground mb-1">Top K</p>
              <Input
                type="number"
                value={memorySearchTopK}
                onChange={(event) => {
                  setMemorySearchTopK(event.target.value);
                  markChanged();
                }}
                className={inputClasses}
              />
            </div>
            <div>
              <p className="text-[12px] text-muted-foreground mb-1">相似度阈值</p>
              <Input
                type="number"
                step="0.1"
                value={memorySearchThreshold}
                onChange={(event) => {
                  setMemorySearchThreshold(event.target.value);
                  markChanged();
                }}
                className={inputClasses}
              />
            </div>
          </div>
        )}
      </div>

      {/* 人类延迟配置 */}
      <div className="p-4 rounded-xl bg-muted/50 border border-border">
        <div className="flex items-center justify-between mb-3">
          <Label className={`${labelClasses} mb-0`}>
            <SettingOutlined style={{ marginRight: 6 }} />
            人类延迟
          </Label>
          <button
            type="button"
            onClick={() => {
              setHumanDelayEnabled(!humanDelayEnabled);
                markChanged();
              }}
            className={`px-3 py-1 rounded-lg text-[12px] font-medium transition-all ${
              humanDelayEnabled
                ? 'bg-green-500 text-white'
                : 'bg-muted text-muted-foreground'
            }`}
          >
            {humanDelayEnabled ? '已启用' : '已禁用'}
          </button>
        </div>
        {humanDelayEnabled && (
          <div className="grid grid-cols-2 gap-3">
            <div>
              <p className="text-[12px] text-muted-foreground mb-1">最小延迟（毫秒）</p>
              <Input
                type="number"
                value={humanDelayMinMs}
                onChange={(event) => {
                  setHumanDelayMinMs(event.target.value);
                  markChanged();
                }}
                className={inputClasses}
              />
            </div>
            <div>
              <p className="text-[12px] text-muted-foreground mb-1">最大延迟（毫秒）</p>
              <Input
                type="number"
                value={humanDelayMaxMs}
                onChange={(event) => {
                  setHumanDelayMaxMs(event.target.value);
                  markChanged();
                }}
                className={inputClasses}
              />
            </div>
          </div>
        )}
      </div>

      {/* 运行时配置 */}
      <div className="p-4 rounded-xl bg-muted/50 border border-border">
        <Label className={labelClasses}>
          <SettingOutlined style={{ marginRight: 6 }} />
          运行时类型
        </Label>
        <div className="flex gap-2 mt-2">
          {(['embedded', 'acp'] as const).map((type) => (
            <button
              key={type}
              type="button"
              onClick={() => {
                setRuntimeType(type as 'embedded' | 'acp');
                markChanged();
              }}
              className={`flex-1 py-2 rounded-lg text-[13px] font-medium transition-all ${
                runtimeType === type
                  ? 'bg-blue-500 text-white'
                  : 'bg-muted text-muted-foreground hover:bg-muted/80'
              }`}
            >
              {type === 'embedded' ? '嵌入式' : 'ACP'}
            </button>
          ))}
        </div>
      </div>

      {/* 沙箱配置 */}
      <div className="p-4 rounded-xl bg-muted/50 border border-border">
        <div className="flex items-center justify-between mb-3">
          <Label className={`${labelClasses} mb-0`}>
            <SettingOutlined style={{ marginRight: 6 }} />
            沙箱模式
          </Label>
          <button
            type="button"
            onClick={() => {
              setSandboxEnabled(!sandboxEnabled);
              markChanged();
            }}
            className={`px-3 py-1 rounded-lg text-[12px] font-medium transition-all ${
              sandboxEnabled
                ? 'bg-green-500 text-white'
                : 'bg-muted text-muted-foreground'
            }`}
          >
            {sandboxEnabled ? '已启用' : '已禁用'}
          </button>
        </div>
        {sandboxEnabled && (
          <div className="mt-3">
            <p className="text-[12px] text-muted-foreground mb-2">文件系统策略</p>
            <div className="flex gap-2">
              {[
                { value: 'none', label: '无限制' },
                { value: 'ro', label: '只读' },
                { value: 'rw', label: '读写' },
              ].map((option) => (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => {
                    setSandboxFsPolicy(option.value as 'none' | 'ro' | 'rw');
                    markChanged();
                  }}
                  className={`flex-1 py-2 rounded-lg text-[12px] font-medium transition-all ${
                    sandboxFsPolicy === option.value
                      ? 'bg-blue-500 text-white'
                      : 'bg-muted text-muted-foreground hover:bg-muted/80'
                  }`}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* 说明卡片 */}
      <div className="p-4 rounded-xl bg-blue-500/5 border border-blue-500/20">
        <p className="text-[13px] text-blue-600/80 font-medium mb-2">
          <InfoCircleOutlined style={{ marginRight: 6 }} />
          高级配置说明
        </p>
        <ul className="text-[12px] text-muted-foreground space-y-1.5">
          <li>• 心跳检测：定期检查 Agent 运行状态</li>
          <li>• 记忆搜索：启用向量记忆检索增强上下文</li>
          <li>• 人类延迟：模拟人类响应延迟，使对话更自然</li>
          <li>• 运行时类型：embedded 为内置运行时，acp 为外部进程</li>
          <li>• 沙箱模式：限制 Agent 的文件系统访问权限</li>
        </ul>
      </div>

      {/* 保存按钮 */}
      <div className="flex justify-end pt-4 border-t border-border">
        <Button
          onClick={() => void handleSave()}
          disabled={!hasChanges || saving}
          className="h-[44px] px-6 rounded-xl bg-blue-500 hover:bg-blue-600 text-white font-medium shadow-lg shadow-blue-500/20 disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {saving ? '保存中...' : '保存配置'}
        </Button>
      </div>
    </div>
  );
}
