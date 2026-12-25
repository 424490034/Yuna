/**
 * 模型发现窗口的文案辅助：数量、显存适配与更新状态。
 */
import type {
  LocalLlmDiscoverFile,
  LocalLlmDiscoverFit,
  LocalLlmModelUpdateNotice,
} from '../../../../../../../shared/localLlm/contracts';
import { defaultT, type TFunction } from '../../../../../agent-chat/src/i18n';

// 数量格式化
export function formatCount(value: number): string {
  return new Intl.NumberFormat('zh-CN').format(value);
}

// 文件内存适配结果文案
export function fitLabel(fit: LocalLlmDiscoverFile['fit'], t: TFunction = defaultT): string {
  switch (fit) {
    case 'fits':
      return t('llm.可放入单张显卡显存');
    case 'partial':
      return t('llm.可能需部分卸载到 CPU / 内存');
    case 'too_large':
      return t('llm.当前显存与内存可能不够');
    default:
      return t('llm.适配情况未知');
  }
}

// 是否运行中的下载状态
export const isActiveDownload = (state: string | undefined): boolean =>
  state === 'queued' || state === 'downloading' || state === 'verifying';

// 显存档位（GB），供推荐筛选切换
export const VRAM_TIERS_GB = [4, 8, 12, 16, 24] as const;

// 本机最大单卡显存对应的默认档位（GB）；无显卡信息取 12
export function defaultTierGb(maxGpuBytes: number): number {
  if (maxGpuBytes <= 0) {
    return 12;
  }
  const gb = maxGpuBytes / (1024 * 1024 * 1024);
  const hit = VRAM_TIERS_GB.find((tier) => tier >= Math.floor(gb));
  return hit ?? 24;
}

// 按档位挑选推荐文件：优先档位内最小的 fits，其次最小的 partial，再次最小已知文件
export function pickRecommendedFile(
  files: LocalLlmDiscoverFile[],
  tierBytes: number,
): LocalLlmDiscoverFile | null {
  const known = files.filter((file) => file.sizeBytes !== null);
  const fits = known
    .filter((file) => file.fit === 'fits' && (file.sizeBytes ?? 0) <= tierBytes)
    .sort((a, b) => (a.sizeBytes ?? 0) - (b.sizeBytes ?? 0));
  if (fits.length > 0) {
    return fits[0];
  }
  const partial = known
    .filter((file) => file.fit === 'partial')
    .sort((a, b) => (a.sizeBytes ?? 0) - (b.sizeBytes ?? 0));
  return partial.length > 0 ? partial[0] : null;
}

// 仓库整体适配徽章：取探测文件中的最好结果
export function repoFitBadge(
  files: LocalLlmDiscoverFile[],
  tierBytes: number,
  t: TFunction = defaultT,
): { label: string; tone: 'success' | 'warning' | 'danger' | 'neutral' } | null {
  if (files.length === 0) {
    return null;
  }
  const best: LocalLlmDiscoverFit = files.some(
    (file) => file.fit === 'fits' && (file.sizeBytes ?? 0) <= tierBytes,
  )
    ? 'fits'
    : files.some((file) => file.fit === 'partial')
      ? 'partial'
      : files.every((file) => file.fit === 'too_large')
        ? 'too_large'
        : 'unknown';
  switch (best) {
    case 'fits':
      return { label: t('llm.能流畅运行'), tone: 'success' };
    case 'partial':
      return { label: t('llm.可能偏紧'), tone: 'warning' };
    case 'too_large':
      return { label: t('llm.显存不够'), tone: 'danger' };
    default:
      return null;
  }
}

// 搜索结果排序：有推荐文件的仓库优先，其次按下载量
export function sortModelsByFit(
  models: Array<{ model: LocalLlmDiscoverModelLike; recommended: LocalLlmDiscoverFile | null }>,
): Array<{ model: LocalLlmDiscoverModelLike; recommended: LocalLlmDiscoverFile | null }> {
  return [...models].sort((a, b) => {
    const aFits = a.recommended?.fit === 'fits' ? 1 : 0;
    const bFits = b.recommended?.fit === 'fits' ? 1 : 0;
    if (aFits !== bFits) {
      return bFits - aFits;
    }
    return b.model.downloads - a.model.downloads;
  });
}

// 排序输入的最小模型形状
export interface LocalLlmDiscoverModelLike {
  // 仓库 ID
  id: string;
  // 下载次数
  downloads: number;
}

// 更新检查状态文案
export function updateStateLabel(
  state: LocalLlmModelUpdateNotice['state'],
  t: TFunction = defaultT,
): string {
  switch (state) {
    case 'update':
      return t('llm.有更新');
    case 'removed':
      return t('llm.上游已移除');
    case 'missing':
      return t('llm.本地文件缺失');
    default:
      return t('llm.无更新');
  }
}
