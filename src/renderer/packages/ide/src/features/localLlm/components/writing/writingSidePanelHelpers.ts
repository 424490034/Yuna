/**
 * Writing 侧栏的选项常量与文案辅助。
 */
import type { WritingSceneStatus } from '../../../../../../../../shared/localLlm/writing';
import type { ScenePatch } from '../../hooks/useWritingOutlineActions';
import { defaultT, type TFunction } from '../../../../../../agent-chat/src/i18n';

// 场景字段补丁别名
export type SceneFieldPatch = ScenePatch;

// 场景状态选项
export const STATUS_OPTIONS: { value: WritingSceneStatus; labelKey: string }[] = [
  { value: 'idea', labelKey: 'llm.构思' },
  { value: 'beats', labelKey: 'llm.节拍' },
  { value: 'draft', labelKey: 'llm.草稿' },
  { value: 'revised', labelKey: 'llm.修订' },
];

// 命中原因文案
export function reasonLabel(reason: string, t: TFunction = defaultT): string {
  if (reason === 'always') return t('llm.常驻');
  if (reason === 'pov') return t('llm.视角人物');
  if (reason === 'present') return t('llm.在场');
  if (reason === 'sticky') return t('llm.固定带入');
  if (reason.startsWith('trigger: ')) {
    return t('llm.关键词 {{p0}}', { p0: reason.slice('trigger: '.length) });
  }
  if (reason.startsWith('via: ')) {
    return t('llm.由 {{p0}} 带出', { p0: reason.slice('via: '.length) });
  }
  return reason;
}
