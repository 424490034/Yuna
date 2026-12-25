/**
 * 运行态石板面板：展示当前运行实例的状态、资源占用与快捷操作。
 */
import type { ReactElement } from 'react';
import { useCallback, useState } from 'react';
import { Button } from 'antd';
import { MessageOutlined, PoweroffOutlined } from '@ant-design/icons';
import type { LocalLlmSnapshot } from '../../../../../../../../shared/localLlm/contracts';
import { useLocalLlmT } from '../../i18n/useLocalLlmT';
import { formatBytes } from '../../utils/modelFormat';
import {
  Slab,
  SlabActions,
  SlabEyebrow,
  SlabLive,
  SlabSub,
  SlabTitle,
} from '../../theme/plinthShell.styles';

// 石板属性
interface RunningSlabProps {
  // 当前快照
  snapshot: LocalLlmSnapshot;
  // 卸载实例
  onUnload: (instanceId: string) => Promise<unknown> | void;
  // 前往对话
  onGoChat?: () => void;
}

// 运行态石板面板
export function RunningSlab(props: RunningSlabProps): ReactElement | null {
  const { snapshot, onUnload } = props;
  // 界面文案翻译函数
  const t = useLocalLlmT();
  // 卸载进行中
  const [unloading, setUnloading] = useState(false);
  // 停止实例并恢复按钮
  const handleStop = useCallback(
    async (instanceId: string) => {
      setUnloading(true);
      try {
        await onUnload(instanceId);
      } finally {
        setUnloading(false);
      }
    },
    [onUnload],
  );
  // 当前运行实例（非卸载态）
  const running = snapshot.instances.find((instance) => instance.state !== 'unloaded');
  if (!running) {
    return null;
  }
  // 运行模型名
  const model = snapshot.models.find((item) => item.id === running.modelId);
  // 最大单卡显存
  const gpus = snapshot.capabilities?.hardware?.gpus ?? [];
  const gpuTotal = gpus.length > 0 ? Math.max(...gpus.map((gpu) => gpu.memoryBytes)) : null;
  // 状态文案
  const stateText =
    running.state === 'ready'
      ? t('llm.运行中，接口已就绪')
        : running.state === 'loading' || running.state === 'queued'
          ? t('llm.加载中 {{p0}}%', {
              p0: running.progress ? Math.round((running.progress.percent ?? 0) * 100) : 0,
            })
          : running.state === 'faulted'
          ? t('llm.实例异常')
          : t('llm.处理请求中');
  return (
    <Slab>
      <SlabEyebrow>{t('llm.{{p0}} · 实例', { p0: running.backend ?? 'llama.cpp' })}</SlabEyebrow>
      <SlabTitle>{stateText}</SlabTitle>
      <SlabSub>{model?.displayName ?? running.modelId}</SlabSub>
      <SlabLive>
        <span>
          {t('llm.活跃')} <b>{running.activeRequests}</b>
        </span>
        <span>
          {t('llm.排队')} <b>{running.queuedRequests}</b>
        </span>
        {gpuTotal ? (
          <span>
            {t('llm.显存上限')} <b>{formatBytes(gpuTotal)}</b>
          </span>
        ) : null}
      </SlabLive>
      <SlabActions>
        <Button
          danger
          icon={<PoweroffOutlined />}
          loading={unloading}
          disabled={unloading}
          onClick={() => void handleStop(running.id)}
        >
          {t('llm.停止')}
        </Button>
        {props.onGoChat ? (
          <Button icon={<MessageOutlined />} onClick={props.onGoChat}>
            {t('llm.去对话')}
          </Button>
        ) : null}
      </SlabActions>
    </Slab>
  );
}
