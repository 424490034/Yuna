/**
 * 模型发现窗口的文案辅助：数量、显存适配与更新状态。
 */
import type {
  LocalLlmDiscoverFile,
  LocalLlmModelUpdateNotice,
} from '../../../../../../../shared/localLlm/contracts';

// 数量格式化
export function formatCount(value: number): string {
  return new Intl.NumberFormat('zh-CN').format(value);
}

// 文件内存适配结果文案
export function fitLabel(fit: LocalLlmDiscoverFile['fit']): string {
  switch (fit) {
    case 'fits':
      return '可放入单张显卡显存';
    case 'partial':
      return '可能需部分卸载到 CPU / 内存';
    case 'too_large':
      return '当前显存与内存可能不够';
    default:
      return '适配情况未知';
  }
}

// 是否运行中的下载状态
export const isActiveDownload = (state: string | undefined): boolean =>
  state === 'queued' || state === 'downloading' || state === 'verifying';

// 更新检查状态文案
export function updateStateLabel(state: LocalLlmModelUpdateNotice['state']): string {
  switch (state) {
    case 'update':
      return '有更新';
    case 'removed':
      return '上游已移除';
    case 'missing':
      return '本地文件缺失';
    default:
      return '无更新';
  }
}
