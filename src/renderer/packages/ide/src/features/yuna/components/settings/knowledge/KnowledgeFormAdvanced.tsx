// info 知识库表单高级配置（分块 / 嵌入 / 检索 / 文件解析）
import { Collapse, Form, Input, InputNumber, Radio, Select, Slider } from 'antd';
import type { FormInstance } from 'antd';
import { LocalEmbeddingDownloadButton } from './LocalEmbeddingDownloadButton';
import { FILE_PROCESSOR_OPTIONS, type KnowledgeFormValues } from './knowledgeUi';
import type { KnowledgeSearchMode } from '../../../apis/knowledgeTypes';

/** 高级配置入参 */
interface KnowledgeFormAdvancedProps {
  /** 表单实例 */
  form: FormInstance<KnowledgeFormValues>;
  /** 当前嵌入模式 */
  embeddingMode: 'keyword' | 'online' | 'local';
  /** 当前搜索模式 */
  searchMode: KnowledgeSearchMode;
  /** 当前分块策略 */
  chunkStrategy: 'structured' | 'delimiter';
  /** 在线嵌入模型选项 */
  embeddingOptions: Array<{ label: string; value: string; dimensions?: number }>;
  /** 重排序模型选项 */
  rerankOptions: Array<{ label: string; value: string }>;
}

/** 知识库高级配置折叠区 */
export function KnowledgeFormAdvanced(props: KnowledgeFormAdvancedProps) {
  const {
    form,
    embeddingMode,
    searchMode,
    chunkStrategy,
    embeddingOptions,
    rerankOptions,
  } = props;

  return (
    <Collapse
      ghost
      items={[
        {
          key: 'advanced',
          label: '高级配置（分块 / 嵌入 / 检索）',
          children: (
            <>
              <Form.Item label="分块大小（tokens）" name="chunkSize">
                <InputNumber min={256} max={4096} step={128} className="ref-kb-full" />
              </Form.Item>
              <Form.Item label="分块重叠（tokens）" name="chunkOverlap">
                <InputNumber min={0} max={2048} step={64} className="ref-kb-full" />
              </Form.Item>
              <Form.Item label="分块策略" name="chunkStrategy">
                <Radio.Group>
                  <Radio.Button value="structured">结构感知</Radio.Button>
                  <Radio.Button value="delimiter">分隔符分块</Radio.Button>
                </Radio.Group>
              </Form.Item>
              {chunkStrategy === 'delimiter' ? (
                <Form.Item label="分隔符" name="chunkSeparator">
                  <Input placeholder="例如：\n\n" />
                </Form.Item>
              ) : null}
              <Form.Item label="嵌入模型" name="embeddingMode">
                <Radio.Group optionType="button" buttonStyle="solid">
                  <Radio.Button value="keyword">关键词搜索</Radio.Button>
                  <Radio.Button value="online">在线模型</Radio.Button>
                  <Radio.Button value="local">本地模型</Radio.Button>
                </Radio.Group>
              </Form.Item>
              {embeddingMode === 'online' ? (
                <>
                  <Form.Item label="在线嵌入模型" name="embeddingModelId">
                    <Select
                      allowClear
                      showSearch
                      optionFilterProp="label"
                      placeholder="选择嵌入模型"
                      options={embeddingOptions}
                      onChange={(value) => {
                        const matched = embeddingOptions.find((item) => item.value === value);
                        form.setFieldValue('dimensions', matched?.dimensions);
                      }}
                    />
                  </Form.Item>
                  <Form.Item label="向量维度" name="dimensions">
                    <InputNumber min={64} max={8192} step={64} className="ref-kb-full" />
                  </Form.Item>
                  <Form.Item label="重排序模型（可选）" name="rerankModelId">
                    <Select allowClear showSearch optionFilterProp="label" options={rerankOptions} />
                  </Form.Item>
                </>
              ) : null}
              {embeddingMode === 'local' ? (
                <Form.Item label="本地嵌入模型">
                  <LocalEmbeddingDownloadButton
                    onSelected={(modelId, dimensions) => {
                      form.setFieldsValue({ embeddingModelId: modelId, dimensions });
                    }}
                  />
                  <div className="ref-kb-form-hint">下载完成后自动填充模型 ID 与维度</div>
                </Form.Item>
              ) : null}
              <Form.Item label="搜索模式" name="searchMode">
                <Radio.Group>
                  <Radio.Button value="hybrid">混合搜索</Radio.Button>
                  <Radio.Button value="vector">向量搜索</Radio.Button>
                  <Radio.Button value="keyword">关键词搜索</Radio.Button>
                </Radio.Group>
              </Form.Item>
              {searchMode === 'hybrid' ? (
                <Form.Item label="混合权重" name="hybridAlpha">
                  <Slider min={0} max={1} step={0.05} marks={{ 0: '关键词', 0.5: '均衡', 1: '向量' }} />
                </Form.Item>
              ) : null}
              <Form.Item label="相似度阈值" name="threshold">
                <Slider min={0} max={1} step={0.05} marks={{ 0: '0', 0.5: '0.5', 1: '1' }} />
              </Form.Item>
              <Form.Item label="检索返回条数" name="documentCount">
                <InputNumber min={1} max={50} className="ref-kb-full" addonAfter="条" />
              </Form.Item>
              <Form.Item label="文件解析引擎" name="fileProcessorId">
                <Select options={FILE_PROCESSOR_OPTIONS} />
              </Form.Item>
            </>
          ),
        },
      ]}
    />
  );
}
