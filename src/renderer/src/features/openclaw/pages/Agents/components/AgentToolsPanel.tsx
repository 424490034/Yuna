/**
 * Agent 工具配置面板
 * 通过 Gateway RPC 动态获取工具目录，不可用时展示为空并提示
 * 工具 ID 与 OpenClaw Gateway 实际注册名一致
 */
import { useCallback, useState, useMemo, useEffect } from 'react';
import { ToolOutlined, PlusOutlined, DeleteOutlined, InfoCircleOutlined, DisconnectOutlined } from '@ant-design/icons';
import { Button } from '../../../components/ui/button';
import { Input } from '../../../components/ui/input';
import { Label } from '../../../components/ui/label';
import { useAgentsStore } from '../../../stores/agents';
import { useAgentEdit } from '../../../apis/agent';
import { useToolsCatalog } from '../../../apis/tools-catalog';
import type { CatalogGroup, CatalogTool } from '../../../apis/tools-catalog';
import { useMessage } from '../../../../../hooks/useMessage';
import type { AgentDetail } from '../../../types/agent';
import { migrateLegacyToolIds } from './tools-registry';

const labelClasses = 'text-[14px] text-foreground/80 font-bold mb-2 block';
const inputClasses =
  'h-[44px] rounded-xl font-mono text-[13px] bg-muted border-border focus-visible:ring-2 focus-visible:ring-blue-500/50 focus-visible:border-blue-500 shadow-sm transition-all text-foreground placeholder:text-foreground/40';

/* 工具项结构 */
interface ToolItem {
  id: string;
  name: string;
  description: string;
}

/* 工具分区结构 */
interface ToolSection {
  id: string;
  label: string;
  tools: ToolItem[];
}

/* 将 Gateway 动态目录转换为分区格式 */
function catalogToSections(groups: CatalogGroup[]): ToolSection[] {
  return groups.map((group) => ({
    id: group.id,
    label: group.label,
    tools: group.tools.map((tool: CatalogTool) => ({
      id: tool.id,
      name: tool.label || tool.id,
      description: tool.description,
    })),
  }));
}

interface AgentToolsPanelProps {
  agent: AgentDetail;
}

export function AgentToolsPanel({ agent }: AgentToolsPanelProps) {
  const { success, error } = useMessage();
  const setAgentDetail = useAgentsStore((s) => s.setAgentDetail);
  const [, editAgentRefetch] = useAgentEdit();
  const [, catalogRefetch] = useToolsCatalog();

  /* 迁移旧版工具 ID 后初始化状态 */
  const initialAllow = useMemo(() => migrateLegacyToolIds(agent.tools?.allow ?? []), [agent.tools?.allow]);
  const initialDeny = useMemo(() => migrateLegacyToolIds(agent.tools?.deny ?? []), [agent.tools?.deny]);

  const [allowTools, setAllowTools] = useState<string[]>(initialAllow);
  const [denyTools, setDenyTools] = useState<string[]>(initialDeny);
  const [saving, setSaving] = useState(false);
  const [hasChanges, setHasChanges] = useState(false);
  const [customAllowTool, setCustomAllowTool] = useState('');
  const [customDenyTool, setCustomDenyTool] = useState('');

  /* 动态工具目录状态 */
  const [sections, setSections] = useState<ToolSection[]>([]);
  const [allTools, setAllTools] = useState<ToolItem[]>([]);
  const [catalogLoaded, setCatalogLoaded] = useState(false);
  const [catalogLoading, setCatalogLoading] = useState(true);

  /* 从 Gateway 获取动态工具目录 */
  useEffect(() => {
    let cancelled = false;
    setCatalogLoading(true);
    catalogRefetch({ data: { agentId: agent.id, includePlugins: true } })
      .then((response) => {
        if (cancelled) return;
        const data = response.data;
        if (data.success === false || !data.groups?.length) return;
        const dynamicSections = catalogToSections(data.groups);
        const dynamicAllTools = dynamicSections.flatMap((s) => s.tools);
        setSections(dynamicSections);
        setAllTools(dynamicAllTools);
        setCatalogLoaded(true);
      })
      .catch(() => {
        /* Gateway 不可用，保持空列表 */
      })
      .finally(() => {
        if (!cancelled) setCatalogLoading(false);
      });
    return () => { cancelled = true; };
  }, [agent.id, catalogRefetch]);

  /* 切换允许工具 */
  const toggleAllowTool = useCallback((toolId: string) => {
    setAllowTools((prev) =>
      prev.includes(toolId) ? prev.filter((id) => id !== toolId) : [...prev, toolId],
    );
    setHasChanges(true);
  }, []);

  /* 切换禁止工具 */
  const toggleDenyTool = useCallback((toolId: string) => {
    setDenyTools((prev) =>
      prev.includes(toolId) ? prev.filter((id) => id !== toolId) : [...prev, toolId],
    );
    setHasChanges(true);
  }, []);

  /* 添加自定义允许工具 */
  const addCustomAllowTool = useCallback(() => {
    const trimmed = customAllowTool.trim();
    if (trimmed && !allowTools.includes(trimmed)) {
      setAllowTools((prev) => [...prev, trimmed]);
      setCustomAllowTool('');
      setHasChanges(true);
    }
  }, [customAllowTool, allowTools]);

  /* 添加自定义禁止工具 */
  const addCustomDenyTool = useCallback(() => {
    const trimmed = customDenyTool.trim();
    if (trimmed && !denyTools.includes(trimmed)) {
      setDenyTools((prev) => [...prev, trimmed]);
      setCustomDenyTool('');
      setHasChanges(true);
    }
  }, [customDenyTool, denyTools]);

  /* 移除允许工具 */
  const removeAllowTool = useCallback((toolId: string) => {
    setAllowTools((prev) => prev.filter((id) => id !== toolId));
    setHasChanges(true);
  }, []);

  /* 移除禁止工具 */
  const removeDenyTool = useCallback((toolId: string) => {
    setDenyTools((prev) => prev.filter((id) => id !== toolId));
    setHasChanges(true);
  }, []);

  /* 保存配置 */
  const handleSave = useCallback(async () => {
    if (!hasChanges) return;
    setSaving(true);
    try {
      const response = await editAgentRefetch({
        data: { agentId: agent.id, tools: { allow: allowTools, deny: denyTools } },
      });
      const responseData = response.data;
      if (responseData.success === false) {
        throw new Error(responseData.error || '更新工具配置失败');
      }
      if (responseData.agent) {
        setAgentDetail(responseData.agent);
      }
      success('工具配置已保存');
      setHasChanges(false);
    } catch (err) {
      error(`保存失败: ${String(err)}`);
    } finally {
      setSaving(false);
    }
  }, [agent.id, hasChanges, allowTools, denyTools, editAgentRefetch, setAgentDetail, success, error]);

  /* 查找工具显示名 */
  const getToolName = useCallback((toolId: string): string => {
    const found = allTools.find((t) => t.id === toolId);
    return found ? found.name : toolId;
  }, [allTools]);

  /* Gateway 未连接提示 */
  if (!catalogLoaded && !catalogLoading) {
    return (
      <div className="flex flex-col items-center justify-center py-16 space-y-4">
        <DisconnectOutlined style={{ fontSize: 48, color: 'var(--color-muted-foreground)' }} />
        <p className="text-[14px] text-muted-foreground font-medium">Gateway 未连接</p>
        <p className="text-[12px] text-muted-foreground/60">请确保 Gateway 正在运行后再配置工具</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* 允许的工具 */}
      <div className="space-y-3">
        <Label className={labelClasses}>
          <ToolOutlined style={{ marginRight: 6 }} />
          允许的工具
        </Label>
        <p className="text-[12px] text-muted-foreground mb-3">
          设置 Agent 可以使用的工具白名单，留空则允许所有工具
        </p>
        {sections.map((section) => (
          <ToolSectionGrid
            key={section.id}
            section={section}
            selectedIds={allowTools}
            onToggle={toggleAllowTool}
            colorScheme="green"
          />
        ))}

        {/* 自定义工具输入 */}
        <div className="flex gap-2 mt-3">
          <Input
            value={customAllowTool}
            onChange={(event) => setCustomAllowTool(event.target.value)}
            placeholder="输入自定义工具名称..."
            className={`${inputClasses} flex-1`}
          />
          <Button
            variant="outline"
            size="sm"
            onClick={addCustomAllowTool}
            disabled={!customAllowTool.trim()}
            className="h-[44px] px-4 rounded-xl"
          >
            <PlusOutlined style={{ fontSize: 14 }} />
          </Button>
        </div>

        {/* 已选工具标签 */}
        {allowTools.length > 0 && (
          <div className="flex flex-wrap gap-2 mt-3">
            {allowTools.map((toolId) => (
              <span
                key={toolId}
                className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-green-500/10 text-green-600 text-[12px]"
              >
                {getToolName(toolId)}
                <button
                  type="button"
                  onClick={() => removeAllowTool(toolId)}
                  className="ml-1 hover:text-red-500"
                >
                  <DeleteOutlined style={{ fontSize: 10 }} />
                </button>
              </span>
            ))}
          </div>
        )}
      </div>

      {/* 禁止的工具 */}
      <div className="space-y-3 pt-4 border-t border-border">
        <Label className={labelClasses}>
          <ToolOutlined style={{ marginRight: 6 }} />
          禁止的工具
        </Label>
        <p className="text-[12px] text-muted-foreground mb-3">
          设置 Agent 禁止使用的工具黑名单
        </p>
        {sections.map((section) => (
          <ToolSectionGrid
            key={section.id}
            section={section}
            selectedIds={denyTools}
            onToggle={toggleDenyTool}
            colorScheme="red"
          />
        ))}

        {/* 自定义工具输入 */}
        <div className="flex gap-2 mt-3">
          <Input
            value={customDenyTool}
            onChange={(event) => setCustomDenyTool(event.target.value)}
            placeholder="输入自定义工具名称..."
            className={`${inputClasses} flex-1`}
          />
          <Button
            variant="outline"
            size="sm"
            onClick={addCustomDenyTool}
            disabled={!customDenyTool.trim()}
            className="h-[44px] px-4 rounded-xl"
          >
            <PlusOutlined style={{ fontSize: 14 }} />
          </Button>
        </div>

        {/* 已选工具标签 */}
        {denyTools.length > 0 && (
          <div className="flex flex-wrap gap-2 mt-3">
            {denyTools.map((toolId) => (
              <span
                key={toolId}
                className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-red-500/10 text-red-600 text-[12px]"
              >
                {getToolName(toolId)}
                <button
                  type="button"
                  onClick={() => removeDenyTool(toolId)}
                  className="ml-1 hover:text-green-500"
                >
                  <DeleteOutlined style={{ fontSize: 10 }} />
                </button>
              </span>
            ))}
          </div>
        )}
      </div>

      {/* 说明卡片 */}
      <div className="p-4 rounded-xl bg-blue-500/5 border border-blue-500/20">
        <p className="text-[13px] text-blue-600/80 font-medium mb-2">
          <InfoCircleOutlined style={{ marginRight: 6 }} />
          工具配置说明
        </p>
        <ul className="text-[12px] text-muted-foreground space-y-1.5">
          <li>• 白名单和黑名单可以同时使用</li>
          <li>• deny 优先级高于 allow</li>
          <li>• 白名单留空则允许所有工具（受全局策略约束）</li>
          <li>• sessions_spawn 是创建子智能体的核心工具</li>
          <li>• 支持自定义工具名称（如 MCP 插件工具 mcp__server__tool）</li>
          <li>• 工具列表由 Gateway 动态提供（含插件工具）</li>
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

/* 工具分区网格属性 */
interface ToolSectionGridProps {
  /* 分区定义 */
  section: ToolSection;
  /* 已选工具 ID 列表 */
  selectedIds: string[];
  /* 切换工具选中状态 */
  onToggle: (toolId: string) => void;
  /* 颜色方案 */
  colorScheme: 'green' | 'red';
}

/* 工具分区网格组件，按分区展示工具选择按钮 */
function ToolSectionGrid({ section, selectedIds, onToggle, colorScheme }: ToolSectionGridProps) {
  const isGreen = colorScheme === 'green';
  const selectedBg = isGreen ? 'bg-green-500/20 border-green-500' : 'bg-red-500/20 border-red-500';
  const selectedCheckBg = isGreen ? 'bg-green-500' : 'bg-red-500';
  const selectedTextColor = isGreen ? 'text-green-600' : 'text-red-600';
  const selectedIcon = isGreen ? '✓' : '✕';

  return (
    <div className="mb-3">
      {/* 分区标题 */}
      <p className="text-[12px] text-muted-foreground/70 font-medium mb-2 uppercase tracking-wider">
        {section.label}
      </p>
      <div className="grid grid-cols-2 gap-2">
        {section.tools.map((tool) => {
          const isSelected = selectedIds.includes(tool.id);
          return (
            <button
              key={tool.id}
              type="button"
              onClick={() => onToggle(tool.id)}
              className={`flex items-center gap-2 p-2.5 rounded-xl text-left transition-all ${
                isSelected
                  ? `${selectedBg} border-2`
                  : 'bg-muted border border-border hover:bg-muted/80'
              }`}
            >
              <div
                className={`w-4 h-4 rounded flex items-center justify-center shrink-0 ${
                  isSelected ? `${selectedCheckBg} text-white` : 'bg-muted border border-border'
                }`}
              >
                {isSelected && <span className="text-[10px]">{selectedIcon}</span>}
              </div>
              <div className="flex-1 min-w-0">
                <p className={`text-[12px] font-medium ${isSelected ? selectedTextColor : 'text-foreground'}`}>
                  {tool.name}
                </p>
                <p className="text-[10px] text-muted-foreground truncate">{tool.description}</p>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
