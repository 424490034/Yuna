// info 向量模型管理抽屉：管理在线向量模型（Embedding/Rerank）的 CRUD 和连通性测试
import React, { useCallback, useEffect, useState } from 'react';
import {
  Button,
  Tag,
  Space,
  Popconfirm,
  message,
  Empty,
  Typography,
} from 'antd';
import {
  PlusOutlined,
  ReloadOutlined,
  EditOutlined,
  DeleteOutlined,
  CheckCircleOutlined,
  CloseCircleOutlined,
  ApiOutlined,
} from '@ant-design/icons';
import styled from 'styled-components';
import { VectorModelFormModal } from './VectorModelFormModal';
import {
  useAIKnowledgeVectorModelList,
  useAIKnowledgeVectorModelDel,
  useAIKnowledgeVectorModelTest,
  type VectorModelConfig,
} from '../../../../../../apis/ai/vectorModel';
import { Color } from '../../../../../../styles/Color';
import { FontSize } from '../../../../../../styles/FontSize';
import { Drawer } from '../../../../../../components/Drawer';
import { getAiWindowContainer } from '../../../../../../utils/windowContainer';

const { Text } = Typography;

// info 向量模型管理抽屉属性
type VectorModelManagerProps = {
  open: boolean;
  onClose: () => void;
};

// info 模型列表容器
const ListContainer = styled.div`
  padding: 0 4px;
`;

// info 列表项卡片
const ModelCard = styled.div<{ $testStatus?: 'success' | 'failed' }>`
  padding: 12px 16px;
  border-radius: 8px;
  border: 1px solid
    ${({ $testStatus }) =>
    $testStatus === 'success'
      ? '#52c41a'
      : $testStatus === 'failed'
        ? '#ff4d4f'
        : Color.BorderColor || '#e8e8e8'};
  background: ${({ $testStatus }) =>
    $testStatus === 'success'
      ? 'rgba(82, 196, 26, 0.04)'
      : $testStatus === 'failed'
        ? 'rgba(255, 77, 79, 0.04)'
        : '#fff'};
  margin-bottom: 12px;
  transition: all 0.2s;
  &:hover {
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.08);
  }
`;

// info 模型头部信息行
const ModelHeader = styled.div`
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  margin-bottom: 8px;
`;

// info 模型名称
const ModelName = styled.div`
  font-size: ${FontSize.Medium};
  font-weight: 600;
  color: ${Color.TextPrimary};
  margin-bottom: 2px;
`;

// info 模型详情行
const ModelDetail = styled.div`
  font-size: ${FontSize.Small};
  color: ${Color.TextSecondary};
  line-height: 1.6;
`;

// info 操作按钮区域
const ActionButtons = styled.div`
  display: flex;
  gap: 4px;
  flex-shrink: 0;
`;

// info 状态标签
const StatusTag = styled.span`
  font-size: ${FontSize.Small};
  margin-left: 8px;
`;

export const VectorModelManager: React.FC<VectorModelManagerProps> = ({
  open,
  onClose,
}) => {
  // info 模型列表
  const [models, setModels] = useState<VectorModelConfig[]>([]);
  const [{ loading: listLoading }, fetchList] = useAIKnowledgeVectorModelList();
  const [, deleteModel] = useAIKnowledgeVectorModelDel();
  const [{ loading: testLoading }, testModel] = useAIKnowledgeVectorModelTest();

  // info 表单弹窗状态
  const [formModalOpen, setFormModalOpen] = useState(false);
  const [editingModel, setEditingModel] = useState<
    VectorModelConfig | undefined
  >(undefined);

  // info 加载模型列表
  const loadList = useCallback(async () => {
    try {
      const res = await fetchList();
      if (res?.data) {
        setModels(res.data);
      }
    } catch (_err) {
      // info 静默失败
    }
  }, [fetchList]);

  useEffect(() => {
    if (open) {
      loadList();
    }
    // info loadList 是 useCallback 包裹的稳定引用，不放在依赖数组中避免 useCallback 死循环风险
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // info 打开新增弹窗
  const handleAdd = useCallback(() => {
    setEditingModel(undefined);
    setFormModalOpen(true);
  }, []);

  // info 打开编辑弹窗
  const handleEdit = useCallback((model: VectorModelConfig) => {
    setEditingModel(model);
    setFormModalOpen(true);
  }, []);

  // info 关闭弹窗
  const handleFormModalClose = useCallback(() => {
    setFormModalOpen(false);
    setEditingModel(undefined);
  }, []);

  // info 删除模型
  const handleDelete = useCallback(
    async (id: number) => {
      try {
        await deleteModel({ data: { id } });
        message.success('向量模型已删除');
        loadList();
      } catch (_err) {
        message.error('删除失败');
      }
    },
    [deleteModel, loadList],
  );

  // info 连通性测试
  const handleTest = useCallback(
    async (model: VectorModelConfig) => {
      try {
        const res = await testModel({
          data: {
            id: model.id,
            baseUrl: model.baseUrl,
            apiKey: model.apiKey,
            modelId: model.modelId,
          },
        });
        const result = res?.data;
        if (result?.success) {
          message.success(result.message);
        } else {
          message.warning(result?.message || '测试失败');
        }
        loadList();
      } catch (_err) {
        message.error('连通性测试请求失败');
      }
    },
    [testModel, loadList],
  );

  // info 保存成功回调
  const handleSaveSuccess = useCallback(() => {
    handleFormModalClose();
    loadList();
  }, [handleFormModalClose, loadList]);

  // info 协议标签
  const protocolLabel = useCallback((protocol: string) => {
    const map: Record<string, { label: string; color: string }> = {
      'openai-compatible': { label: 'OpenAI 兼容', color: 'blue' },
      cohere: { label: 'Cohere', color: 'purple' },
      custom: { label: '自定义', color: 'orange' },
    };
    return map[protocol] || { label: protocol, color: 'default' };
  }, []);

  // info 用途标签
  const purposeLabel = useCallback((purpose: string) => {
    const map: Record<string, { label: string; color: string }> = {
      embedding: { label: 'Embedding', color: 'cyan' },
      rerank: { label: 'Rerank', color: 'geekblue' },
      both: { label: 'Embedding + Rerank', color: 'green' },
    };
    return map[purpose] || { label: purpose, color: 'default' };
  }, []);

  return (
    <>
      <Drawer
        title="在线向量模型管理"
        placement="right"
        size={520}
        open={open}
        onClose={onClose}
        destroyOnHidden
        zIndex={16000}
        extra={
          <Space>
            <Button
              icon={<ReloadOutlined />}
              onClick={loadList}
              loading={listLoading}
            >
              刷新
            </Button>
            <Button type="primary" icon={<PlusOutlined />} onClick={handleAdd}>
              新增
            </Button>
          </Space>
        }
      >
        <ListContainer>
          {models.length === 0 && !listLoading ? (
            <Empty
              description="暂无向量模型配置"
              image={Empty.PRESENTED_IMAGE_SIMPLE}
            >
              <Button
                type="primary"
                icon={<PlusOutlined />}
                onClick={handleAdd}
              >
                新增向量模型
              </Button>
            </Empty>
          ) : (
            models.map((model) => {
              const pLabel = protocolLabel(model.protocol);
              const pPurpose = purposeLabel(model.purpose);
              return (
                <ModelCard key={model.id} $testStatus={model.lastTestStatus}>
                  <ModelHeader>
                    <div>
                      <ModelName>{model.name}</ModelName>
                      <ModelDetail>
                        <Text code>{model.modelId}</Text>
                        <span style={{ marginLeft: 8 }}>
                          <Tag color={pLabel.color}>{pLabel.label}</Tag>
                          <Tag color={pPurpose.color}>{pPurpose.label}</Tag>
                        </span>
                      </ModelDetail>
                      <ModelDetail>
                        提供商: {model.provider || '-'}
                        {model.dimensions ? ` | 维度: ${model.dimensions}` : ''}
                      </ModelDetail>
                      <ModelDetail>地址: {model.baseUrl}</ModelDetail>
                      {model.lastTestAt && (
                        <ModelDetail>
                          上次测试:{' '}
                          {new Date(model.lastTestAt).toLocaleString()}
                          {model.lastTestStatus === 'success' ? (
                            <StatusTag>
                              <CheckCircleOutlined
                                style={{ color: '#52c41a' }}
                              />{' '}
                              通过
                            </StatusTag>
                          ) : model.lastTestStatus === 'failed' ? (
                            <StatusTag>
                              <CloseCircleOutlined
                                style={{ color: '#ff4d4f' }}
                              />{' '}
                              失败
                            </StatusTag>
                          ) : null}
                        </ModelDetail>
                      )}
                    </div>
                    <ActionButtons>
                      <Button
                        size="small"
                        icon={<ApiOutlined />}
                        loading={testLoading}
                        onClick={() => handleTest(model)}
                        title="连通性测试"
                      />
                      <Button
                        size="small"
                        icon={<EditOutlined />}
                        onClick={() => handleEdit(model)}
                        title="编辑"
                      />
                      <Popconfirm
                        getPopupContainer={getAiWindowContainer}
                        title="确定删除该向量模型配置？"
                        description="删除后无法恢复，已引用该模型的知识库将无法使用向量搜索"
                        onConfirm={() => handleDelete(model.id)}
                        okText="确定"
                        cancelText="取消"
                      >
                        <Button
                          size="small"
                          danger
                          icon={<DeleteOutlined />}
                          title="删除"
                        />
                      </Popconfirm>
                    </ActionButtons>
                  </ModelHeader>
                </ModelCard>
              );
            })
          )}
        </ListContainer>
      </Drawer>

      {/* info 新增/编辑弹窗 */}
      <VectorModelFormModal
        open={formModalOpen}
        editingModel={editingModel}
        onClose={handleFormModalClose}
        onSuccess={handleSaveSuccess}
      />
    </>
  );
};

export default VectorModelManager;
