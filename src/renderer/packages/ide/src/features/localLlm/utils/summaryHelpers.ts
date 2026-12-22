/**
 * 模型库汇总栏文案辅助：硬件摘要与活动目标名。
 */
import type {
  LocalLlmActivity,
  LocalLlmModelSummary,
  LocalLlmSnapshot,
} from '../../../../../../../shared/localLlm/contracts';
import { formatBytes } from './modelFormat';

// 硬件摘要文案
export function describeHardware(snapshot: LocalLlmSnapshot): string | null {
  // 未就绪快照没有硬件信息
  const capabilities = snapshot.capabilities;
  if (!capabilities) {
    return null;
  }
  // 有显卡时展示首块显卡的名称与显存
  const gpu = capabilities.hardware.gpus[0];
  if (gpu) {
    return `${gpu.name} · ${formatBytes(gpu.memoryBytes)}`;
  }
  // 无显卡时展示 CPU 与系统内存
  return `${capabilities.hardware.cpuModel} · ${formatBytes(capabilities.hardware.totalMemoryBytes)}`;
}

// 从模型或实例中解析派生操作的目标展示名
export function resolveActivityTarget(
  activity: LocalLlmActivity,
  models: LocalLlmModelSummary[],
  snapshot: LocalLlmSnapshot,
): string | null {
  if (!activity.targetId) {
    return null;
  }
  // 先按模型 ID 查找
  const model = models.find((item) => item.id === activity.targetId);
  if (model) {
    return model.displayName;
  }
  // 再按实例 ID 反查所属模型
  const instance = snapshot.instances.find((item) => item.id === activity.targetId);
  if (!instance) {
    return null;
  }
  return models.find((item) => item.id === instance.modelId)?.displayName ?? null;
}
