import React, { useCallback } from 'react';
import { Modal } from '../../../../../../../components/Modal';
import { CreateAssembleForm } from './CreateAssembleForm';

export type CreateAssembleFormItem = {
  videoPath: string;
  audioPath: string;
  subtitlePath?: string;
  rename: string;
  mode: 'video' | 'audio';
  audioStart?: number;
  audioEnd?: number;
  subtitleStyle: 'default' | 'bold' | 'shadow';
  fontSizeMode: 'auto' | 'custom';
  customFontSize?: number;
};

type Props = {
  open: boolean;
  loading?: boolean;
  initValues?: Partial<CreateAssembleFormItem>[];
  onCancel: () => void;
  onConfirm: (
    values: (CreateAssembleFormItem & { exportPath: string })[],
  ) => void;
};

export const CreateAssembleModal: React.FC<Props> = ({
  open,
  loading,
  initValues,
  onCancel,
  onConfirm,
}) => {
  const handleOk = useCallback(
    (values: (CreateAssembleFormItem & { exportPath: string })[]) => {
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
      title={'创建拼装任务'}
      width={'80%'}
      destroyOnHidden
    >
      <CreateAssembleForm
        open={open}
        loading={loading}
        initValues={initValues}
        handleOk={handleOk}
        onCancel={onCancel}
      />
    </Modal>
  );
};

export default CreateAssembleModal;
