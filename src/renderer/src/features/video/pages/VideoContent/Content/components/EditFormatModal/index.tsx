import React, { useCallback, useEffect } from 'react';
import { Modal } from '../../../../../../../components/Modal';
import { Form } from '../../../../../../../components/Form';
import { EditFormatFormValues } from './consts/form';
import { EditFormatFormGroup } from './EditFormatFormGroup';
import { VideoTask } from '../../../../../../../../../main/utils/nodeServer/types/video';
import styled from 'styled-components';

type EditFormatModalProps = {
  taskDetail: VideoTask;
  open: boolean;
  onCancel: () => void;
  loading: boolean;
  onSubmit: (formValues: EditFormatFormValues) => void;
};

export const EditFormatModal = ({
  open,
  onCancel,
  loading,
  taskDetail,
  onSubmit,
}: EditFormatModalProps) => {
  const [form] = Form.useForm();

  const handleCancel = useCallback(() => {
    form.resetFields();
    onCancel();
  }, [form, onCancel]);

  useEffect(() => {
    if (open) {
      form.setFieldsValue({
        ...taskDetail,
      });
    } else {
      form.resetFields();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  return (
    <StyledModal
      title="修改视频转码"
      footer={false}
      width="70%"
      open={open}
      onCancel={onCancel}
    >
      <Form<EditFormatFormValues>
        cancelProps={{
          onClick: handleCancel,
          loading,
        }}
        submitProps={{
          loading,
        }}
        onFinish={onSubmit}
        labelCol={{ span: 4 }}
        wrapperCol={{ span: 20 }}
        style={{
          width: '100%',
        }}
        layout="horizontal"
        form={form}
      >
        <EditFormatFormGroup form={form} />
      </Form>
    </StyledModal>
  );
};

const StyledModal = styled(Modal)`
  max-width: 700px;
`;
