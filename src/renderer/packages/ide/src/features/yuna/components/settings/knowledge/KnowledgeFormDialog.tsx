// info 知识库新建/编辑弹窗（基础信息 + RAG 高级配置）
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button, Form, Input, Select, message } from 'antd';
import { FolderOpenOutlined } from '@ant-design/icons';
import { IpcMainKey } from '../../../../../../../../../main/consts';
import {
  useKnowledgeBaseCreate,
  useKnowledgeBaseEdit,
} from '../../../apis/knowledgeBase';
import { useVectorModelList } from '../../../apis/vectorModel';
import type {
  KnowledgeBaseModel,
  KnowledgeGroup,
  VectorModelConfig,
} from '../../../apis/knowledgeTypes';
import { EditorThemeModal } from '../../../components/common/editorThemeModal.styles';
import { KnowledgeFormAdvanced } from './KnowledgeFormAdvanced';
import {
  DEFAULT_KNOWLEDGE_FORM,
  resolveEmbeddingMode,
  type KnowledgeFormValues,
} from './knowledgeUi';

/** 表单弹窗入参 */
interface KnowledgeFormDialogProps {
  /** 是否打开 */
  open: boolean;
  /** 编辑的知识库（为空则新建） */
  base?: KnowledgeBaseModel;
  /** 分组列表 */
  groups: KnowledgeGroup[];
  /** 新建时默认分组 */
  defaultGroupId?: string;
  /** 关闭 */
  onClose: () => void;
  /** 保存成功 */
  onSaved: () => void;
}

/** 从知识库模型转换为表单值 */
function toFormValues(base: KnowledgeBaseModel): KnowledgeFormValues {
  return {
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

/** 知识库表单弹窗 */
export function KnowledgeFormDialog(props: KnowledgeFormDialogProps) {
  const { open, base, groups, defaultGroupId, onClose, onSaved } = props;
  const [form] = Form.useForm<KnowledgeFormValues>();
  const [saving, setSaving] = useState(false);
  const [vectorModels, setVectorModels] = useState<VectorModelConfig[]>([]);
  const [, fetchVectorModels] = useVectorModelList();
  const vectorRef = useRef(fetchVectorModels);
  vectorRef.current = fetchVectorModels;
  const [, createBase] = useKnowledgeBaseCreate();
  const [, editBase] = useKnowledgeBaseEdit();
  const embeddingMode = Form.useWatch('embeddingMode', form) ?? 'keyword';
  const searchMode = Form.useWatch('searchMode', form) ?? 'hybrid';
  const chunkStrategy = Form.useWatch('chunkStrategy', form) ?? 'structured';

  /** 打开时重置表单并加载向量模型 */
  useEffect(() => {
    if (!open) return;
    form.resetFields();
    form.setFieldsValue(
      base ? toFormValues(base) : { ...DEFAULT_KNOWLEDGE_FORM, groupId: defaultGroupId },
    );
    vectorRef
      .current({ data: undefined })
      .then((result) => setVectorModels(result?.data ?? []))
      .catch(() => setVectorModels([]));
  }, [base, defaultGroupId, form, open]);

  /** 选择知识库根目录 */
  const pickRootPath = useCallback(async () => {
    const result = (await window.electron?.ipcRenderer.invokeMessage(IpcMainKey.DialogOpen, [
      { title: '选择知识库根目录', properties: ['openDirectory', 'createDirectory'] },
    ])) as { canceled: boolean; filePaths: string[] } | undefined;
    if (!result?.canceled && result?.filePaths?.length) {
      form.setFieldValue('rootPath', result.filePaths[0]);
    }
  }, [form]);

  /** 在线嵌入模型选项 */
  const embeddingOptions = useMemo(
    () =>
      vectorModels
        .filter((model) => model.purpose === 'embedding' || model.purpose === 'both')
        .map((model) => ({
          label: `${model.name} (${model.modelId})`,
          value: `${model.provider}/${model.modelId}`,
          dimensions: model.dimensions,
        })),
    [vectorModels],
  );

  /** 重排序模型选项 */
  const rerankOptions = useMemo(
    () =>
      vectorModels
        .filter((model) => model.purpose === 'rerank' || model.purpose === 'both')
        .map((model) => ({
          label: `${model.name} (${model.modelId})`,
          value: `${model.provider}/${model.modelId}`,
        })),
    [vectorModels],
  );

  /** 提交表单 */
  const submit = useCallback(async () => {
    const values = await form.validateFields();
    setSaving(true);
    try {
      const keyword = values.embeddingMode === 'keyword';
      const payload = {
        name: values.name,
        description: values.description,
        rootPath: values.rootPath,
        groupId: values.groupId,
        chunkSize: values.chunkSize,
        chunkOverlap: values.chunkOverlap,
        chunkStrategy: values.chunkStrategy,
        chunkSeparator: values.chunkSeparator,
        embeddingModelId: keyword ? undefined : values.embeddingModelId,
        dimensions: keyword ? undefined : values.dimensions,
        rerankModelId: keyword ? undefined : values.rerankModelId,
        searchMode: values.searchMode,
        hybridAlpha: values.hybridAlpha,
        threshold: values.threshold,
        documentCount: values.documentCount,
        fileProcessorId: values.fileProcessorId,
      };
      if (base) {
        await editBase({ data: { id: base.id, ...payload } });
        message.success('知识库更新成功');
      } else {
        await createBase({ data: payload });
        message.success('知识库创建成功');
      }
      onSaved();
      onClose();
    } catch (error) {
      if (!(error && typeof error === 'object' && 'errorFields' in error)) {
        message.error(base ? '知识库更新失败' : '知识库创建失败');
      }
    } finally {
      setSaving(false);
    }
  }, [base, createBase, editBase, form, onClose, onSaved]);

  return (
    <EditorThemeModal
      title={base ? `编辑知识库：${base.name}` : '新建知识库'}
      open={open}
      onCancel={onClose}
      onOk={() => void submit()}
      okText="保存"
      cancelText="取消"
      confirmLoading={saving}
      width={720}
    >
      <Form form={form} layout="vertical" initialValues={DEFAULT_KNOWLEDGE_FORM}>
        <Form.Item label="知识库名称" name="name" rules={[{ required: true, message: '请输入知识库名称' }]}>
          <Input maxLength={50} placeholder="例如：工作事项知识库" />
        </Form.Item>
        <Form.Item label="知识库介绍" name="description">
          <Input.TextArea rows={3} maxLength={200} placeholder="便于 AI 理解知识库内容范围" />
        </Form.Item>
        <Form.Item label="根目录" name="rootPath" rules={[{ required: true, message: '请选择知识库根目录' }]}>
          <Input
            readOnly
            placeholder="选择知识库所在文件夹"
            addonAfter={
              <Button type="text" size="small" icon={<FolderOpenOutlined />} onClick={() => void pickRootPath()}>
                选择
              </Button>
            }
          />
        </Form.Item>
        <Form.Item label="所属分组" name="groupId">
          <Select
            allowClear
            placeholder="选择分组（可选）"
            options={groups.map((group) => ({ label: group.name, value: group.id }))}
          />
        </Form.Item>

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
