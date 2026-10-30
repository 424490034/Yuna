// info 向量模型配置表单弹窗：新增/编辑向量模型配置，保存前强制执行连通性测试
import React, { useCallback, useMemo, useState } from 'react';
import { Button, Form, Input, InputNumber, Select, message, Tag } from 'antd';
import {
  ApiOutlined,
  CheckCircleOutlined,
  CloseCircleOutlined,
} from '@ant-design/icons';
import styled from 'styled-components';
import {
  useAIKnowledgeVectorModelCreate,
  useAIKnowledgeVectorModelEdit,
  useAIKnowledgeVectorModelTest,
  type VectorModelConfig,
  type CreateVectorModelData,
} from '../../../../../../apis/ai/vectorModel';
import { Drawer } from '../../../../../../components/Drawer';

// info 表单弹窗属性
type VectorModelFormModalProps = {
  open: boolean;
  editingModel?: VectorModelConfig;
  onClose: () => void;
  onSuccess: () => void;
};

// info 协议选项
const PROTOCOL_OPTIONS = [
  { label: 'OpenAI 兼容', value: 'openai-compatible' },
  { label: 'Cohere', value: 'cohere' },
  { label: '自定义', value: 'custom' },
];

// info 用途选项
const PURPOSE_OPTIONS = [
  { label: 'Embedding', value: 'embedding' },
  { label: 'Rerank', value: 'rerank' },
  { label: 'Both', value: 'both' },
];

// info 测试结果提示
const TestResultBanner = styled.div<{ $success?: boolean }>`
  padding: 8px 12px;
  border-radius: 6px;
  margin-bottom: 16px;
  font-size: 13px;
  display: flex;
  align-items: center;
  gap: 8px;
  background: ${({ $success }) =>
    $success ? 'rgba(82, 196, 26, 0.08)' : 'rgba(255, 77, 79, 0.08)'};
  color: ${({ $success }) => ($success ? '#52c41a' : '#ff4d4f')};
  border: 1px solid
    ${({ $success }) =>
      $success ? 'rgba(82, 196, 26, 0.3)' : 'rgba(255, 77, 79, 0.3)'};
`;

export const VectorModelFormModal: React.FC<VectorModelFormModalProps> = ({
  open,
  editingModel,
  onClose,
  onSuccess,
}) => {
  const [form] = Form.useForm();
  const [, createModel] = useAIKnowledgeVectorModelCreate();
  const [, editModel] = useAIKnowledgeVectorModelEdit();
  const [{ loading: testLoading }, testModel] = useAIKnowledgeVectorModelTest();

  // info 测试状态
  const [testResult, setTestResult] = useState<{
    success: boolean;
    message: string;
  } | null>(null);
  const [saving, setSaving] = useState(false);

  const isEdit = !!editingModel;

  // info 初始化表单值
  const initialValues = useMemo(() => {
    if (!editingModel) {
      return {
        protocol: 'openai-compatible',
        purpose: 'embedding',
        dimensions: 768,
      };
    }
    return {
      name: editingModel.name,
      provider: editingModel.provider,
      modelId: editingModel.modelId,
      apiKey: editingModel.apiKey,
      baseUrl: editingModel.baseUrl,
      protocol: editingModel.protocol,
      dimensions: editingModel.dimensions,
      purpose: editingModel.purpose,
    };
  }, [editingModel]);

  // info 重置状态
  const resetState = useCallback(() => {
    setTestResult(null);
    setSaving(false);
  }, []);

  // info 连通性测试
  const handleTest = useCallback(async () => {
    try {
      const values = await form.validateFields([
        'baseUrl',
        'apiKey',
        'modelId',
      ]);
      const testId = editingModel?.id || 0;
      const res = await testModel({
        data: {
          id: testId,
          baseUrl: values.baseUrl,
          apiKey: values.apiKey || '',
          modelId: values.modelId,
        },
      });
      const result = res?.data;
      if (result?.success) {
        setTestResult({ success: true, message: result.message });
        message.success('连通性测试通过');
      } else {
        setTestResult({
          success: false,
          message: result?.message || '测试失败',
        });
        message.warning(result?.message || '测试失败');
      }
    } catch (_err) {
      // info 表单校验未通过
    }
  }, [form, editingModel, testModel]);

  // info 保存配置
  const handleSave = useCallback(async () => {
    try {
      const values = await form.validateFields();
      setSaving(true);

      if (isEdit && editingModel) {
        await editModel({
          data: {
            id: editingModel.id,
            ...values,
          },
        });
        message.success('更新成功');
      } else {
        await createModel({
          data: values as CreateVectorModelData,
        });
        message.success('创建成功');
      }
      onSuccess();
    } catch (_err) {
      // info 表单校验或保存失败
      if (!_err || !('errorFields' in (_err as object))) {
        message.error('保存失败，请检查表单');
      }
    } finally {
      setSaving(false);
    }
  }, [form, isEdit, editingModel, editModel, createModel, onSuccess]);

  // info 关闭弹窗
  const handleClose = useCallback(() => {
    resetState();
    onClose();
  }, [resetState, onClose]);

  return (
    <Drawer
      title={isEdit ? '编辑向量模型' : '新增向量模型'}
      open={open}
      onClose={handleClose}
      destroyOnHidden
      size={560}
      placement="right"
      zIndex={16000}
    >
      <Form
        form={form}
        layout="vertical"
        initialValues={initialValues}
        preserve={false}
        style={{ marginTop: 16 }}
      >
        {/* info 测试结果提示 */}
        {testResult && (
          <TestResultBanner $success={testResult.success}>
            {testResult.success ? (
              <CheckCircleOutlined />
            ) : (
              <CloseCircleOutlined />
            )}
            {testResult.message}
          </TestResultBanner>
        )}

        {/* info 显示名称 */}
        <Form.Item
          label="显示名称"
          name="name"
          rules={[{ required: true, message: '请输入显示名称' }]}
          tooltip="给该配置一个便于识别的名称，如「阿里云 Embedding」"
        >
          <Input placeholder="例: OpenAI Embedding" maxLength={50} />
        </Form.Item>

        {/* info 提供商 */}
        <Form.Item
          label="提供商"
          name="provider"
          rules={[{ required: true, message: '请输入提供商名称' }]}
          tooltip="模型提供商标识，如 openai、cohere、aliyun 等"
        >
          <Input placeholder="例: openai" maxLength={50} />
        </Form.Item>

        {/* info 模型 ID */}
        <Form.Item
          label="模型 ID"
          name="modelId"
          rules={[{ required: true, message: '请输入模型 ID' }]}
          tooltip="实际的模型名称，如 text-embedding-3-small"
        >
          <Input placeholder="例: text-embedding-3-small" />
        </Form.Item>

        {/* info API 地址 */}
        <Form.Item
          label="API 地址"
          name="baseUrl"
          rules={[
            { required: true, message: '请输入 API 地址' },
            { type: 'url', message: '请输入有效的 URL 地址' },
          ]}
          tooltip="向量模型的 API 端点地址，如 https://api.openai.com/v1"
        >
          <Input placeholder="例: https://api.openai.com/v1" />
        </Form.Item>

        {/* info 访问密钥 */}
        <Form.Item
          label="API Key"
          name="apiKey"
          tooltip="访问向量模型 API 所需的密钥，如无需密钥可留空"
        >
          <Input.Password placeholder="sk-..." autoComplete="off" />
        </Form.Item>

        {/* info 协议选择 */}
        <Form.Item
          label="协议"
          name="protocol"
          rules={[{ required: true, message: '请选择协议类型' }]}
          tooltip="向量模型的 API 协议类型"
        >
          <Select options={PROTOCOL_OPTIONS} />
        </Form.Item>

        {/* info 向量维度 */}
        <Form.Item
          label="向量维度"
          name="dimensions"
          rules={[{ required: true, message: '请输入向量维度' }]}
          tooltip="向量模型输出的向量维度，可先填 768 然后通过连通性测试自动检测"
        >
          <InputNumber
            min={64}
            max={8192}
            step={64}
            style={{ width: '100%' }}
            placeholder="例: 768"
          />
        </Form.Item>

        {/* info 用途 */}
        <Form.Item
          label="用途"
          name="purpose"
          rules={[{ required: true, message: '请选择用途' }]}
          tooltip="该模型用于 Embedding（嵌入）、Rerank（重排序）或两者都支持"
        >
          <Select options={PURPOSE_OPTIONS} />
        </Form.Item>

        {/* info 连通性测试按钮 */}
        <Form.Item style={{ marginBottom: 0 }}>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
            }}
          >
            <Tag icon={<ApiOutlined />} color="blue">
              保存前请先执行连通性测试
            </Tag>
            <div
              style={{ cursor: 'pointer', color: '#1677ff' }}
              onClick={handleTest}
            >
              <ApiOutlined /> {testLoading ? '测试中...' : '执行连通性测试'}
            </div>
          </div>
        </Form.Item>

        {/* info 底部操作按钮 */}
        <Form.Item style={{ marginBottom: 0, marginTop: 24 }}>
          <div
            style={{
              display: 'flex',
              justifyContent: 'flex-end',
              gap: 12,
            }}
          >
            <Button onClick={handleClose}>取消</Button>
            <Button type="primary" loading={saving} onClick={handleSave}>
              {isEdit ? '保存修改' : '保存配置'}
            </Button>
          </div>
        </Form.Item>
      </Form>
    </Drawer>
  );
};

export default VectorModelFormModal;
