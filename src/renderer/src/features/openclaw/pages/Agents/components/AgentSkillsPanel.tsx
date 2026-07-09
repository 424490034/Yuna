/**
 * Agent 技能配置面板
 * 配置 Agent 可使用的技能列表
 */
import { useCallback, useState, useEffect, useRef } from 'react';
import {
  ThunderboltOutlined,
  CheckOutlined,
  SearchOutlined,
  InfoCircleOutlined,
  LoadingOutlined,
} from '@ant-design/icons';
import { Button } from '../../../components/ui/button';
import { Input } from '../../../components/ui/input';
import { Label } from '../../../components/ui/label';
import { useAgentsStore } from '../../../stores/agents';
import { useAgentEdit } from '../../../apis/agent';
import { useRequest } from '../../../../../hooks/useRequest';
import { NodeIPCServerUrl } from '../../../../../consts/request';
import { useMessage } from '../../../../../hooks/useMessage';
import type { AgentDetail } from '../../../types/agent';

const labelClasses = 'text-[14px] text-foreground/80 font-bold mb-2 block';
const inputClasses =
  'h-[44px] rounded-xl font-mono text-[13px] bg-muted border-border focus-visible:ring-2 focus-visible:ring-blue-500/50 focus-visible:border-blue-500 shadow-sm transition-all text-foreground placeholder:text-foreground/40';

/* 技能信息接口 */
interface SkillInfo {
  id: string;
  name: string;
  description: string;
  category?: string;
  version?: string;
  author?: string;
  enabled: boolean;
}

/* 技能列表响应 */
interface SkillListResponse {
  success: boolean;
  error?: string;
  results?: SkillInfo[];
}

interface AgentSkillsPanelProps {
  agent: AgentDetail;
}

export function AgentSkillsPanel({ agent }: AgentSkillsPanelProps) {
  const { success, error } = useMessage();
  const setAgentDetail = useAgentsStore((s) => s.setAgentDetail);
  const [, editAgentRefetch] = useAgentEdit();

  /* 技能列表请求hook（手动触发） */
  const [, skillListFetch] = useRequest<SkillListResponse>(
    {
      url: NodeIPCServerUrl.OpenClawSkillsList,
      method: 'get',
    },
    { manual: true },
  );
  /* 存储fetch函数引用 */
  const skillListFetchRef = useRef(skillListFetch);
  skillListFetchRef.current = skillListFetch;

  const [skills, setSkills] = useState<string[]>(agent.skills ?? []);
  const [saving, setSaving] = useState(false);
  const [hasChanges, setHasChanges] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [availableSkills, setAvailableSkills] = useState<SkillInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  /* 加载技能列表 */
  useEffect(() => {
    const loadSkills = async () => {
      setLoading(true);
      setLoadError(null);
      try {
        const response = await skillListFetchRef.current();
        const data = response.data;
        if (data.success === false) {
          throw new Error(data.error || '获取技能列表失败');
        }

        /* 转换技能数据格式 */
        const skillList = (data.results ?? []).map((skill) => ({
          id: skill.id,
          name: skill.name || skill.id,
          description: skill.description || '',
          category: skill.category ?? '其他',
          version: skill.version,
          author: skill.author,
          enabled: skill.enabled,
        }));
        setAvailableSkills(skillList);
      } catch (err) {
        setLoadError(String(err));
      } finally {
        setLoading(false);
      }
    };
    void loadSkills();
  }, []);

  /* 切换技能选择 */
  const toggleSkill = useCallback((skillId: string) => {
    setSkills((prev) => {
      const exists = prev.includes(skillId);
      const updated = exists
        ? prev.filter((id) => id !== skillId)
        : [...prev, skillId];
      return updated;
    });
    setHasChanges(true);
  }, []);

  /* 全选/取消全选 */
  const toggleAll = useCallback(
    (select: boolean) => {
      setSkills(select ? availableSkills.map((s) => s.id) : []);
      setHasChanges(true);
    },
    [availableSkills],
  );

  /* 保存配置 */
  const handleSave = useCallback(async () => {
    if (!hasChanges) return;
    setSaving(true);
    try {
      const response = await editAgentRefetch({
        data: { agentId: agent.id, skills },
      });
      const responseData = response.data;
      if (responseData.success === false) {
        throw new Error(responseData.error || '更新技能配置失败');
      }
      if (responseData.agent) {
        setAgentDetail(responseData.agent);
      }
      success('技能配置已保存');
      setHasChanges(false);
    } catch (err) {
      error(`保存失败: ${String(err)}`);
    } finally {
      setSaving(false);
    }
  }, [
    agent.id,
    hasChanges,
    skills,
    editAgentRefetch,
    setAgentDetail,
    success,
    error,
  ]);

  /* 过滤技能列表 */
  const filteredSkills = availableSkills.filter(
    (skill) =>
      skill.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      skill.id.toLowerCase().includes(searchQuery.toLowerCase()) ||
      skill.description.toLowerCase().includes(searchQuery.toLowerCase()),
  );

  /* 按类别分组 */
  const groupedSkills = filteredSkills.reduce(
    (acc, skill) => {
      const category = skill.category ?? '其他';
      if (!acc[category]) acc[category] = [];
      acc[category].push(skill);
      return acc;
    },
    {} as Record<string, SkillInfo[]>,
  );

  const selectedCount = skills.length;
  const totalCount = availableSkills.length;

  /* 加载中状态 */
  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center py-12 space-y-4">
        <LoadingOutlined
          style={{ fontSize: 32, color: 'hsl(var(--muted-foreground))' }}
        />
        <p className="text-[14px] text-muted-foreground">正在加载技能列表...</p>
      </div>
    );
  }

  /* 加载错误状态 */
  if (loadError) {
    return (
      <div className="flex flex-col items-center justify-center py-12 space-y-4">
        <div className="p-3 rounded-full bg-red-500/10">
          <InfoCircleOutlined
            style={{ fontSize: 24, color: 'hsl(var(--red-500))' }}
          />
        </div>
        <p className="text-[14px] text-red-500">加载技能列表失败</p>
        <p className="text-[12px] text-muted-foreground">{loadError}</p>
        <Button
          variant="outline"
          size="sm"
          onClick={() => window.location.reload()}
          className="h-[32px] px-4 rounded-lg"
        >
          重试
        </Button>
      </div>
    );
  }

  /* 无技能状态 */
  if (availableSkills.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-12 space-y-4">
        <div className="p-3 rounded-full bg-blue-500/10">
          <ThunderboltOutlined
            style={{ fontSize: 24, color: 'hsl(var(--blue-500))' }}
          />
        </div>
        <p className="text-[14px] text-muted-foreground">暂无可用技能</p>
        <p className="text-[12px] text-muted-foreground/60">
          请先在技能管理中安装技能
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* 搜索和统计 */}
      <div className="flex items-center gap-4">
        <div className="relative flex-1">
          <SearchOutlined
            style={{
              position: 'absolute',
              left: 14,
              top: '50%',
              transform: 'translateY(-50%)',
              fontSize: 14,
              color: 'hsl(var(--muted-foreground))',
            }}
          />
          <Input
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            placeholder="搜索技能..."
            aria-label="搜索技能"
            className={`${inputClasses} pl-10`}
          />
        </div>
        <div className="flex items-center gap-2 text-[13px] text-muted-foreground">
          <span className="font-medium text-blue-500">{selectedCount}</span>
          <span>/</span>
          <span>{totalCount}</span>
          <span>已选择</span>
        </div>
      </div>

      {/* 快捷操作 */}
      <div className="flex items-center gap-2">
        <Button
          variant="outline"
          size="sm"
          onClick={() => toggleAll(true)}
          className="h-[32px] px-3 rounded-lg text-[12px]"
        >
          全选
        </Button>
        <Button
          variant="outline"
          size="sm"
          onClick={() => toggleAll(false)}
          className="h-[32px] px-3 rounded-lg text-[12px]"
        >
          清空
        </Button>
      </div>

      {/* 技能列表 */}
      <div className="space-y-4">
        {Object.entries(groupedSkills).map(([category, categorySkills]) => (
          <div key={category} className="space-y-2">
            <Label className={labelClasses}>{category}</Label>
            <div className="grid grid-cols-2 gap-2">
              {categorySkills.map((skill) => {
                const isSelected = skills.includes(skill.id);
                return (
                  <button
                    key={skill.id}
                    type="button"
                    onClick={() => toggleSkill(skill.id)}
                    aria-pressed={isSelected}
                    aria-label={`${skill.name}, ${isSelected ? '已选择' : '未选择'}`}
                    className={`flex items-start gap-3 p-3 rounded-xl text-left transition-all focus:outline-none focus:ring-2 focus:ring-blue-500 ${
                      isSelected
                        ? 'bg-blue-500/20 border-2 border-blue-500 shadow-md'
                        : 'bg-muted border border-border hover:bg-muted/80'
                    }`}
                  >
                    <div
                      className={`h-5 w-5 rounded-md flex items-center justify-center flex-shrink-0 mt-0.5 ${
                        isSelected
                          ? 'bg-blue-500 text-white'
                          : 'bg-muted border border-border'
                      }`}
                    >
                      {isSelected && <CheckOutlined style={{ fontSize: 10 }} />}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <ThunderboltOutlined
                          style={{
                            fontSize: 14,
                            color: isSelected
                              ? 'hsl(var(--blue-500))'
                              : 'hsl(var(--muted-foreground))',
                          }}
                        />
                        <p
                          className={`text-[14px] font-medium truncate ${
                            isSelected ? 'text-blue-600' : 'text-foreground'
                          }`}
                        >
                          {skill.name}
                        </p>
                      </div>
                      <p className="text-[12px] text-muted-foreground mt-1 line-clamp-2">
                        {skill.description}
                      </p>
                      <p className="text-[11px] text-muted-foreground/60 font-mono mt-1">
                        {skill.id}
                        {skill.version && ` @ ${skill.version}`}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        ))}

        {filteredSkills.length === 0 && (
          <div className="p-6 rounded-xl bg-muted border border-dashed border-border text-center text-muted-foreground text-[13px]">
            未找到匹配的技能
          </div>
        )}
      </div>

      {/* 说明卡片 */}
      <div className="p-4 rounded-xl bg-blue-500/5 border border-blue-500/20">
        <p className="text-[13px] text-blue-600/80 font-medium mb-2">
          <InfoCircleOutlined style={{ marginRight: 6 }} />
          技能说明
        </p>
        <ul className="text-[12px] text-muted-foreground space-y-1.5">
          <li>• 技能定义了 Agent 可以执行的操作类型</li>
          <li>• 留空则继承全局技能配置</li>
          <li>• 选择过多技能可能增加响应时间</li>
          <li>• 建议根据使用场景选择必要技能</li>
        </ul>
      </div>

      {/* 保存按钮 */}
      <div className="flex justify-end pt-4 border-t border-border">
        <Button
          onClick={() => void handleSave()}
          disabled={!hasChanges || saving}
          aria-busy={saving}
          aria-label={saving ? '正在保存技能配置' : '保存技能配置'}
          className="h-[44px] px-6 rounded-xl bg-blue-500 hover:bg-blue-600 text-white font-medium shadow-lg shadow-blue-500/20 disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {saving ? '保存中...' : '保存配置'}
        </Button>
      </div>
    </div>
  );
}
