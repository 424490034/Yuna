/**
 * 顶栏状态胶囊：模块状态 + 运行实例 + 进行中活动摘要。
 */
import type { ReactElement } from 'react';
import type { LocalLlmSnapshot } from '../../../../../../../../shared/localLlm/contracts';
import {
  StatusDot,
  StatusPill,
} from '../../theme/plinthShell.styles';

// 状态胶囊属性
interface TopStatusPillProps {
  // 当前快照
  snapshot: LocalLlmSnapshot;
}

// 顶栏状态胶囊
export function TopStatusPill({ snapshot }: TopStatusPillProps): ReactElement {
  // 已加载实例（非卸载态）
  const running = snapshot.instances.filter((instance) => instance.state !== 'unloaded');
  // 就绪实例
  const ready = running.find((instance) => instance.state === 'ready') ?? running[0] ?? null;
  // 活动数量
  const activities = snapshot.activities.length;
  // 状态语义与文案
  let tone: 'success' | 'warning' | 'danger' | 'idle' = 'idle';
  let text = '未连接模块';
  if (snapshot.managerState === 'ready' && ready) {
    tone = ready.state === 'ready' ? 'success' : 'warning';
    const model = snapshot.models.find((item) => item.id === ready.modelId);
    text = `运行中 · ${model?.displayName ?? ready.modelId}${ready.port ? ` · :${ready.port}` : ''}`;
  } else if (snapshot.managerState === 'ready') {
    tone = 'success';
    text = `服务已连接 · ${snapshot.models.length} 个模型`;
  } else if (snapshot.managerState === 'degraded') {
    tone = 'warning';
    text = '模块异常';
  } else if (snapshot.managerState === 'unconfigured') {
    text = '未选择模块';
  }
  return (
    <StatusPill role="status" aria-live="polite">
      <StatusDot $tone={tone} />
      <span>{text}</span>
      {activities > 0 ? <span>· {activities} 个任务进行中</span> : null}
    </StatusPill>
  );
}
