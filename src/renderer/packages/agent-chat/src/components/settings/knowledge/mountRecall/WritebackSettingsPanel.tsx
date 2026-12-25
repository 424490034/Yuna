// info 回写策略设置面板（严谨/主动 + 回写模型模式）
import { useEffect, useState } from 'react';
import { Button, Form, Select, message } from 'antd';
import type { KnowledgeSettingsPatch } from '../../../../apis/knowledgeSettings';
import type { RecallSettingsController } from './useRecallSettingsAdmin';

// info 面板入参
export interface WritebackSettingsPanelProps {
  /** 设置控制器 */
  controller: RecallSettingsController;
}

// info 表单值
interface WritebackSettingsFormValues {
  writebackPolicy: 'conservative' | 'proactive';
  writebackModelMode: 'base-first' | 'session-only';
}

/** 回写策略设置面板 */
export function WritebackSettingsPanel(props: WritebackSettingsPanelProps) {
  const { controller } = props;
  const [form] = Form.useForm<WritebackSettingsFormValues>();
  const [saving, setSaving] = useState(false);

  // info 设置加载/保存后回填表单
  useEffect(() => {
    form.setFieldsValue(controller.settings.writeback);
  }, [controller.settings, form]);

  /** 提交回写策略 */
  const submit = async (values: WritebackSettingsFormValues): Promise<void> => {
    setSaving(true);
    try {
      const patch: KnowledgeSettingsPatch = {
        writebackPolicy: values.writebackPolicy,
        writebackModelMode: values.writebackModelMode,
      };
      await controller.saveWriteback(patch);
      message.success('回写策略已保存');
    } catch {
      message.error('回写策略保存失败');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="ref-kb-settings-panel">
      <p className="ref-kb-muted">
        回答完整结束后由独立模型调用提取知识；回写结果不会进入主对话上下文。审核写入与直接写入模式按挂载配置生效。
      </p>
      <Form
        form={form}
        layout="vertical"
        onFinish={(values) => void submit(values)}
        initialValues={controller.settings.writeback}
      >
        <Form.Item
          label="全局回写策略"
          name="writebackPolicy"
          extra="严谨模式要求更高置信度（直接写入需 ≥ 0.85）；主动模式可纳入可靠调研结论（直接写入需 ≥ 0.7）"
          rules={[{ required: true, message: '请选择回写策略' }]}
        >
          <Select
            className="ref-kb-select-input"
            options={[
              { label: '严谨（仅明确确认或已验证结论）', value: 'conservative' },
              { label: '主动（可沉淀可靠调研结论）', value: 'proactive' },
            ]}
          />
        </Form.Item>
        <Form.Item
          label="回写模型模式"
          name="writebackModelMode"
          extra="默认沿用会话模型；可由每个知识库单独配置专用回写模型"
          rules={[{ required: true, message: '请选择回写模型模式' }]}
        >
          <Select
            className="ref-kb-select-input"
            options={[
              { label: '每库专用模型优先（未配置则跟随会话模型）', value: 'base-first' },
              { label: '一律跟随当前会话模型', value: 'session-only' },
            ]}
          />
        </Form.Item>
        <div className="ref-kb-mount-toolbar">
          <Button
            type="primary"
            htmlType="submit"
            loading={saving || controller.savingWriteback}
            disabled={saving}
          >
            保存回写策略
          </Button>
        </div>
      </Form>
    </div>
  );
}
