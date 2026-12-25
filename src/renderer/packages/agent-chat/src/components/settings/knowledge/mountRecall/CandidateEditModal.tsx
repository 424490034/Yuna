// info 回写候选编辑后通过弹窗（可修改标题/正文内容）
import { useEffect } from 'react';
import { Form, Input } from 'antd';
import { EditorThemeModal } from '../../../common/editorThemeModal.styles';
import type { KnowledgeWritebackCandidateView } from '../../../../apis/knowledgeWriteback';

// info 弹窗入参
export interface CandidateEditModalProps {
  /** 是否打开 */
  open: boolean;
  /** 编辑候选 */
  candidate?: KnowledgeWritebackCandidateView | null;
  /** 提交中 */
  saving: boolean;
  /** 取消 */
  onCancel: () => void;
  /** 提交编辑后的字段 */
  onSubmit: (edited: { title?: string; markdown?: string }) => Promise<void>;
}

// info 表单值
interface CandidateEditFormValues {
  title?: string;
  markdown: string;
}

/** 回写候选编辑弹窗 */
export function CandidateEditModal(props: CandidateEditModalProps) {
  const { open, candidate, saving, onCancel, onSubmit } = props;
  const [form] = Form.useForm<CandidateEditFormValues>();
  const needTitle = candidate?.action === 'create' || candidate?.action === 'conflict';

  // info 打开/切换候选时回填内容
  useEffect(() => {
    if (!open || !candidate) {
      return;
    }
    form.setFieldsValue({
      title: candidate.title ?? '',
      markdown: candidate.markdown,
    });
  }, [open, candidate, form]);

  /** 校验并提交编辑结果 */
  const submit = async (): Promise<void> => {
    const values = await form.validateFields();
    await onSubmit({
      ...(needTitle ? { title: (values.title ?? '').trim() } : {}),
      markdown: values.markdown.trim(),
    });
  };

  return (
    <EditorThemeModal
      title="编辑后通过"
      open={open}
      onCancel={onCancel}
      onOk={() => void submit().catch(() => undefined)}
      okText="通过并写入"
      cancelText="取消"
      confirmLoading={saving}
      okButtonProps={{ disabled: saving }}
      width={680}
    >
      <Form form={form} layout="vertical" className="ref-kb-mount-form">
        {needTitle ? (
          <Form.Item
            label="文档标题"
            name="title"
            rules={[{ required: true, message: '请输入文档标题' }, { max: 100, message: '标题最多 100 字' }]}
          >
            <Input maxLength={100} placeholder="知识项名称" />
          </Form.Item>
        ) : null}
        <Form.Item
          label="写入正文（Markdown）"
          name="markdown"
          rules={[{ required: true, message: '请输入正文内容' }]}
        >
          <Input.TextArea rows={12} maxLength={200000} showCount placeholder="审核后的知识正文" />
        </Form.Item>
      </Form>
    </EditorThemeModal>
  );
}
