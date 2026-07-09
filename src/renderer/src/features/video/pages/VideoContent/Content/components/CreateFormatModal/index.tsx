import React, { useCallback, useEffect } from 'react';
import { Modal } from '../../../../../../../components/Modal';
import { FolderSelectInput, Form } from '../../../../../../../components/Form';
import { CreateFormatFormName, CreateFormatFormValues } from './consts/form';
import { FormatFormList } from './FormatFormList';
import { FormatFormList as FormatFormListType } from './consts/form';
import styled from 'styled-components';
import { WindowWrapperConfigProvider } from '../../../../../../../providers/windowWrapperConfig';

type CreateFormatModalProps = {
  open: boolean;
  onConfirm: (values: CreateFormatFormValues) => void;
  onCancel: () => void;
  initValues?: FormatFormListType[];
  loading: boolean;
};

export const CreateFormatModal = ({
  open,
  onCancel,
  onConfirm,
  initValues,
  loading,
}: CreateFormatModalProps) => {
  const [form] = Form.useForm();

  const handleCancel = useCallback(() => {
    form.resetFields();
    onCancel();
  }, [form, onCancel]);

  useEffect(() => {
    if (open) {
      form.setFieldValue(CreateFormatFormName.VideoList, initValues || []);
    } else {
      form.resetFields();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  return (
    <StyledModal
      title="新增转码"
      footer={false}
      width="80%"
      open={open}
      onCancel={handleCancel}
    >
      <Form
        cancelProps={{
          onClick: handleCancel,
          loading,
        }}
        submitProps={{
          loading,
        }}
        onFinish={onConfirm}
        labelCol={{ span: 4 }}
        wrapperCol={{ span: 20 }}
        style={{
          width: '100%',
        }}
        layout="horizontal"
        form={form}
        id="format_modal"
      >
        <WindowWrapperConfigProvider id="format_modal">
          <Form.Item
            label="导出地址"
            rules={[
              {
                required: true,
                message: '请选择本地视频导出地址',
              },
            ]}
            style={{
              marginBottom: 36,
            }}
            name={CreateFormatFormName.ExportPath}
          >
            <FolderSelectInput />
          </Form.Item>
          <FormatFormList form={form} />
        </WindowWrapperConfigProvider>
      </Form>
    </StyledModal>
  );
};

const StyledModal = styled(Modal)`
  .ant-upload-wrapper {
    display: block !important;
  }
`;
