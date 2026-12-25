/**
 * 顶栏状态胶囊：模块状态 + 运行实例 + 进行中活动摘要。
 */
import type { ReactElement } from 'react';
import type { LocalLlmSnapshot } from '../../../../../../../../shared/localLlm/contracts';
import { useLocalLlmT } from '../../i18n/useLocalLlmT';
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
  // 界面文案翻译函数
  const t = useLocalLlmT();
  // 已加载实例（非卸载态）
  const running = snapshot.instances.filter((instance) => instance.state !== 'unloaded');
  // 就绪实例
  const ready = running.find((instance) => instance.state === 'ready') ?? running[0] ?? null;
  // 活动数量
  const activities = snapshot.activities.length;
  // 状态语义与文案
  let tone: 'success' | 'warning' | 'danger' | 'idle' = 'idle';
  let text = t('llm.未连接模块');
  if (snapshot.managerState === 'ready' && ready) {
    tone = ready.state === 'ready' ? 'success' : 'warning';
    const model = snapshot.models.find((item) => item.id === ready.modelId);
    text = t('llm.运行中 · {{p0}}', { p0: model?.displayName ?? ready.modelId });
  } else if (snapshot.managerState === 'ready') {
    tone = 'success';
    text = t('llm.服务已连接 · {{p0}} 个模型', { p0: snapshot.models.length });
  } else if (snapshot.managerState === 'unavailable') {
    tone = 'warning';
    text = t('llm.模块不可用');
  } else if (snapshot.managerState === 'unconfigured') {
    text = t('llm.未选择模块');
  }
  return (
    <StatusPill role="status" aria-live="polite">
      <StatusDot $tone={tone} />
      <span>{text}</span>
      {activities > 0 ? <span>{t('llm.· {{p0}} 个任务进行中', { p0: activities })}</span> : null}
    </StatusPill>
  );
}
