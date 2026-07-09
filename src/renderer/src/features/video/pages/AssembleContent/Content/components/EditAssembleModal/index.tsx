import React, { useCallback, useMemo } from 'react';
import { Modal } from '../../../../../../../components/Modal';
import { ComposeTask } from '../../../../../../../../../main/utils/nodeServer/types/video/compose';
import { EditAssembleForm } from './EditAssembleForm';

type Props = {
  open: boolean;
  loading?: boolean;
  task?: ComposeTask;
  onCancel: () => void;
  onConfirm: (values: Partial<ComposeTask>) => void;
};

export const EditAssembleModal: React.FC<Props> = ({
  open,
  loading,
  task,
  onCancel,
  onConfirm,
}) => {
  const initial = useMemo<Partial<ComposeTask>>(
    () => ({
      videoPath: task?.videoPath,
      audioPath: task?.audioPath,
      subtitlePath: task?.subtitlePath,
      rename: task?.rename,
      mode: task?.mode,
      audioStart: task?.audioStart,
      audioEnd: task?.audioEnd,
      subtitleStyle: task?.subtitleStyle,
      fontSizeMode: task?.fontSizeMode,
      customFontSize: task?.customFontSize,
    }),
    [task],
  );

  const handleOk = useCallback(
    (values: Partial<ComposeTask>) => {
      onConfirm(values);
    },
    [onConfirm],
  );

  return (
    <Modal
      open={open}
      confirmLoading={loading}
      onCancel={onCancel}
      footer={null}
      title={'编辑拼装任务'}
      destroyOnHidden
    >
      <EditAssembleForm
        initial={initial}
        loading={loading}
        handleOk={handleOk}
        onCancel={onCancel}
      />
    </Modal>
  );
};

export default EditAssembleModal;
