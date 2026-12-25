/**
 * 工作台派生数据：硬件概况、最近使用与需要注意事项（全部来自真实快照）。
 */
import type { LocalLlmSnapshot } from '../../../../../../../../shared/localLlm/contracts';
import { defaultT, type TFunction } from '../../../../../../agent-chat/src/i18n';
import { formatBytes, formatParameters } from '../../utils/modelFormat';

// 硬件概况行
export interface HardwareRows {
  cpuText: string;
  gpuText: string;
  vramText: string;
  ramText: string;
  tierHint: string;
  maxGpuBytes: number;
}

// 汇总硬件信息
export function buildHardwareRows(snapshot: LocalLlmSnapshot, t: TFunction = defaultT): HardwareRows | null {
  const hw = snapshot.capabilities?.hardware;
  if (!hw) {
    return null;
  }
  const gpu = [...(hw.gpus ?? [])].sort((a, b) => b.memoryBytes - a.memoryBytes)[0] ?? null;
  const maxGpuBytes = gpu ? gpu.memoryBytes : 0;
  const vramGb = maxGpuBytes / (1024 * 1024 * 1024);
  const tierHint =
    vramGb >= 24
      ? t('llm.建议档位：大显存卡 · 可尝试 24–32B 量化模型')
      : vramGb >= 12
        ? t('llm.建议档位：较好（约 12–16 GB 显存）· 7–8B 模型最舒服')
        : vramGb >= 8
          ? t('llm.建议档位：够用（8 GB 显存）· 推荐 3B–4B 小模型')
          : t('llm.建议档位：轻量（≤ 4B 小模型，部分层放内存）');
  return {
    cpuText: t('llm.{{p0}}（{{p1}} 线程）', { p0: hw.cpuModel, p1: hw.logicalCores }),
    gpuText: gpu ? `${gpu.name}` : t('llm.未检测到独立显卡'),
    vramText: gpu ? `${vramGb.toFixed(1)} GB` : '—',
    ramText: t('llm.{{p0}} / {{p1}} GB 可用', {
      p0: (hw.availableMemoryBytes / 1024 ** 3).toFixed(1),
      p1: (hw.totalMemoryBytes / 1024 ** 3).toFixed(1),
    }),
    tierHint,
    maxGpuBytes,
  };
}

// 最近使用行
export interface RecentRow {
  id: string;
  title: string;
  meta: string;
}

// 按最近使用时间列出模型（无时间时回落为前几个本地模型）
export function buildRecentRows(snapshot: LocalLlmSnapshot, t: TFunction = defaultT): RecentRow[] {
  const withTime = snapshot.instances
    .filter((item) => item.lastUsedAt || item.loadedAt)
    .sort((a, b) => {
      const ta = new Date(a.lastUsedAt ?? a.loadedAt ?? 0).getTime();
      const tb = new Date(b.lastUsedAt ?? b.loadedAt ?? 0).getTime();
      return tb - ta;
    });
  if (withTime.length > 0) {
    return withTime.slice(0, 3).map((inst) => {
      const model = snapshot.models.find((m) => m.id === inst.modelId);
      const stamp = inst.lastUsedAt ?? inst.loadedAt ?? '';
      return {
        id: inst.id,
        title: model?.displayName ?? inst.modelId,
        meta: t('llm.{{p0}} · {{p1}}', {
          p0: inst.state === 'unloaded' ? t('llm.已卸载') : t('llm.运行中'),
          p1: stamp.slice(0, 10),
        }),
      };
    });
  }
  return snapshot.models.slice(0, 3).map((m) => ({
    id: m.id,
    title: m.displayName,
    meta: t('llm.{{p0}} · 显存约 {{p1}}', {
      p0: m.quantization ?? '',
      p1: formatBytes(m.estimatedMemoryBytes),
    }).trim(),
  }));
}

// 需要注意的事项
export function buildAttentionItems(snapshot: LocalLlmSnapshot, t: TFunction = defaultT): string[] {
  const items: string[] = [];
  const badModels = snapshot.models.filter((m) => !m.loadable);
  if (badModels.length > 0) {
    items.push(
      t('llm.{{p0}} 个模型文件不完整（如 {{p1}}），不能直接加载', {
        p0: badModels.length,
        p1: badModels[0].displayName,
      }),
    );
  }
  if (snapshot.instances.some((i) => i.state === 'faulted')) {
    items.push(t('llm.有实例处于异常状态，可在模型详情中卸载后重试'));
  }
  if (snapshot.activities.length > 0) {
    items.push(t('llm.有 {{p0}} 个后台任务正在进行中', { p0: snapshot.activities.length }));
  }
  if (items.length === 0) {
    items.push(t('llm.模型文件完整，推理后端与本地接口均可正常使用'));
  }
  return items;
}

// 默认推荐参数说明文本
export function describePreset(
  model: { parameterCount: number | null; contextLength: number | null } | null,
  t: TFunction = defaultT,
): string {
  if (!model) {
    return t('llm.尚未选择模型');
  }
  const ctx = model.contextLength
    ? t('llm.{{p0}}K 原生上下文', { p0: (model.contextLength / 1024).toFixed(0) })
    : t('llm.上下文未知');
  return t('llm.{{p0}} 参数 · {{p1}}', { p0: formatParameters(model.parameterCount), p1: ctx });
}
