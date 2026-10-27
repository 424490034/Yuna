// info [P4 待删除] 当前无引用：Edge 侧栏已切换 yuna 面板，技能选择器保留至 P4 清理
import { useCallback, useMemo, type JSX } from 'react';
import { useEdgeAISkills } from '../../../../../apis/aiRuntime/edge';
import type { SkillInfo } from '../../../../../components/ai/shared/types';
import { SkillPicker } from '../../../../../components/ai/shared';

// info EdgeSkillPicker Props
interface EdgeSkillPickerProps {
  // info 选中 Skill slug
  selected: string[];
  // info 选择变更回调（单选模式仅传单个 slug 的数组）
  onSelectionChange: (selected: string[]) => void;
}

// info Edge Skill 图标映射
const SKILL_ICON_MAP: Record<string, string> = {
  summarize: '📝',
  translate: '🌐',
  extract: '📋',
  compare: '⚖️',
};

// info Edge 场景 Skills 默认列表（API 不可用时的降级数据）
const DEFAULT_EDGE_SKILLS: SkillInfo[] = [
  { slug: 'summarize', name: '总结网页', description: '智能提取网页核心内容', enabled: true },
  { slug: 'translate', name: '翻译网页', description: '将页面内容翻译为目标语言', enabled: true },
  { slug: 'extract', name: '提取要点', description: '提取页面关键信息与数据', enabled: true },
  { slug: 'compare', name: '跨页对比', description: '对比当前页面与其他页面内容', enabled: true },
];

// info Edge 专属单选 Skill 选择器
// info 从 API 加载 Skills 列表，提供单选用图标卡片的 Skill 选择
export function EdgeSkillPicker(props: EdgeSkillPickerProps): JSX.Element {
  const { selected, onSelectionChange } = props;

  // info 查询 Skills 列表
  const [{ data, loading, error }, refetch] = useEdgeAISkills();

  // info 解析 Skills 数据
  const skills = useMemo<SkillInfo[]>(() => {
    if (data?.data?.skills && data.data.skills.length > 0) {
      return data.data.skills.map((s: SkillInfo) => ({
        ...s,
        enabled: s.enabled !== false,
      }));
    }

    // info 降级数据
    return DEFAULT_EDGE_SKILLS;
  }, [data]);

  // info 添加 Emoji 图标
  const skillsWithIcons = useMemo<SkillInfo[]>(() => {
    return skills.map((skill) => ({
      ...skill,
      name: `${SKILL_ICON_MAP[skill.slug] ?? '📌'} ${skill.name}`,
    }));
  }, [skills]);

  // info 单选模式：选择互斥
  const handleSelectionChange = useCallback(
    (newSelected: string[]) => {
      // info 如果新选中为空，清空
      if (newSelected.length === 0) {
        onSelectionChange([]);
        return;
      }

      // info 选择最后选中的项（单选）
      const lastSelected = newSelected[newSelected.length - 1];
      const isCurrentSelected = selected.includes(lastSelected);

      // info 如果点击已选中的，取消选择；否则单选该项
      if (isCurrentSelected) {
        onSelectionChange([]);
      } else {
        onSelectionChange([lastSelected]);
      }
    },
    [selected, onSelectionChange],
  );

  // info 重试回调
  const handleRetry = useCallback(() => {
    void refetch();
  }, [refetch]);

  return (
    <SkillPicker
      skills={skillsWithIcons}
      selected={selected}
      onSelectionChange={handleSelectionChange}
      loading={loading}
      error={error ? 'Skills 加载失败' : null}
      onRetry={handleRetry}
    />
  );
}
