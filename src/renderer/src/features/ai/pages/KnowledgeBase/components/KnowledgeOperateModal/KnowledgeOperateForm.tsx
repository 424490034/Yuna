import React, { useCallback, useMemo } from 'react';
import {
  Form,
  Input,
  TextArea,
} from '../../../../../../components/Form';
import { FolderSelectInput } from '../../../../../../components/Form/FolderSelectInput';
import {
  useAIKnowledgeCreate,
  useAIKnowledgeEdit,
} from '../../../../../../apis/ai/knowledge';
import { useKnowledgeBaseStoreContext } from '../../providers/useKnowledgeBaseStore';
import { useMessage } from '../../../../../../hooks/useMessage';
import {
  KnowledgeOperateFormDict,
  KnowledgeOperateFormKeys,
  KnowledgeOperateFormValues,
} from '../../consts/knowledgeForm';
import { Collapse, InputNumber, Radio, Slider } from 'antd';
import styled from 'styled-components';
import LocalEmbeddingDownloadButton from './LocalEmbeddingDownloadButton';

// info 可滚动表单内容区域（最大高度400px，超出滚动）
const ScrollableFormBody = styled.div`
  max-height: 400px;
  overflow-y: auto;
  padding-right: 4px;
`;

type KnowledgeOperateFormProps = {
  onClose: () => void;
};

export const KnowledgeOperateForm = ({
  onClose,
}: KnowledgeOperateFormProps) => {
  const { editingItem, refresh } = useKnowledgeBaseStoreContext();

  const [{ loading: createLoading }, createKnowledge] = useAIKnowledgeCreate(
    {} as KnowledgeOperateFormValues,
  );
  const [{ loading: editLoading }, editKnowledge] = useAIKnowledgeEdit({
    id: 0,
  });

  const { success } = useMessage('ai-content-wrapper');

  const [form] = Form.useForm<KnowledgeOperateFormValues>();

  // info 监听搜索模式，控制 hybridAlpha 显示
  const searchMode = Form.useWatch(KnowledgeOperateFormKeys.SearchMode, form);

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
      onClose();
      refresh();
    },
    [createKnowledge, editKnowledge, editingItem, onClose, refresh, success],
  );

  // 本地 embedding 下载完成后自动选择
  const handleLocalEmbeddingSelected = useCallback(
    (modelId: string, dimensions: number) => {
      form.setFieldsValue({
        [KnowledgeOperateFormKeys.EmbeddingModelId]: modelId,
        [KnowledgeOperateFormKeys.Dimensions]: dimensions,
      });
    },
    [form],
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
      [KnowledgeOperateFormKeys.EmbeddingModelId]: editingItem.embeddingModelId,
      [KnowledgeOperateFormKeys.Dimensions]: editingItem.dimensions,
      [KnowledgeOperateFormKeys.RerankModelId]: editingItem.rerankModelId,
      [KnowledgeOperateFormKeys.Threshold]: editingItem.threshold,
      [KnowledgeOperateFormKeys.DocumentCount]: editingItem.documentCount,
      [KnowledgeOperateFormKeys.SearchMode]: editingItem.searchMode,
      [KnowledgeOperateFormKeys.HybridAlpha]: editingItem.hybridAlpha,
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

                  {/* info 嵌入模型选择 */}
                  <Form.Item
                    label={KnowledgeOperateFormDict[KnowledgeOperateFormKeys.EmbeddingModelId]}
                    name={KnowledgeOperateFormKeys.EmbeddingModelId}
                    tooltip="选择支持 embedding 的模型，格式 providerKey/modelId。不选则仅使用关键词搜索"
                  >
                    <Input
                      placeholder="例: openai/text-embedding-3-small"
                      suffix={
                        <LocalEmbeddingDownloadButton onSelected={handleLocalEmbeddingSelected} />
                      }
                    />
                  </Form.Item>

                  {/* info 向量维度输入 */}
                  <Form.Item
                    label={KnowledgeOperateFormDict[KnowledgeOperateFormKeys.Dimensions]}
                    name={KnowledgeOperateFormKeys.Dimensions}
                    tooltip="向量维度，需与所选 embedding 模型一致。常见值：384/768/1024/1536"
                  >
                    <InputNumber
                      min={256}
                      max={4096}
                      step={128}
                      style={{ width: '100%' }}
                      placeholder="自动"
                    />
                  </Form.Item>

                  {/* info 重排序模型选择 */}
                  <Form.Item
                    label={KnowledgeOperateFormDict[KnowledgeOperateFormKeys.RerankModelId]}
                    name={KnowledgeOperateFormKeys.RerankModelId}
                    tooltip="可选，选择支持 rerank 的模型以提升搜索精度"
                  >
                    <Input placeholder="例: cohere/rerank-english-v2.0" />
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