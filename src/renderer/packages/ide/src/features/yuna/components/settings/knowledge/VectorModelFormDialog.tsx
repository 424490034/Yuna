// info 向量模型新增/编辑弹窗（含连通性测试）
import { useCallback, useEffect, useState } from 'react';
import { Button, Form, Input, InputNumber, Select, Tag, message } from 'antd';
import { ApiOutlined, CheckCircleOutlined, CloseCircleOutlined } from '@ant-design/icons';
import { EditorThemeModal } from '../../../components/common/editorThemeModal.styles';
import {
  useVectorModelCreate,
  useVectorModelEdit,
  useVectorModelTest,
} from '../../../apis/vectorModel';
import type {
  CreateVectorModelData,
  VectorModelConfig,
  VectorModelProtocol,
  VectorModelPurpose,
} from '../../../apis/knowledgeTypes';

/** 表单值 */
interface VectorModelFormValues {
  name: string;
  provider: string;
  modelId: string;
  baseUrl: string;
  apiKey?: string;
  protocol: VectorModelProtocol;
  dimensions: number;
  purpose: VectorModelPurpose;
}

/** 弹窗入参 */
interface VectorModelFormDialogProps {
  /** 是否打开 */
  open: boolean;
  /** 编辑模型 */
  model?: VectorModelConfig;
  /** 关闭 */
  onClose: () => void;
  /** 保存成功 */
  onSaved: () => void;
}

/** 协议选项 */
const PROTOCOL_OPTIONS = [
  { label: 'OpenAI 兼容', value: 'openai-compatible' },
  { label: 'Cohere', value: 'cohere' },
  { label: '自定义', value: 'custom' },
];

/** 用途选项 */
const PURPOSE_OPTIONS = [
  { label: 'Embedding', value: 'embedding' },
  { label: 'Rerank', value: 'rerank' },
  { label: 'Both', value: 'both' },
];

/** 向量模型表单弹窗 */
export function VectorModelFormDialog(props: VectorModelFormDialogProps) {
  const { open, model, onClose, onSaved } = props;
  const [form] = Form.useForm<VectorModelFormValues>();
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ success: boolean; message: string } | null>(null);
  const [, createModel] = useVectorModelCreate();
  const [, editModel] = useVectorModelEdit();
  const [, testModel] = useVectorModelTest();

  useEffect(() => {
    if (!open) return;
    setTestResult(null);
    form.setFieldsValue(
      model
        ? {
            name: model.name,
            provider: model.provider,
            modelId: model.modelId,
            baseUrl: model.baseUrl,
            apiKey: model.apiKey,
            protocol: model.protocol,
            dimensions: model.dimensions,
            purpose: model.purpose,
          }
        : {
            protocol: 'openai-compatible',
            purpose: 'embedding',
            dimensions: 768,
          },
    );
  }, [form, model, open]);

  /** 连通性测试 */
  const test = useCallback(async () => {
    const values = await form.validateFields(['baseUrl', 'apiKey', 'modelId']);
    setTesting(true);
    try {
      const result = await testModel({
        data: {
          id: model?.id ?? 0,
          baseUrl: values.baseUrl,
          apiKey: values.apiKey || '',
          modelId: values.modelId,
        },
      });
      const payload = result?.data ?? { success: false, message: '测试失败' };
      setTestResult(payload);
      if (payload.success) message.success('连通性测试通过');
      else message.warning(payload.message);
    } catch {
      setTestResult({ success: false, message: '连通性测试请求失败' });
    } finally {
      setTesting(false);
    }
  }, [form, model, testModel]);

  /** 保存 */
  const submit = useCallback(async () => {
    const values = await form.validateFields();
    setSaving(true);
    try {
      if (model) {
        await editModel({ data: { id: model.id, ...values } });
        message.success('向量模型更新成功');
      } else {
        await createModel({ data: values as CreateVectorModelData });
        message.success('向量模型创建成功');
      }
      onSaved();
      onClose();
    } catch (error) {
      if (!(error && typeof error === 'object' && 'errorFields' in error)) {
        message.error('向量模型保存失败');
      }
    } finally {
      setSaving(false);
    }
  }, [createModel, editModel, form, model, onClose, onSaved]);

  return (
    <EditorThemeModal
      title={model ? '编辑向量模型' : '新增向量模型'}
      open={open}
      onCancel={onClose}
      onOk={() => void submit()}
      okText="保存"
      cancelText="取消"
      confirmLoading={saving}
      width={640}
    >
      {testResult ? (
        <div className={`ref-kb-test-result ${testResult.success ? 'is-ok' : 'is-error'}`}>
          {testResult.success ? <CheckCircleOutlined /> : <CloseCircleOutlined />}
          <span>{testResult.message}</span>
        </div>
      ) : null}
      <Form form={form} layout="vertical">
        <Form.Item label="显示名称" name="name" rules={[{ required: true, message: '请输入显示名称' }]}>
          <Input maxLength={50} placeholder="例如：OpenAI Embedding" />
        </Form.Item>
        <Form.Item label="提供商" name="provider" rules={[{ required: true, message: '请输入提供商' }]}>
          <Input maxLength={50} placeholder="例如：openai" />
        </Form.Item>
        <Form.Item label="模型 ID" name="modelId" rules={[{ required: true, message: '请输入模型 ID' }]}>
          <Input placeholder="例如：text-embedding-3-small" />
        </Form.Item>
        <Form.Item
          label="API 地址"
          name="baseUrl"
          rules={[
            { required: true, message: '请输入 API 地址' },
            { type: 'url', message: '请输入有效的 URL' },
          ]}
        >
          <Input placeholder="例如：https://api.openai.com/v1" />
        </Form.Item>
        <Form.Item label="API Key" name="apiKey">
          <Input.Password placeholder="sk-..." autoComplete="off" />
        </Form.Item>
        <Form.Item label="协议" name="protocol" rules={[{ required: true, message: '请选择协议' }]}>
          <Select options={PROTOCOL_OPTIONS} />
        </Form.Item>
        <Form.Item label="向量维度" name="dimensions" rules={[{ required: true, message: '请输入向量维度' }]}>
          <InputNumber min={64} max={8192} step={64} className="ref-kb-full" />
        </Form.Item>
        <Form.Item label="用途" name="purpose" rules={[{ required: true, message: '请选择用途' }]}>
          <Select options={PURPOSE_OPTIONS} />
        </Form.Item>
        <div className="ref-kb-test-bar">
          <Tag icon={<ApiOutlined />} color="blue">
            保存前建议先执行连通性测试
          </Tag>
          <Button size="small" loading={testing} onClick={() => void test()}>
            执行连通性测试
          </Button>
        </div>
      </Form>
    </EditorThemeModal>
  );
}
