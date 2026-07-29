import { useCallback, type JSX } from 'react';
import type { SkillInfo } from '../types';
import { SkillCardWrapper, SkillIcon, SkillName, SkillDesc } from './styles';

// info Skill 卡片 Props
interface SkillCardProps {
  // info Skill 数据
  skill: SkillInfo;
  // info 是否选中
  selected: boolean;
  // info 点击回调
  onClick: (slug: string) => void;
}

// info 获取 Skill 对应图标
function getSkillIcon(slug: string): string {
  if (slug.includes('summarize') || slug.includes('summary')) return '📝';
  if (slug.includes('translate') || slug.includes('translation')) return '🌐';
  if (slug.includes('extract') || slug.includes('keypoint')) return '📋';
  if (slug.includes('compare') || slug.includes('diff')) return '⚖️';

  return '🔧';
}

// info 单个 Skill 卡片组件
export function SkillCard(props: SkillCardProps): JSX.Element {
  const { skill, selected, onClick } = props;

  const handleClick = useCallback(() => {
    onClick(skill.slug);
  }, [onClick, skill.slug]);

  return (
    <SkillCardWrapper
      $selected={selected}
      onClick={handleClick}
      role="checkbox"
      aria-checked={selected}
    >
      <SkillIcon>{getSkillIcon(skill.slug)}</SkillIcon>
      <SkillName>{skill.name}</SkillName>
      <SkillDesc>{skill.description}</SkillDesc>
    </SkillCardWrapper>
  );
}
