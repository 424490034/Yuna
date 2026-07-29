import { useMemo, useCallback, type JSX } from 'react';
import type { SkillInfo } from '../types';
import { SkillCard } from './SkillCard';
import { PickerWrapper, CardGrid, EmptyText, ErrorWrapper, RetryButton } from './styles';

// info Skill 选择器 Props
interface SkillPickerProps {
  // info Skills 列表
  skills: SkillInfo[];
  // info 选中 Skill slug 集合
  selected: string[];
  // info 选择变更回调
  onSelectionChange: (selected: string[]) => void;
  // info 是否加载中
  loading?: boolean;
  // info 错误信息
  error?: string | null;
  // info 重试回调
  onRetry?: () => void;
}

// info Skill 卡片网格选择器
// info 支持多选模式，展示 Skill 卡片网格，包含加载态、空态和错误态
export function SkillPicker(props: SkillPickerProps): JSX.Element {
  const { skills, selected, onSelectionChange, loading = false, error = null, onRetry } = props;

  const enabledSkills = useMemo(() => skills.filter((s) => s.enabled), [skills]);

  // info 切换选中状态
  const handleToggle = useCallback(
    (slug: string) => {
      const isSelected = selected.includes(slug);

      if (isSelected) {
        onSelectionChange(selected.filter((s) => s !== slug));
      } else {
        onSelectionChange([...selected, slug]);
      }
    },
    [selected, onSelectionChange],
  );

  // info 加载态
  if (loading) {
    return (
      <PickerWrapper>
        <EmptyText>{'Skills 加载中...'}</EmptyText>
      </PickerWrapper>
    );
  }

  // info 错误态
  if (error) {
    return (
      <PickerWrapper>
        <ErrorWrapper>
          <span>{error}</span>
          {onRetry && <RetryButton onClick={onRetry}>{'重试'}</RetryButton>}
        </ErrorWrapper>
      </PickerWrapper>
    );
  }

  // info 空态
  if (enabledSkills.length === 0) {
    return (
      <PickerWrapper>
        <EmptyText>{'暂无可用 Skills'}</EmptyText>
      </PickerWrapper>
    );
  }

  // info 正常态
  return (
    <PickerWrapper>
      <CardGrid>
        {enabledSkills.map((skill) => (
          <SkillCard
            key={skill.slug}
            skill={skill}
            selected={selected.includes(skill.slug)}
            onClick={handleToggle}
          />
        ))}
      </CardGrid>
    </PickerWrapper>
  );
}
