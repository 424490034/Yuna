// info 挂载新增/编辑弹窗（目标类型/目标/知识库/开关/写入模式/补充要求）
import { useEffect } from 'react';
import { Button, Form, Input, Select, Switch } from 'antd';
import type { FormInstance } from 'antd';
import { EditorThemeModal } from '../../../common/editorThemeModal.styles';
import type { KnowledgeBaseSummary } from '../../../../apis/knowledgeBase';
import type {
  KnowledgeMountDraft,
  KnowledgeMountRecord,
  KnowledgeMountTargetKind,
  KnowledgeWriteMode,
} from '../../../../apis/knowledgeMount';

// info 弹窗入参
export interface MountFormModalProps {
  /** 是否打开 */
  open: boolean;
  /** 编辑对象（空=新增） */
  record?: KnowledgeMountRecord | null;
  /** 可选知识库 */
  bases: KnowledgeBaseSummary[];
  /** 当前会话 ID（快捷填入） */
  threadId?: string | null;
  /** 当前工作区根（快捷填入） */
  workspaceRoot?: string | null;
  /** 保存中（禁用重复提交） */
  saving: boolean;
  /** 关闭 */
  onCancel: () => void;
  /** 提交挂载草稿 */
  onSubmit: (draft: KnowledgeMountDraft) => Promise<void>;
}

// info 表单值形状
interface MountFormValues {
  targetKind: KnowledgeMountTargetKind;
  targetId: string;
  knowledgeBaseId: number;
  enabled: boolean;
  recallEnabled: boolean;
  writeMode: KnowledgeWriteMode;
  extractionInstructions?: string;
}

// info 横排开关行（控件在左，说明文字在右）
function SwitchRow(props: { form: FormInstance<MountFormValues>; name: 'enabled' | 'recallEnabled'; text: string }) {
  const value = Form.useWatch(props.name, props.form);
  return (
    <div className="ref-kb-switch-row">
      <Switch
        checked={Boolean(value)}
        onChange={(checked) => props.form.setFieldValue(props.name, checked)}
      />
      <span className="ref-kb-switch-text">{props.text}</span>
    </div>
  );
}

/** 挂载编辑弹窗 */
export function MountFormModal(props: MountFormModalProps) {
  const { open, record, bases, threadId, workspaceRoot, saving, onCancel, onSubmit } = props;
  const [form] = Form.useForm<MountFormValues>();
  const targetKind = Form.useWatch('targetKind', form);

  // info 打开/切换编辑对象时回填表单
  useEffect(() => {
    if (!open) {
      return;
    }
    form.setFieldsValue(
      record
        ? {
            targetKind: record.targetKind,
            targetId: record.targetId,
            knowledgeBaseId: record.knowledgeBaseId,
            enabled: record.enabled,
            recallEnabled: record.recallEnabled,
            writeMode: record.writeMode,
            extractionInstructions: record.extractionInstructions ?? '',
          }
        : {
            targetKind: 'project',
            targetId: workspaceRoot ?? '',
            knowledgeBaseId: bases[0]?.id,
            enabled: true,
            recallEnabled: true,
            writeMode: 'audit',
            extractionInstructions: '',
          },
    );
  }, [open, record, bases, workspaceRoot, form]);

  /** 提交表单：校验后生成挂载草稿 */
  const submit = async (): Promise<void> => {
    const values = await form.validateFields();
    await onSubmit({
      ...(record ? { id: record.id } : {}),
      targetKind: values.targetKind,
      targetId: values.targetId.trim(),
      knowledgeBaseId: values.knowledgeBaseId,
      enabled: values.enabled !== false,
      recallEnabled: values.recallEnabled !== false,
      writeMode: values.writeMode,
      extractionInstructions: (values.extractionInstructions ?? '').trim(),
    });
  };

  return (
    <EditorThemeModal
      title={record ? '编辑挂载' : '新增挂载'}
      open={open}
      onCancel={onCancel}
      onOk={() => void submit().catch(() => undefined)}
      okText="保存"
      cancelText="取消"
      confirmLoading={saving}
      okButtonProps={{ disabled: saving }}
      width={560}
    >
      <Form form={form} layout="vertical" className="ref-kb-mount-form">
        <Form.Item label="挂载目标类型" name="targetKind" rules={[{ required: true, message: '请选择目标类型' }]}>
          <Select
            options={[
              { label: '项目（当前工作区）', value: 'project' },
              { label: '会话（指定对话线程）', value: 'session' },
            ]}
          />
        </Form.Item>
        <Form.Item
          label={targetKind === 'session' ? '会话 ID' : '项目路径（绝对路径）'}
          name="targetId"
          rules={[{ required: true, message: targetKind === 'session' ? '请输入会话 ID' : '请输入项目绝对路径' }]}
          extra={
            targetKind === 'session' && threadId ? (
              <Button type="link" size="small" onClick={() => form.setFieldValue('targetId', threadId)}>
                填入当前会话
              </Button>
            ) : targetKind === 'project' && workspaceRoot ? (
              <Button type="link" size="small" onClick={() => form.setFieldValue('targetId', workspaceRoot)}>
                填入当前项目
              </Button>
            ) : null
          }
        >
          <Input placeholder={targetKind === 'session' ? '例如：线程 ID' : '例如：D:/code/project'} maxLength={1024} />
        </Form.Item>
        <Form.Item label="知识库" name="knowledgeBaseId" rules={[{ required: true, message: '请选择知识库' }]}>
          <Select
            showSearch
            optionFilterProp="label"
            placeholder="选择要挂载的知识库"
            options={bases.map((base) => ({ label: base.name, value: base.id }))}
          />
        </Form.Item>
        <div className="ref-kb-switch-group">
          <SwitchRow form={form} name="enabled" text="启用挂载（关闭会话挂载将阻断项目继承）" />
          <SwitchRow form={form} name="recallEnabled" text="参与挂载库地图与自动召回" />
        </div>
        <Form.Item label="写入模式" name="writeMode" rules={[{ required: true, message: '请选择写入模式' }]}>
          <Select
            options={[
              { label: '仅召回（不回写）', value: 'none' },
              { label: '审核写入（候选需人工通过）', value: 'audit' },
              { label: '直接写入（高置信度自动写入）', value: 'direct' },
            ]}
          />
        </Form.Item>
        <Form.Item label="回写补充要求" name="extractionInstructions">
          <Input.TextArea rows={3} maxLength={4000} showCount placeholder="可选：仅收录与本库相关的长期结论" />
        </Form.Item>
      </Form>
    </EditorThemeModal>
  );
}
