/**
 * 冒险游玩视图的文案辅助：任务状态与步骤文字。
 */
import type { AdventureJob, AdventureNode } from '../../../../../../../../shared/localLlm/adventure';
import { defaultT, type TFunction } from '../../../../../../agent-chat/src/i18n';

// 任务状态文字
export function jobStatusText(job: AdventureJob, t: TFunction = defaultT): string {
  switch (job.status) {
    case 'queued':
    case 'preparing':
      return t('llm.正在准备…');
    case 'waiting':
      return t('llm.模型正在阅读故事…');
    case 'writing':
      return t('llm.正在写段落…');
    case 'choosing':
      return t('llm.正在生成选项…');
    case 'done':
      return t('llm.完成');
    case 'stopped':
      return t('llm.已停止');
    case 'error':
      return t('llm.出错：{{p0}}', { p0: job.error ?? t('llm.未知错误') });
    default:
      return '';
  }
}

// 步骤文字
export function stepText(node: AdventureNode, t: TFunction = defaultT): string {
  if (node.input.kind === 'choice') return t('llm.你选择：{{p0}}', { p0: node.input.text });
  if (node.input.kind === 'action') return t('llm.你：{{p0}}', { p0: node.input.text });
  return '';
}
