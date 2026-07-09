import { useCallback, useEffect } from 'react';
import { Modal } from '../../../../../components/Modal';
import { Form, Input } from '../../../../../components/Form';

interface SessionRenameModalProps {
  open: boolean;
  initialLabel: string;
  loading?: boolean;
  onSubmit: (label: string) => void | Promise<void>;
  onCancel: () => void;
}

interface SessionRenameFormValues {
  label: string;
}

export function SessionRenameModal({
  open,
  initialLabel,
  loading = false,
  onSubmit,
  onCancel,
}: SessionRenameModalProps) {
  const [form] = Form.useForm<SessionRenameFormValues>();

  const handleCancel = useCallback(() => {
    form.resetFields();
    onCancel();
  }, [form, onCancel]);

  const handleFinish = useCallback(
    async (values: SessionRenameFormValues) => {
      await onSubmit(values.label.trim());
    },
    [onSubmit],
  );

  useEffect(() => {
    if (open) {
      form.setFieldsValue({
        label: initialLabel,
      });
      return;
    }
    form.resetFields();
  }, [open, initialLabel, form]);

  return (
    <Modal
      title="重命名会话"
      open={open}
      onCancel={handleCancel}
      footer={null}
      destroyOnHidden
      width={420}
    >
      <Form<SessionRenameFormValues>
        form={form}
        onFinish={handleFinish}
        shouldShowFooter
        cancelProps={{ onClick: handleCancel }}
        submitProps={{ loading }}
      >
        <Form.Item
          name="label"
          label="会话名称"
          rules={[
            { required: true, message: '请输入会话名称' },
            { max: 50, message: '会话名称不能超过50个字符' },
          ]}
        >
          <Input autoFocus placeholder="请输入会话名称" maxLength={50} showCount />
        </Form.Item>
      </Form>
    </Modal>
  );
}
