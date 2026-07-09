import { useState, useCallback, useMemo, useRef, useEffect } from 'react';
import { EyeOutlined, ThunderboltOutlined } from '@ant-design/icons';
import { useSkillQuickAccess } from '../../../apis/skill';
import type { QuickAccessSkill } from '../../../apis/skill';
import { useArtifactPanelStore } from '../../../stores/artifact-panel';
import styled from 'styled-components';

/* 技能选择器容器 */
const PickerContainer = styled.div`
  position: absolute;
  bottom: 100%;
  left: 0;
  margin-bottom: 0.5rem;
  background: hsl(var(--popover));
  border: 1px solid hsl(var(--border));
  border-radius: 0.75rem;
  box-shadow: var(--shadow-primary);
  width: min(26rem, calc(100vw - 3rem));
  max-height: min(320px, 45vh);
  overflow-y: auto;
  z-index: 80;
`;

/* 搜索输入框 */
const SearchInput = styled.input`
  width: 100%;
  padding: 0.625rem 0.75rem;
  border: none;
  border-bottom: 1px solid hsl(var(--border) / 0.3);
  background: transparent;
  color: hsl(var(--foreground));
  font-size: 0.8125rem;
  transition: background-color var(--duration-fast) var(--ease-out);

  &:focus-visible {
    outline: 2px solid hsl(var(--primary) / 0.55);
    outline-offset: 2px;
  }

  &::placeholder {
    color: hsl(var(--muted-foreground));
  }
`;

/* 技能列表 */
const SkillList = styled.div`
  padding: 0.25rem;
`;

/* 技能优先级分组标题 */
const PriorityTitle = styled.div`
  padding: 0.375rem 0.625rem 0.25rem;
  color: hsl(var(--muted-foreground));
  font-size: 0.6875rem;
  font-weight: 600;
  letter-spacing: 0.04em;
`;

/* 单个技能条目 */
const SkillItem = styled.button<{ $selected: boolean }>`
  display: flex;
  align-items: center;
  gap: 0.5rem;
  width: 100%;
  padding: 0.5rem 0.625rem;
  border: none;
  border-radius: 0.375rem;
  background: ${(props) =>
    props.$selected ? 'hsl(var(--primary) / 0.15)' : 'transparent'};
  color: hsl(var(--foreground));
  font-size: 0.8125rem;
  cursor: pointer;
  text-align: left;
  transition:
    background-color var(--duration-fast) var(--ease-out),
    color var(--duration-fast) var(--ease-out);

  &:focus-visible {
    outline: 2px solid hsl(var(--primary) / 0.55);
    outline-offset: 2px;
  }

  &:hover {
    background: ${(props) =>
      props.$selected
        ? 'hsl(var(--primary) / 0.2)'
        : 'hsl(var(--muted) / 0.3)'};
  }
`;

/* 技能主信息 */
const SkillMain = styled.span`
  display: flex;
  min-width: 0;
  flex: 1;
  flex-direction: column;
  gap: 0.125rem;
`;

/* 技能元信息行 */
const SkillMeta = styled.span`
  display: inline-flex;
  align-items: center;
  gap: 0.375rem;
  min-width: 0;
`;

/* 技能优先级标识 */
const SkillPriority = styled.span<{ $priority?: 'P0' | 'P1' }>`
  flex-shrink: 0;
  border-radius: 9999px;
  border: 1px solid
    ${(props) =>
      props.$priority === 'P0'
        ? 'hsl(var(--primary) / 0.32)'
        : 'hsl(var(--border))'};
  padding: 0.0625rem 0.375rem;
  color: ${(props) =>
    props.$priority === 'P0'
      ? 'hsl(var(--primary))'
      : 'hsl(var(--muted-foreground))'};
  font-size: 0.625rem;
  font-weight: 700;
`;

/* 技能预览按钮 */
const PreviewButton = styled.button`
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 1.75rem;
  height: 1.75rem;
  border: none;
  border-radius: 0.375rem;
  background: transparent;
  color: hsl(var(--muted-foreground));
  cursor: pointer;
  transition:
    background-color var(--duration-fast) var(--ease-out),
    color var(--duration-fast) var(--ease-out);

  &:focus-visible {
    outline: 2px solid hsl(var(--primary) / 0.55);
    outline-offset: 2px;
  }

  &:hover {
    background: hsl(var(--primary) / 0.1);
    color: hsl(var(--primary));
  }
`;

/* 技能名称 */
const SkillName = styled.span`
  font-weight: 500;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

/* 技能来源 */
const SkillSource = styled.span`
  font-size: 0.6875rem;
  color: hsl(var(--muted-foreground));
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

/* 空状态 */
const EmptyState = styled.div`
  padding: 1.5rem;
  text-align: center;
  color: hsl(var(--muted-foreground));
  font-size: 0.8125rem;
`;

/* 技能标签（已选中时显示） */
const SelectedSkillTag = styled.span`
  display: inline-flex;
  align-items: center;
  gap: 0.25rem;
  padding: 0.125rem 0.5rem;
  border-radius: 9999px;
  background: hsl(var(--primary) / 0.15);
  color: hsl(var(--primary));
  font-size: 0.6875rem;
  font-weight: 500;
`;

/* 技能选择器容器属性 */
const containerStyle = { position: 'relative', flexShrink: 0 } as const;

/* 技能预览目标扩展名 */
const MARKDOWN_EXT = '.md';

/* 构建技能预览文件名 */
function buildSkillPreviewFileName(skill: QuickAccessSkill): string {
  return `${skill.name || skill.id}-SKILL.md`;
}

/* 构建技能 token 预览内容 */
function buildSkillPreviewContent(skill: QuickAccessSkill): string {
  const title = `# /${skill.name || skill.id}`;
  const priority = `优先级：${skill.priority}`;
  const source = `来源：${skill.sourceLabel || skill.source || '未知'}`;
  const description = skill.description
    ? `说明：${skill.description}`
    : undefined;
  const tokenPreview = skill.tokenPreview
    ? `\n## Token 预览\n\n${skill.tokenPreview}`
    : '';
  return (
    [title, priority, source, description].filter(Boolean).join('\n\n') +
    tokenPreview
  );
}

/* 根据优先级分组快捷技能 */
function groupSkillsByPriority(skills: QuickAccessSkill[]) {
  return [
    {
      priority: 'P0' as const,
      label: 'P0 核心技能',
      items: skills.filter((skill) => skill.priority === 'P0'),
    },
    {
      priority: 'P1' as const,
      label: 'P1 扩展技能',
      items: skills.filter((skill) => skill.priority !== 'P0'),
    },
  ].filter((group) => group.items.length > 0);
}

/* SkillPicker 组件属性 */
interface SkillPickerProps {
  /* 已选中的技能 ID 列表 */
  selectedSkills: string[];
  /* 选择变更回调 */
  onChange: (skills: string[]) => void;
  /* 是否禁用 */
  disabled?: boolean;
}

/* 聊天技能选择器组件 */
export function SkillPicker({
  selectedSkills,
  onChange,
  disabled,
}: SkillPickerProps) {
  /* 下拉菜单是否打开 */
  const [open, setOpen] = useState(false);
  /* 搜索关键词 */
  const [query, setQuery] = useState('');
  /* 容器引用 */
  const containerRef = useRef<HTMLDivElement>(null);

  /* 获取快捷技能列表 */
  const [skillsResponse, skillsFetch] = useSkillQuickAccess();

  /* 打开 Artifact 预览面板 */
  const openPreview = useArtifactPanelStore((s) => s.openPreview);

  /* 可选技能列表 */
  const skills = useMemo(
    () => skillsResponse.data?.skills ?? [],
    [skillsResponse.data?.skills],
  );

  /* 过滤后的技能列表 */
  const filteredSkills = useMemo(() => {
    if (!query.trim()) return skills;
    const lower = query.toLowerCase();
    return skills.filter(
      (skill) =>
        skill.name.toLowerCase().includes(lower) ||
        skill.id.toLowerCase().includes(lower) ||
        (skill.description ?? '').toLowerCase().includes(lower) ||
        (skill.sourceLabel ?? skill.source ?? '').toLowerCase().includes(lower),
    );
  }, [skills, query]);

  /* 按 P0/P1 分组后的技能列表 */
  const groupedSkills = useMemo(
    () => groupSkillsByPriority(filteredSkills),
    [filteredSkills],
  );

  /* 打开菜单时加载技能列表 */
  const handleOpen = useCallback(() => {
    if (disabled) return;
    setOpen(true);
    if (skills.length === 0) {
      skillsFetch().catch(() => {});
    }
  }, [disabled, skills.length, skillsFetch]);

  /* 切换技能选中状态 */
  const toggleSkill = useCallback(
    (skillId: string) => {
      if (selectedSkills.includes(skillId)) {
        onChange(selectedSkills.filter((id) => id !== skillId));
      } else {
        onChange([...selectedSkills, skillId]);
      }
    },
    [selectedSkills, onChange],
  );

  /* 预览技能 token 内容 */
  const handlePreviewSkill = useCallback(
    (skill: QuickAccessSkill) => {
      openPreview({
        filePath: skill.manifestPath || skill.baseDir || skill.id,
        fileName: buildSkillPreviewFileName(skill),
        ext: MARKDOWN_EXT,
        mimeType: 'text/markdown',
        contentType: 'document',
        fullContent: buildSkillPreviewContent(skill),
      });
      setOpen(false);
      setQuery('');
    },
    [openPreview],
  );

  /* 点击外部关闭 */
  useEffect(() => {
    if (!open) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
        setQuery('');
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [open]);

  return (
    <div ref={containerRef} style={containerStyle}>
      <IconButtonStyled
        type="button"
        aria-label={open ? '关闭技能选择器' : '打开技能选择器'}
        aria-expanded={open}
        aria-controls="chat-skill-picker-panel"
        $active={selectedSkills.length > 0}
        onClick={
          open
            ? () => {
                setOpen(false);
                setQuery('');
              }
            : handleOpen
        }
        disabled={disabled}
        title="选择技能"
      >
        <ThunderboltOutlined aria-hidden="true" />
        {selectedSkills.length > 0 && (
          <SelectedSkillTag>{selectedSkills.length}</SelectedSkillTag>
        )}
      </IconButtonStyled>

      {open && (
        <PickerContainer
          id="chat-skill-picker-panel"
          role="dialog"
          aria-label="选择聊天技能"
        >
          <SearchInput
            placeholder="搜索技能…"
            name="skill-search"
            aria-label="搜索技能"
            autoComplete="off"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            autoFocus
          />
          <SkillList
            role="listbox"
            aria-label="可选技能"
            aria-multiselectable="true"
          >
            {filteredSkills.length === 0 ? (
              <EmptyState>
                {skills.length === 0 ? '暂无可用技能' : '未找到匹配的技能'}
              </EmptyState>
            ) : (
              groupedSkills.map((group) => (
                <div key={group.priority}>
                  <PriorityTitle>{group.label}</PriorityTitle>
                  {group.items.map((skill) => (
                    <SkillItem
                      key={skill.id}
                      type="button"
                      role="option"
                      aria-selected={selectedSkills.includes(skill.id)}
                      $selected={selectedSkills.includes(skill.id)}
                      onClick={() => toggleSkill(skill.id)}
                    >
                      <SkillMain>
                        <SkillMeta>
                          <SkillPriority $priority={skill.priority}>
                            {skill.priority}
                          </SkillPriority>
                          <SkillName>{skill.name}</SkillName>
                        </SkillMeta>
                        {(skill.sourceLabel || skill.source) && (
                          <SkillSource>
                            {skill.sourceLabel || skill.source}
                          </SkillSource>
                        )}
                      </SkillMain>
                      <PreviewButton
                        type="button"
                        title="预览 Skill token"
                        aria-label={`预览 ${skill.name} 技能 token`}
                        onClick={(event) => {
                          event.preventDefault();
                          event.stopPropagation();
                          handlePreviewSkill(skill);
                        }}
                      >
                        <EyeOutlined
                          aria-hidden="true"
                          style={{ fontSize: 13 }}
                        />
                      </PreviewButton>
                    </SkillItem>
                  ))}
                </div>
              ))
            )}
          </SkillList>
        </PickerContainer>
      )}
    </div>
  );
}

/* 技能按钮样式 */
const IconButtonStyled = styled.button<{ $active?: boolean }>`
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 2.5rem;
  height: 2.5rem;
  flex-shrink: 0;
  gap: 0.25rem;
  background: none;
  border: none;
  padding: 0;
  cursor: pointer;
  color: ${(props) =>
    props.$active ? 'hsl(var(--primary))' : 'hsl(var(--muted-foreground))'};
  border-radius: 9999px;
  transition:
    background-color var(--duration-fast) var(--ease-out),
    color var(--duration-fast) var(--ease-out);

  svg {
    display: block;
    width: 1rem;
    height: 1rem;
    flex-shrink: 0;
  }

  &:focus-visible {
    outline: 2px solid hsl(var(--primary) / 0.55);
    outline-offset: 2px;
  }

  &:hover {
    background: hsl(var(--muted) / 0.3);
    color: hsl(var(--primary));
  }

  &:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }
`;
