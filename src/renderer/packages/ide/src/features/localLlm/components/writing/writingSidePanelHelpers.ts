/**
 * Writing 侧栏的选项常量与文案辅助。
 */
import type { WritingSceneStatus } from '../../../../../../../../shared/localLlm/writing';
import type { ScenePatch } from '../../hooks/useWritingOutlineActions';

// 场景字段补丁别名
export type SceneFieldPatch = ScenePatch;

// 场景状态选项
export const STATUS_OPTIONS: { value: WritingSceneStatus; label: string }[] = [
  { value: 'idea', label: '构思' },
  { value: 'beats', label: '节拍' },
  { value: 'draft', label: '草稿' },
  { value: 'revised', label: '修订' },
];

// 命中原因文案
export function reasonLabel(reason: string): string {
  if (reason === 'always') return '常驻';
  if (reason === 'pov') return '视角人物';
  if (reason === 'present') return '在场';
  if (reason === 'sticky') return '固定带入';
  if (reason.startsWith('trigger: ')) return `关键词 ${reason.slice('trigger: '.length)}`;
  if (reason.startsWith('via: ')) return `由 ${reason.slice('via: '.length)} 带出`;
  return reason;
}
