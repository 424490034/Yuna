import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Form,
  Input,
  TextArea,
} from '../../../../../../components/Form';
import { FolderSelectInput } from '../../../../../../components/Form/FolderSelectInput';
import {
  useAIKnowledgeCreate,
  useAIKnowledgeEdit,
  useAIKnowledgeGroupList,
  type KnowledgeGroup,
} from '../../../../../../apis/ai/knowledge';
import {
  useAIKnowledgeVectorModelList,
  type VectorModelConfig,
} from '../../../../../../apis/ai/vectorModel';
import { useKnowledgeBaseStoreContext } from '../../providers/useKnowledgeBaseStore';
import { useMessage } from '../../../../../../hooks/useMessage';
import {
  KnowledgeOperateFormDict,
  KnowledgeOperateFormKeys,
  KnowledgeOperateFormValues,
} from '../../consts/knowledgeForm';
import { Collapse, InputNumber, Radio, Select, Slider, Tag } from 'antd';
import styled from 'styled-components';
import LocalEmbeddingDownloadButton from './LocalEmbeddingDownloadButton';
import { Color } from '../../../../../../styles/Color';
import { FontSize } from '../../../../../../styles/FontSize';

// info 嵌入模型选择模式
type EmbeddingMode = 'online' | 'local' | 'keyword';

// info 可滚动表单内容区域（最大高度400px，超出滚动）
const ScrollableFormBody = styled.div`
  max-height: 400px;
  overflow-y: auto;
  padding-right: 4px;
`;

// info 嵌入模型选择器外壳
const EmbeddingModeWrapper = styled.div`
  display: flex;
  flex-direction: column;
  gap: 12px;
`;

// info 嵌入模型选择提示
const EmbeddingModeHint = styled.div`
  font-size: ${FontSize.Small};
  color: ${Color.TextSecondary};
  line-height: 1.5;
  padding: 4px 0;
`;

// info 本地模型下载区域
const LocalModelArea = styled.div`
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 8px 12px;
  background: rgba(0, 0, 0, 0.02);
  border-radius: 6px;
`;

type KnowledgeOperateFormProps = {
  onClose: () => void;
};

export const KnowledgeOperateForm = ({
  onClose,
}: KnowledgeOperateFormProps) => {
  const { editingItem, refresh, defaultGroupId, onSetDefaultGroupId } =
    useKnowledgeBaseStoreContext();

  const [{ loading: createLoading }, createKnowledge] = useAIKnowledgeCreate(
    {} as KnowledgeOperateFormValues,
  );
  const [{ loading: editLoading }, editKnowledge] = useAIKnowledgeEdit({
    id: 0,
  });

  const { success } = useMessage('ai-content-wrapper');

  const [form] = Form.useForm<KnowledgeOperateFormValues>();

  // info 分组列表加载
  const [groups, setGroups] = useState<KnowledgeGroup[]>([]);
  const [, fetchGroups] = useAIKnowledgeGroupList();
  useEffect(() => {
    fetchGroups({ data: undefined }).then((res) => {
      setGroups(res?.data || []);
    }).catch(() => {
      // info 静默失败
    });
  }, [fetchGroups]);

  // info 向量模型配置列表加载
  const [vectorModels, setVectorModels] = useState<VectorModelConfig[]>([]);
  const [, fetchVectorModels] = useAIKnowledgeVectorModelList();
  useEffect(() => {
    fetchVectorModels({ data: undefined }).then((res) => {
      setVectorModels(res?.data || []);
    }).catch(() => {
      // info 静默失败
    });
  }, [fetchVectorModels]);

  // info 嵌入模型选择模式（在线/本地/关键词）
  const [embeddingMode, setEmbeddingMode] = useState<EmbeddingMode>('keyword');

  // info 编辑模式时，根据已有值初始化嵌入模型选择模式
  useEffect(() => {
    if (editingItem?.embeddingModelId) {
      if (editingItem.embeddingModelId.startsWith('local-embedding/')) {
        setEmbeddingMode('local');
      } else {
        setEmbeddingMode('online');
      }
    } else {
      setEmbeddingMode('keyword');
    }
  }, [editingItem]);

  // info 新建模式时，如果存在 defaultGroupId，预选分组
  useEffect(() => {
    if (!editingItem && defaultGroupId) {
      form.setFieldsValue({
        [KnowledgeOperateFormKeys.GroupId]: defaultGroupId,
      });
    }
  }, [defaultGroupId, editingItem, form]);

  // info 监听搜索模式，控制 hybridAlpha 显示
  const searchMode = Form.useWatch(KnowledgeOperateFormKeys.SearchMode, form);
  // info 监听分块策略，控制分隔符输入显示
  const chunkStrategy = Form.useWatch(KnowledgeOperateFormKeys.ChunkStrategy, form);

  const handleFinish = useCallback(
    async (values: KnowledgeOperateFormValues) => {
      if (editingItem) {
        await editKnowledge({
          data: {
            id: editingItem.id,
            ...values,
          },
        });
        success('更新成功');
      } else {
        await createKnowledge({
          data: values,
        });
        success('创建成功');
      }
      onSetDefaultGroupId(undefined);
      onClose();
      refresh();
    },
    [
      createKnowledge,
      editKnowledge,
      editingItem,
      onClose,
      refresh,
      success,
      onSetDefaultGroupId,
    ],
  );

  // info 本地 embedding 下载完成后自动选择
  const handleLocalEmbeddingSelected = useCallback(
    (modelId: string, dimensions: number) => {
      form.setFieldsValue({
        [KnowledgeOperateFormKeys.EmbeddingModelId]: modelId,
        [KnowledgeOperateFormKeys.Dimensions]: dimensions,
      });
    },
    [form],
  );

  // info 根据用途过滤向量模型列表
  const embeddingModelOptions = useMemo(() => {
    return vectorModels
      .filter((m) => m.purpose === 'embedding' || m.purpose === 'both')
      .map((m) => ({
        label: `${m.name} (${m.modelId})`,
        value: `${m.provider}/${m.modelId}`,
        dimensions: m.dimensions,
      }));
  }, [vectorModels]);

  const rerankModelOptions = useMemo(() => {
    return vectorModels
      .filter((m) => m.purpose === 'rerank' || m.purpose === 'both')
      .map((m) => ({
        label: `${m.name} (${m.modelId})`,
        value: `${m.provider}/${m.modelId}`,
      }));
  }, [vectorModels]);

  // info 选择嵌入模型时自动填充维度
  const handleEmbeddingModelChange = useCallback(
    (value: string | undefined) => {
      form.setFieldsValue({
        [KnowledgeOperateFormKeys.EmbeddingModelId]: value,
        [KnowledgeOperateFormKeys.Dimensions]: undefined,
      });
      if (value) {
        const selected = embeddingModelOptions.find((o) => o.value === value);
        if (selected?.dimensions) {
          form.setFieldsValue({
            [KnowledgeOperateFormKeys.Dimensions]: selected.dimensions,
          });
        }
      }
    },
    [form, embeddingModelOptions],
  );

  const initialValues = useMemo<KnowledgeOperateFormValues | undefined>(() => {
    if (!editingItem) {
      return undefined;
    }
    return {
      [KnowledgeOperateFormKeys.Name]: editingItem.name,
      [KnowledgeOperateFormKeys.Description]: editingItem.description,
      [KnowledgeOperateFormKeys.RootPath]: editingItem.rootPath,
      [KnowledgeOperateFormKeys.ChunkSize]: editingItem.chunkSize,
      [KnowledgeOperateFormKeys.ChunkOverlap]: editingItem.chunkOverlap,
      [KnowledgeOperateFormKeys.ChunkStrategy]: editingItem.chunkStrategy,
      [KnowledgeOperateFormKeys.ChunkSeparator]: editingItem.chunkSeparator,
      [KnowledgeOperateFormKeys.EmbeddingModelId]: editingItem.embeddingModelId,
      [KnowledgeOperateFormKeys.Dimensions]: editingItem.dimensions,
      [KnowledgeOperateFormKeys.RerankModelId]: editingItem.rerankModelId,
      [KnowledgeOperateFormKeys.Threshold]: editingItem.threshold,
      [KnowledgeOperateFormKeys.DocumentCount]: editingItem.documentCount,
      [KnowledgeOperateFormKeys.SearchMode]: editingItem.searchMode,
      [KnowledgeOperateFormKeys.HybridAlpha]: editingItem.hybridAlpha,
      [KnowledgeOperateFormKeys.GroupId]: editingItem.groupId,
    };
  }, [editingItem]);

  return (
    <Form
      layout="horizontal"
      labelCol={{ span: 6 }}
      wrapperCol={{ span: 18 }}
      style={{ width: '100%' }}
      onFinish={handleFinish}
      cancelProps={{
        onClick: onClose,
        loading: createLoading || editLoading,
      }}
      submitProps={{
        loading: createLoading || editLoading,
      }}
      shouldShowFooter
      colon
      form={form}
      initialValues={initialValues}
    >
      <ScrollableFormBody>
        <Form.Item
          label={KnowledgeOperateFormDict[KnowledgeOperateFormKeys.Name]}
          name={KnowledgeOperateFormKeys.Name}
          rules={[
            {
              required: true,
              message: '请输入知识库名称',
            },
          ]}
        >
          <Input maxLength={50} />
        </Form.Item>
        <Form.Item
          label={KnowledgeOperateFormDict[KnowledgeOperateFormKeys.Description]}
          name={KnowledgeOperateFormKeys.Description}
          rules={[
            {
              required: true,
              message: '请输入知识库介绍',
            },
          ]}
        >
          <TextArea
            rows={3}
            maxLength={200}
            placeholder="请输入方便ai理解的知识库简介(如:这是一个工作事项知识库，包含工作中的待办事项说明等。)"
          />
        </Form.Item>
        <Form.Item
          label={KnowledgeOperateFormDict[KnowledgeOperateFormKeys.RootPath]}
          name={KnowledgeOperateFormKeys.RootPath}
          rules={[
            {
              required: true,
              message: '请选择知识库根目录',
            },
          ]}
        >
          <FolderSelectInput placeholder="请选择知识库所在文件夹(支持txt,markdown类型文件)" />
        </Form.Item>

        {/* info 所属分组 */}
        <Form.Item
          label={KnowledgeOperateFormDict[KnowledgeOperateFormKeys.GroupId]}
          name={KnowledgeOperateFormKeys.GroupId}
        >
          <Select
            allowClear
            placeholder="选择分组（可选）"
            options={groups.map((g) => ({ label: g.name, value: g.id }))}
          />
        </Form.Item>

        {/* info RAG 高级配置折叠区 */}
        <Collapse
          ghost
          items={[
            {
              key: 'rag-config',
              label: '高级配置（分块 / 检索引擎）',
              children: (
                <>
                  {/* info 分块设置 */}
                  <Form.Item
                    label={KnowledgeOperateFormDict[KnowledgeOperateFormKeys.ChunkSize]}
                    name={KnowledgeOperateFormKeys.ChunkSize}
                    tooltip="文本分块大小，影响检索粒度。值越小检索越精确但可能丢失语义上下文"
                  >
                    <InputNumber
                      min={256}
                      max={4096}
                      step={128}
                      style={{ width: '100%' }}
                      addonAfter="tokens"
                    />
                  </Form.Item>
                  <Form.Item
                    label={KnowledgeOperateFormDict[KnowledgeOperateFormKeys.ChunkOverlap]}
                    name={KnowledgeOperateFormKeys.ChunkOverlap}
                    tooltip="相邻分块的重叠量，防止关键信息被切分到两个块中"
                    dependencies={[KnowledgeOperateFormKeys.ChunkSize]}
                    rules={[
                      ({ getFieldValue }) => ({
                        validator(_, value) {
                          const chunkSize = getFieldValue(KnowledgeOperateFormKeys.ChunkSize) || 1024;
                          if (value !== undefined && value > chunkSize / 2) {
                            return Promise.reject(
                              new Error(`重叠量不能超过分块大小的一半（当前上限: ${Math.floor(chunkSize / 2)}）`),
                            );
                          }
                          return Promise.resolve();
                        },
                      }),
                    ]}
                  >
                    <InputNumber
                      min={0}
                      max={2048}
                      step={64}
                      style={{ width: '100%' }}
                      addonAfter="tokens"
                    />
                  </Form.Item>

                  {/* info 分块策略 */}
                  <Form.Item
                    label={KnowledgeOperateFormDict[KnowledgeOperateFormKeys.ChunkStrategy]}
                    name={KnowledgeOperateFormKeys.ChunkStrategy}
                    tooltip="structured：按 Markdown 标题结构分块，保持语义完整性；delimiter：按指定分隔符分块"
                  >
                    <Radio.Group>
                      <Radio.Button value="structured">结构化</Radio.Button>
                      <Radio.Button value="delimiter">分隔符</Radio.Button>
                    </Radio.Group>
                  </Form.Item>

                  {/* info 分隔符输入（仅 delimiter 策略时显示） */}
                  {chunkStrategy === 'delimiter' && (
                    <Form.Item
                      label={KnowledgeOperateFormDict[KnowledgeOperateFormKeys.ChunkSeparator]}
                      name={KnowledgeOperateFormKeys.ChunkSeparator}
                      tooltip="自定义分隔符，默认 \\n\\n（段落分隔）"
                    >
                      <Input placeholder="\n\n" />
                    </Form.Item>
                  )}

                  {/* info 嵌入模型选择 */}
                  <Form.Item
                    label={KnowledgeOperateFormDict[KnowledgeOperateFormKeys.EmbeddingModelId]}
                    tooltip="选择嵌入模型用于语义搜索。不选则仅使用关键词搜索"
                  >
                    <EmbeddingModeWrapper>
                      <Radio.Group
                        value={embeddingMode}
                        onChange={(e) => {
                          const mode = e.target.value as EmbeddingMode;
                          setEmbeddingMode(mode);
                          // info 切换模式时自动更新表单字段值
                          if (mode === 'keyword') {
                            form.setFieldsValue({
                              [KnowledgeOperateFormKeys.EmbeddingModelId]: undefined,
                              [KnowledgeOperateFormKeys.Dimensions]: undefined,
                              [KnowledgeOperateFormKeys.RerankModelId]: undefined,
                            });
                          }
                        }}
                        optionType="button"
                        buttonStyle="solid"
                      >
                        <Radio.Button value="keyword">
                          <Tag color="default" style={{ marginRight: 4 }}>🔍</Tag>
                          关键词搜索
                        </Radio.Button>
                        <Radio.Button value="online">
                          <Tag color="blue" style={{ marginRight: 4 }}>☁️</Tag>
                          在线模型
                        </Radio.Button>
                        <Radio.Button value="local">
                          <Tag color="green" style={{ marginRight: 4 }}>💻</Tag>
                          本地模型
                        </Radio.Button>
                      </Radio.Group>

                      {/* info 关键词搜索模式提示 */}
                      {embeddingMode === 'keyword' && (
                        <EmbeddingModeHint>
                          仅使用关键词匹配（BM25 + FTS5 全文搜索），不需要配置嵌入模型和 API 密钥。
                          适合简单文本搜索场景。
                        </EmbeddingModeHint>
                      )}

                      {/* info 在线模型模式 */}
                      {embeddingMode === 'online' && (
                        <>
                          <EmbeddingModeHint>
                            从已配置的向量模型中选择嵌入模型进行语义搜索。如需添加新模型，请先关闭此窗口，
                            在知识库页面点击「向量模型管理」进行配置。
                          </EmbeddingModeHint>
                          <Form.Item
                            name={KnowledgeOperateFormKeys.EmbeddingModelId}
                            rules={[
                              {
                                required: true,
                                message: '请选择在线嵌入模型',
                              },
                            ]}
                          >
                            <Select
                              placeholder="选择嵌入模型"
                              allowClear
                              showSearch
                              optionFilterProp="label"
                              options={embeddingModelOptions}
                              onChange={handleEmbeddingModelChange}
                              notFoundContent={
                                <div style={{ textAlign: 'center', padding: 8 }}>
                                  暂无 Embedding 模型配置，请先关闭弹窗
                                  <br />在知识库页面点击「向量模型管理」添加
                                </div>
                              }
                            />
                          </Form.Item>
                          <Form.Item
                            label={KnowledgeOperateFormDict[KnowledgeOperateFormKeys.Dimensions]}
                            name={KnowledgeOperateFormKeys.Dimensions}
                            tooltip="向量维度，选择嵌入模型后自动填充，也可手动调整"
                          >
                            <InputNumber
                              min={256}
                              max={4096}
                              step={128}
                              style={{ width: '100%' }}
                              placeholder="自动"
                            />
                          </Form.Item>
                          <Form.Item
                            label={KnowledgeOperateFormDict[KnowledgeOperateFormKeys.RerankModelId]}
                            name={KnowledgeOperateFormKeys.RerankModelId}
                            tooltip="可选，选择支持 rerank 的模型以提升搜索精度"
                          >
                            <Select
                              placeholder="选择重排序模型（可选）"
                              allowClear
                              showSearch
                              optionFilterProp="label"
                              options={rerankModelOptions}
                              notFoundContent={
                                <div style={{ textAlign: 'center', padding: 8 }}>
                                  暂无 Rerank 模型配置
                                </div>
                              }
                            />
                          </Form.Item>
                        </>
                      )}

                      {/* info 本地模型模式 */}
                      {embeddingMode === 'local' && (
                        <>
                          <EmbeddingModeHint>
                            使用本地嵌入模型，无需 API 密钥。首次使用需要下载模型文件。
                          </EmbeddingModeHint>
                          <LocalModelArea>
                            <LocalEmbeddingDownloadButton onSelected={handleLocalEmbeddingSelected} />
                            <span style={{ fontSize: FontSize.Small, color: Color.TextSecondary }}>
                              下载完成后自动填充模型 ID 和维度
                            </span>
                          </LocalModelArea>
                        </>
                      )}
                    </EmbeddingModeWrapper>
                  </Form.Item>

                  {/* info 搜索设置 */}
                  <Form.Item
                    label={KnowledgeOperateFormDict[KnowledgeOperateFormKeys.SearchMode]}
                    name={KnowledgeOperateFormKeys.SearchMode}
                  >
                    <Radio.Group>
                      <Radio.Button value="hybrid">混合搜索</Radio.Button>
                      <Radio.Button value="vector">向量搜索</Radio.Button>
                      <Radio.Button value="keyword">关键词搜索</Radio.Button>
                    </Radio.Group>
                  </Form.Item>

                  {/* info 混合搜索权重（仅 hybrid 模式显示） */}
                  {searchMode === 'hybrid' && (
                    <Form.Item
                      label={KnowledgeOperateFormDict[KnowledgeOperateFormKeys.HybridAlpha]}
                      name={KnowledgeOperateFormKeys.HybridAlpha}
                      tooltip="0 = 纯关键词，1 = 纯向量。值越大向量搜索比重越高"
                    >
                      <Slider
                        min={0}
                        max={1}
                        step={0.05}
                        marks={{
                          0: '关键词',
                          0.5: '均衡',
                          1: '向量',
                        }}
                        tooltip={{
                          formatter: (value) => `${value}`,
                        }}
                      />
                    </Form.Item>
                  )}

                  {/* info 检索过滤参数 */}
                  <Form.Item
                    label={KnowledgeOperateFormDict[KnowledgeOperateFormKeys.Threshold]}
                    name={KnowledgeOperateFormKeys.Threshold}
                    tooltip="相似度阈值，低于此值的结果将被过滤"
                  >
                    <Slider
                      min={0}
                      max={1}
                      step={0.05}
                      marks={{
                        0: '0',
                        0.5: '0.5',
                        1: '1',
                      }}
                      tooltip={{
                        formatter: (value) => `${value}`,
                      }}
                    />
                  </Form.Item>
                  <Form.Item
                    label={KnowledgeOperateFormDict[KnowledgeOperateFormKeys.DocumentCount]}
                    name={KnowledgeOperateFormKeys.DocumentCount}
                    tooltip="检索时返回的最大文档数"
                  >
                    <InputNumber
                      min={1}
                      max={50}
                      style={{ width: '100%' }}
                      addonAfter="条"
                    />
                  </Form.Item>
                </>
              ),
            },
          ]}
        />
      </ScrollableFormBody>
    </Form>
  );
};