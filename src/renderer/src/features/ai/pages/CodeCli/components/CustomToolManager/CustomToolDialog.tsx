// info 自定义工具添加/编辑对话框（纯展示组件：仅渲染 Modal + Form JSX）
// info 表单实例与提交逻辑由父组件 CustomToolManager 持有，此处零业务逻辑
import type { FormInstance } from 'antd';
import { Button, Form, Input } from 'antd';
import { Modal } from '../../../../../../components/Modal';
import { getAiWindowContainer } from '../../../../../../utils/windowContainer';
import type { CustomToolDefinition } from '../../../../../../../../shared/types/binary';

/** 自定义工具对话框 props */
interface CustomToolDialogProps {
  /** 对话框可见 */
  open: boolean;
  /** 对话框标题 */
  title: string;
  /** 请求忙态（提交 loading + 取消禁用，防止请求中途退出） */
  busy: boolean;
  /** 表单实例（父组件持有） */
  form: FormInstance<CustomToolDefinition>;
  /** 提交按钮文案（父组件按编辑态传入：保存/添加） */
  submitText: string;
  /** 取消回调 */
  onCancel: () => void;
  /** 表单提交回调 */
  onFinish: (values: CustomToolDefinition) => void;
}

/** 自定义工具添加/编辑对话框组件 */
export function CustomToolDialog({
  open,
  title,
  busy,
  form,
  submitText,
  onCancel,
  onFinish,
}: CustomToolDialogProps) {
  return (
    <Modal
      open={open}
      title={title}
      onCancel={onCancel}
      mask={{ closable: false }}
      getContainer={() => getAiWindowContainer()}
      footer={[
        <Button key="cancel" onClick={onCancel} disabled={busy}>
          取消
        </Button>,
        <Button
          key="submit"
          type="primary"
          loading={busy}
          onClick={() => form.submit()}
        >
          {submitText}
        </Button>,
      ]}
    >
      <Form form={form} layout="vertical" onFinish={onFinish}>
        <Form.Item
          name="name"
          label="工具名"
          rules={[{ required: true, message: '请输入工具名' }]}
        >
          <Input placeholder="例如 my-cli" />
        </Form.Item>
        <Form.Item
          name="tool"
          label="工具标识"
          rules={[{ required: true, message: '请输入工具标识' }]}
        >
          <Input placeholder="例如 npm:my-cli" />
        </Form.Item>
        <Form.Item name="requestedVersion" label="版本（可选）">
          <Input placeholder="例如 1.2.3" />
        </Form.Item>
      </Form>
    </Modal>
  );
}
