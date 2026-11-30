// info 自定义工具添加/编辑对话框（纯展示组件：仅渲染弹窗外壳 + 表单 JSX）
// info 表单实例与提交逻辑由父组件 CustomToolManager 持有，此处零业务逻辑
import type { FormInstance } from 'antd';
import { Button, Form, Input } from 'antd';
import { useI18n } from '../../../../i18n';
import type { CustomToolDefinition } from '../../../../../../../../../../shared/types/binary';
import { SettingsOverlayModal } from '../../SettingsOverlayShells';

// info 自定义工具对话框 props
interface CustomToolDialogProps {
  // info 对话框可见
  open: boolean;
  // info 对话框标题
  title: string;
  // info 请求忙态（提交 loading + 取消禁用，防止请求中途退出）
  busy: boolean;
  // info 表单实例（父组件持有）
  form: FormInstance<CustomToolDefinition>;
  // info 提交按钮文案（父组件按编辑态传入：保存/添加）
  submitText: string;
  // info 取消回调
  onCancel: () => void;
  // info 表单提交回调
  onFinish: (values: CustomToolDefinition) => void;
  // info 弹窗挂载容器（独立窗口内挂到窗口容器，未传时走 antd 默认）
  containerEl?: HTMLElement | null;
}

// info 自定义工具添加/编辑对话框组件
export function CustomToolDialog({
  open,
  title,
  busy,
  form,
  submitText,
  onCancel,
  onFinish,
  containerEl,
}: CustomToolDialogProps) {
  // info i18n 翻译函数
  const { t } = useI18n();

  return (
    <SettingsOverlayModal
      open={open}
      title={title}
      onClose={onCancel}
      width={520}
      maskClosable={false}
      getContainer={containerEl ?? undefined}
      footer={
        <div className="ref-builtin-tool-actions">
          <Button onClick={onCancel} disabled={busy}>
            {t('settings.codeCli.panel.cancelText')}
          </Button>
          <Button type="primary" loading={busy} onClick={() => form.submit()}>
            {submitText}
          </Button>
        </div>
      }
    >
      <Form form={form} layout="vertical" onFinish={onFinish}>
        <Form.Item
          name="name"
          label={t('settings.codeCli.dialog.customTool.nameLabel')}
          rules={[
            { required: true, message: t('settings.codeCli.dialog.customTool.nameRequired') },
          ]}
        >
          <Input placeholder={t('settings.codeCli.dialog.customTool.namePlaceholder')} />
        </Form.Item>
        <Form.Item
          name="tool"
          label={t('settings.codeCli.dialog.customTool.toolLabel')}
          rules={[
            { required: true, message: t('settings.codeCli.dialog.customTool.toolRequired') },
          ]}
        >
          <Input placeholder={t('settings.codeCli.dialog.customTool.toolPlaceholder')} />
        </Form.Item>
        <Form.Item
          name="requestedVersion"
          label={t('settings.codeCli.dialog.customTool.versionLabel')}
        >
          <Input placeholder={t('settings.codeCli.dialog.customTool.versionPlaceholder')} />
        </Form.Item>
      </Form>
    </SettingsOverlayModal>
  );
}
