// info 知识库 RAG 配置弹窗（嵌入模型变更时按数据量决定重建）
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Form, message } from 'antd';
import {
  useKnowledgeBaseEdit,
  useKnowledgeBaseRestore,
} from '../../../apis/knowledgeBase';
import { useVectorModelList } from '../../../apis/vectorModel';
import type { KnowledgeBaseModel, VectorModelConfig } from '../../../apis/knowledgeTypes';
import { EditorThemeModal } from '../../../components/common/editorThemeModal.styles';
import { KnowledgeFormAdvanced } from './KnowledgeFormAdvanced';
import { DEFAULT_KNOWLEDGE_FORM, resolveEmbeddingMode, type KnowledgeFormValues } from './knowledgeUi';

/** RAG 配置弹窗入参 */
interface KnowledgeRagConfigDialogProps {
  /** 知识库 */
  base: KnowledgeBaseModel;
  /** 知识项数量 */
  itemCount?: number;
  /** 是否打开 */
  open: boolean;
  /** 关闭 */
  onClose: () => void;
  /** 保存成功 */
  onSaved: () => void;
  /** 需要重建知识库 */
  onRestoreNeeded: () => void;
}

/** 从知识库模型转换为表单值 */
function toValues(base: KnowledgeBaseModel): KnowledgeFormValues {
  return {
    ...DEFAULT_KNOWLEDGE_FORM,
    name: base.name,
    description: base.description,
    rootPath: base.rootPath,
    groupId: base.groupId,
    chunkSize: base.chunkSize,
    chunkOverlap: base.chunkOverlap,
    chunkStrategy: base.chunkStrategy ?? 'structured',
    chunkSeparator: base.chunkSeparator,
    embeddingMode: resolveEmbeddingMode(base.embeddingModelId),
    embeddingModelId: base.embeddingModelId,
    dimensions: base.dimensions,
    rerankModelId: base.rerankModelId,
    searchMode: base.searchMode,
    hybridAlpha: base.hybridAlpha,
    threshold: base.threshold,
    documentCount: base.documentCount,
    fileProcessorId: base.fileProcessorId ?? 'auto',
  };
}

/** 知识库 RAG 配置弹窗 */
export function KnowledgeRagConfigDialog(props: KnowledgeRagConfigDialogProps) {
  const { base, itemCount, open, onClose, onSaved, onRestoreNeeded } = props;
  const [form] = Form.useForm<KnowledgeFormValues>();
  const [saving, setSaving] = useState(false);
  const [vectorModels, setVectorModels] = useState<VectorModelConfig[]>([]);
  const [, fetchVectorModels] = useVectorModelList();
  const vectorRef = useRef(fetchVectorModels);
  vectorRef.current = fetchVectorModels;
  const [, editBase] = useKnowledgeBaseEdit();
  const [, restoreBase] = useKnowledgeBaseRestore();
  const embeddingMode = Form.useWatch('embeddingMode', form) ?? 'keyword';
  const searchMode = Form.useWatch('searchMode', form) ?? 'hybrid';
  const chunkStrategy = Form.useWatch('chunkStrategy', form) ?? 'structured';
  const currentEmbedding = Form.useWatch('embeddingModelId', form);
  const embeddingChanged = (currentEmbedding || null) !== (base.embeddingModelId || null);
  const requiresRestore = embeddingChanged && (itemCount ?? 0) > 0 && Boolean(base.embeddingModelId);

  useEffect(() => {
    if (!open) return;
    form.setFieldsValue(toValues(base));
    vectorRef
      .current({ data: undefined })
      .then((result) => setVectorModels(result?.data ?? []))
      .catch(() => setVectorModels([]));
  }, [base, form, open]);

  /** 保存 RAG 配置 */
  const submit = useCallback(async () => {
    const values = await form.validateFields();
    setSaving(true);
    try {
      const keyword = values.embeddingMode === 'keyword';
      if (requiresRestore) {
        await restoreBase({
          data: { sourceBaseId: base.id, name: `${base.name} (重建)` },
        });
        message.success('知识库重建任务已触发');
        onRestoreNeeded();
        return;
      }
      await editBase({
        data: {
          id: base.id,
          embeddingModelId: keyword ? undefined : values.embeddingModelId,
          dimensions: keyword ? undefined : values.dimensions,
          rerankModelId: keyword ? undefined : values.rerankModelId,
          documentCount: values.documentCount,
          threshold: values.threshold,
          searchMode: values.searchMode,
          hybridAlpha: values.hybridAlpha,
          chunkStrategy: values.chunkStrategy,
          chunkSeparator: values.chunkSeparator,
          chunkSize: values.chunkSize,
          chunkOverlap: values.chunkOverlap,
          fileProcessorId: values.fileProcessorId,
        },
      });
      message.success('RAG 配置已保存');
      onSaved();
      onClose();
    } catch (error) {
      if (!(error && typeof error === 'object' && 'errorFields' in error)) {
        message.error('RAG 配置保存失败');
      }
    } finally {
      setSaving(false);
    }
  }, [base.id, base.name, editBase, form, onClose, onRestoreNeeded, onSaved, requiresRestore, restoreBase]);

  /** 嵌入模型选项 */
  const embeddingOptions = vectorModels
    .filter((model) => model.purpose === 'embedding' || model.purpose === 'both')
    .map((model) => ({
      label: `${model.name} (${model.modelId})`,
      value: `${model.provider}/${model.modelId}`,
      dimensions: model.dimensions,
    }));
  const rerankOptions = vectorModels
    .filter((model) => model.purpose === 'rerank' || model.purpose === 'both')
    .map((model) => ({
      label: `${model.name} (${model.modelId})`,
      value: `${model.provider}/${model.modelId}`,
    }));

  return (
    <EditorThemeModal
      title={`RAG 配置：${base.name}`}
      open={open}
      onCancel={onClose}
      onOk={() => void submit()}
      okText={requiresRestore ? '保存并重建知识库' : '保存'}
      cancelText="取消"
      confirmLoading={saving}
      width={680}
    >
      {embeddingChanged ? (
        <Alert
          type={requiresRestore ? 'warning' : 'info'}
          showIcon
          message={
            requiresRestore
              ? '切换嵌入模型将重建知识库并重新索引所有知识项'
              : '知识库为空或首次配置，配置将直接保存'
          }
          className="ref-kb-rag-alert"
        />
      ) : null}
      <Form form={form} layout="vertical" initialValues={DEFAULT_KNOWLEDGE_FORM}>
        <KnowledgeFormAdvanced
          form={form}
          embeddingMode={embeddingMode}
          searchMode={searchMode}
          chunkStrategy={chunkStrategy}
          embeddingOptions={embeddingOptions}
          rerankOptions={rerankOptions}
        />
      </Form>
    </EditorThemeModal>
  );
}
