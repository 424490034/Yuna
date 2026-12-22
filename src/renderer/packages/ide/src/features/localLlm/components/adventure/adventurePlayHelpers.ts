/**
 * 冒险游玩视图的文案辅助：任务状态与步骤文字。
 */
import type { AdventureJob, AdventureNode } from '../../../../../../../../shared/localLlm/adventure';

// 任务状态文字
export function jobStatusText(job: AdventureJob): string {
  switch (job.status) {
    case 'queued':
    case 'preparing':
      return '正在准备…';
    case 'waiting':
      return '模型正在阅读故事…';
    case 'writing':
      return '正在写段落…';
    case 'choosing':
      return '正在生成选项…';
    case 'done':
      return '完成';
    case 'stopped':
      return '已停止';
    case 'error':
      return `出错：${job.error ?? '未知错误'}`;
    default:
      return '';
  }
}

// 步骤文字
export function stepText(node: AdventureNode): string {
  if (node.input.kind === 'choice') return `你选择：${node.input.text}`;
  if (node.input.kind === 'action') return `你：${node.input.text}`;
  return '';
}
