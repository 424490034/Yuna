/**
 * GPU 层数扫描窗口：候选参数、启动扫描与结果表。
 */
import type { ReactElement } from 'react';
import { Button, Modal } from 'antd';
import type { LocalLlmSnapshot } from '../../../../../../../shared/localLlm/contracts';
import { getYunaRootPopupContainer } from '../../../../../agent-chat/src/utils/yunaPopupContainer';
import { useGpuSweep } from '../hooks/useGpuSweep';
import { useLocalLlmT } from '../i18n/useLocalLlmT';
import { GpuSweepForm } from './GpuSweepForm';
import { GpuSweepResultTable } from './GpuSweepResultTable';
import { Notice } from './gpuSweepDialogStyled';

// 扫描窗口属性
interface GpuSweepDialogProps {
  // 是否打开
  open: boolean;
  // 关闭
  onClose: () => void;
  // 当前快照
  snapshot: LocalLlmSnapshot;
}

// GPU 层数扫描窗口
export function GpuSweepDialog(props: GpuSweepDialogProps): ReactElement {
  const t = useLocalLlmT();
  const sweep = useGpuSweep({ open: props.open, snapshot: props.snapshot });

  return (
    <Modal
      rootClassName="local-llm-modal"
      open={props.open}
      title={t('llm.GPU 层数扫描')}
      footer={null}
      width={980}
      destroyOnHidden
      onCancel={props.onClose}
      getContainer={getYunaRootPopupContainer}
    >
      {sweep.modelOptions.length === 0 ? (
        <Notice>{t('llm.当前没有可扫描的模型。')}</Notice>
      ) : (
        <>
          <GpuSweepForm
            draft={sweep.draft}
            modelOptions={sweep.modelOptions}
            disabled={sweep.loading || sweep.running}
            onPatch={sweep.patchDraft}
          />
          <Button
            type="primary"
            loading={sweep.loading}
            disabled={sweep.loading || sweep.running || !sweep.selectedModelId}
            onClick={() => void sweep.start()}
          >
            {t('llm.开始扫描')}
          </Button>
          {sweep.message ? <Notice>{sweep.message}</Notice> : null}
          {sweep.task ? <GpuSweepResultTable task={sweep.task} onUseRow={(row) => sweep.useRow(row)} /> : null}
        </>
      )}
    </Modal>
  );
}
