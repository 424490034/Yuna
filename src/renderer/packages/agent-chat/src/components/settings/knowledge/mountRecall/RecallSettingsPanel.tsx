// info 召回参数设置面板（条数 / 最低相关性 / 字符预算）
import { useEffect, useState } from 'react';
import { Button, Form, InputNumber, message } from 'antd';
import type { RecallSettingsController } from './useRecallSettingsAdmin';

// info 面板入参
export interface RecallSettingsPanelProps {
  /** 设置控制器 */
  controller: RecallSettingsController;
}

// info 表单值
interface RecallSettingsFormValues {
  autoRecallLimit: number;
  autoRecallMinScore: number;
  recallMaxChars: number;
}

/** 召回参数设置面板 */
export function RecallSettingsPanel(props: RecallSettingsPanelProps) {
  const { controller } = props;
  const [form] = Form.useForm<RecallSettingsFormValues>();
  const [saving, setSaving] = useState(false);

  // info 设置加载/保存后回填表单
  useEffect(() => {
    form.setFieldsValue(controller.settings.recall);
  }, [controller.settings, form]);

  /** 提交召回参数 */
  const submit = async (values: RecallSettingsFormValues): Promise<void> => {
    setSaving(true);
    try {
      await controller.saveRecall(values);
      message.success('召回参数已保存');
    } catch {
      message.error('召回参数保存失败');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="ref-kb-settings-panel">
      <p className="ref-kb-muted">
        每轮直接提问时会按挂载库自动召回相关片段。条数设为 0 可关闭自动召回（挂载库地图与 knowledge 工具仍可用）。
      </p>
      <Form
        form={form}
        layout="vertical"
        onFinish={(values) => void submit(values)}
        initialValues={controller.settings.recall}
      >
        <Form.Item
          label="自动召回条数"
          name="autoRecallLimit"
          extra="0–10；默认 3；0 表示关闭自动召回"
          rules={[{ required: true, message: '请输入自动召回条数' }]}
        >
          <InputNumber className="ref-kb-number-input" min={0} max={10} precision={0} step={1} />
        </Form.Item>
        <Form.Item
          label="最低相关性"
          name="autoRecallMinScore"
          extra="0–1；默认 0.2；低于该阈值的片段不会注入"
          rules={[{ required: true, message: '请输入最低相关性' }]}
        >
          <InputNumber className="ref-kb-number-input" min={0} max={1} step={0.05} />
        </Form.Item>
        <Form.Item
          label="召回内容字符预算"
          name="recallMaxChars"
          extra="500–20000；默认 5000；同时限制挂载库地图上限（不超过 6000）"
          rules={[{ required: true, message: '请输入字符预算' }]}
        >
          <InputNumber className="ref-kb-number-input" min={500} max={20000} precision={0} step={500} />
        </Form.Item>
        <div className="ref-kb-mount-toolbar">
          <Button type="primary" htmlType="submit" loading={saving || controller.savingRecall} disabled={saving}>
            保存召回参数
          </Button>
        </div>
      </Form>
    </div>
  );
}
