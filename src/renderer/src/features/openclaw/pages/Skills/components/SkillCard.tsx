/**
 * 技能卡片组件
 * 展示单个技能的信息和操作开关
 */
import { useCallback } from 'react';
import {
  LockOutlined,
  AppstoreAddOutlined,
} from '@ant-design/icons';
import { Badge } from '../../../components/ui/badge';
import { Switch } from '../../../components/ui/switch';
import type { Skill } from '../../../types/skill';
import { resolveSkillSourceLabel } from '../utils/skill-helpers';

/* 技能卡片属性 */
interface SkillCardProps {
  /* 技能数据 */
  skill: Skill;
  /* 点击回调 */
  onClick: (skill: Skill) => void;
  /* 切换启用/禁用回调 */
  onToggle: (skillId: string, enable: boolean) => void;
}

/* 技能卡片组件 */
export function SkillCardItem({ skill, onClick, onToggle }: SkillCardProps) {
  /* 处理开关切换 */
  const handleCheckedChange = useCallback(
    (checked: boolean) => {
      onToggle(skill.id, checked);
    },
    [skill.id, onToggle],
  );

  return (
    <div
      className="group flex flex-row items-center justify-between py-3.5 px-3 rounded-xl hover:bg-muted transition-colors cursor-pointer border-b border-border last:border-0"
      onClick={() => onClick(skill)}
    >
      <div className="flex items-start gap-4 flex-1 overflow-hidden pr-4">
        <div className="h-10 w-10 shrink-0 flex items-center justify-center text-2xl bg-muted border border-border rounded-xl overflow-hidden">
          {skill.icon || '🧩'}
        </div>
        <div className="flex flex-col overflow-hidden">
          <div className="flex items-center gap-2 mb-1">
            <h3 className="text-[15px] font-semibold text-foreground truncate">
              {skill.name}
            </h3>
            {skill.isCore ? (
              <LockOutlined
                style={{ fontSize: 12 }}
                className="text-muted-foreground"
              />
            ) : skill.isBundled ? (
              <AppstoreAddOutlined
                style={{ fontSize: 12 }}
                className="text-blue-500/70"
              />
            ) : null}
            {skill.slug && skill.slug !== skill.name ? (
              <span className="text-[11px] font-mono px-1.5 py-0.5 rounded border border-border text-muted-foreground">
                {skill.slug}
              </span>
            ) : null}
          </div>
          <p className="text-[13.5px] text-muted-foreground line-clamp-1 pr-6 leading-relaxed">
            {skill.description}
          </p>
          <div className="mt-1 flex items-center gap-2 text-[11px] text-foreground/55">
            <Badge
              variant="secondary"
              className="px-1.5 py-0 h-5 text-[10px] font-medium bg-muted border-0 shadow-none"
            >
              {resolveSkillSourceLabel(skill)}
            </Badge>
            <span className="truncate font-mono">
              {skill.baseDir || '路径不可用'}
            </span>
          </div>
        </div>
      </div>
      <div
        className="flex items-center gap-6 shrink-0"
        onClick={(e) => e.stopPropagation()}
      >
        {skill.version && (
          <span className="text-[13px] font-mono text-muted-foreground">
            v{skill.version}
          </span>
        )}
        <Switch
          checked={skill.enabled}
          onCheckedChange={handleCheckedChange}
          disabled={skill.isCore}
        />
      </div>
    </div>
  );
}
