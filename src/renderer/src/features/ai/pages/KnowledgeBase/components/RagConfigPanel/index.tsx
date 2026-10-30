import React, { useCallback, useEffect, useMemo, useState } from 'react';
import styled from 'styled-components';
import { Button, Space, Alert } from 'antd';
import { SettingOutlined } from '@ant-design/icons';
import { Color } from '../../../../../../styles/Color';
import { FontSize } from '../../../../../../styles/FontSize';
import { useMessage } from '../../../../../../hooks/useMessage';
import { useAIKnowledgeEdit } from '../../../../../../apis/ai/knowledge';
import type { AIKnowledgeModel } from '../../../../../../apis/ai/knowledge';
import EmbeddingSection from './EmbeddingSection';
import RerankSection from './RerankSection';
import RetrievalSection from './RetrievalSection';
import ChunkingSection from './ChunkingSection';
import FileProcessorSection from './FileProcessorSection';
import { Modal } from '../../../../../../components/Modal';
import { getAiWindowContainer } from '../../../../../../utils/windowContainer';

// info 嵌入模型变更路由：决定变更后如何保存
type EmbeddingModelChangeRoute =
  'save-directly' | 'enable-in-place' | 'restore';

// info 智能路由：根据 itemCount 和 previousEmbeddingModelId 决定变更策略
// - 无数据：直接保存（save-directly）
// - BM25 转向量（首次配置）：原地启用（enable-in-place），无需重建
// - 切换模型：需要重建（restore）
const resolveEmbeddingModelChangeRoute = (
  itemCount: number | undefined,
  previousEmbeddingModelId: string | null,
): EmbeddingModelChangeRoute => {
  if (itemCount === 0) {
    return 'save-directly';
  }
  if (
    previousEmbeddingModelId === null &&
    typeof itemCount === 'number' &&
    itemCount > 0
  ) {
    return 'enable-in-place';
  }
  return 'restore';
};

// info RAG 配置面板 Props
interface RagConfigPanelProps {
  base: AIKnowledgeModel;
  itemCount?: number;
  open: boolean;
  onClose: () => void;
  onSuccess: () => void;
  onRestore: (embeddingModelId: string) => void;
}

// info RAG 配置面板 - 主组件
const RagConfigPanel = ({
  base,
  itemCount,
  open,
  onClose,
  onSuccess,
  onRestore,
}: RagConfigPanelProps) => {
  // info 消息提示：挂到窗口容器，保证在详情抽屉之上可见
  const { success, error: showError } = useMessage();

  // info 表单状态
  const [embeddingModelId, setEmbeddingModelId] = useState<string | null>(
    base.embeddingModelId || null,
  );
  const [rerankModelId, setRerankModelId] = useState<string | null>(
    base.rerankModelId || null,
  );
  const [documentCount, setDocumentCount] = useState(base.documentCount);
  const [threshold, setThreshold] = useState(base.threshold);
  const [searchMode, setSearchModeRaw] = useState(base.searchMode);
  const [hybridAlpha, setHybridAlpha] = useState(base.hybridAlpha);
  const [chunkStrategy, setChunkStrategyRaw] = useState(
    base.chunkStrategy || 'structured',
  );
  const [chunkSeparator, setChunkSeparator] = useState(
    base.chunkSeparator || '',
  );
  const [chunkSize, setChunkSize] = useState(base.chunkSize);
  const [chunkOverlap, setChunkOverlap] = useState(base.chunkOverlap);
  const [fileProcessorId, setFileProcessorId] = useState(
    base.fileProcessorId || 'auto',
  );

  // info 类型安全的 setter 包装
  const setSearchMode = useCallback((mode: string) => {
    setSearchModeRaw(mode as 'hybrid' | 'vector' | 'keyword');
  }, []);
  const setChunkStrategy = useCallback((strategy: string) => {
    setChunkStrategyRaw(strategy as 'structured' | 'delimiter');
  }, []);

  // info 编辑 API
  const [{ loading: saving }, edit] = useAIKnowledgeEdit({ id: base.id });

  // info 当 base 变化时重置表单
  useEffect(() => {
    setEmbeddingModelId(base.embeddingModelId || null);
    setRerankModelId(base.rerankModelId || null);
    setDocumentCount(base.documentCount);
    setThreshold(base.threshold);
    setSearchModeRaw(base.searchMode);
    setHybridAlpha(base.hybridAlpha);
    setChunkStrategyRaw(base.chunkStrategy || 'structured');
    setChunkSeparator(base.chunkSeparator || '');
    setChunkSize(base.chunkSize);
    setChunkOverlap(base.chunkOverlap);
    setFileProcessorId(base.fileProcessorId || 'auto');
  }, [base, open]);

  // info 是否有变更
  const isDirty = useMemo(() => {
    return (
      (embeddingModelId || null) !== (base.embeddingModelId || null) ||
      (rerankModelId || null) !== (base.rerankModelId || null) ||
      documentCount !== base.documentCount ||
      threshold !== base.threshold ||
      searchMode !== base.searchMode ||
      hybridAlpha !== base.hybridAlpha ||
      chunkStrategy !== (base.chunkStrategy || 'structured') ||
      chunkSeparator !== (base.chunkSeparator || '') ||
      chunkSize !== base.chunkSize ||
      chunkOverlap !== base.chunkOverlap ||
      fileProcessorId !== (base.fileProcessorId || 'auto')
    );
  }, [
    embeddingModelId,
    rerankModelId,
    documentCount,
    threshold,
    searchMode,
    hybridAlpha,
    chunkStrategy,
    chunkSeparator,
    chunkSize,
    chunkOverlap,
    fileProcessorId,
    base,
  ]);

  // info 嵌入模型是否变更
  const embeddingModelChanged =
    embeddingModelId !== (base.embeddingModelId || null);

  // info 嵌入模型变更路由
  const embeddingModelChangeRoute = embeddingModelChanged
    ? resolveEmbeddingModelChangeRoute(itemCount, base.embeddingModelId || null)
    : null;

  const requiresRestore = embeddingModelChangeRoute === 'restore';
  const canEnableEmbeddingInPlace =
    embeddingModelChangeRoute === 'enable-in-place';

  // info 重置为初始值
  const handleReset = useCallback(() => {
    setEmbeddingModelId(base.embeddingModelId || null);
    setRerankModelId(base.rerankModelId || null);
    setDocumentCount(base.documentCount);
    setThreshold(base.threshold);
    setSearchModeRaw(base.searchMode);
    setHybridAlpha(base.hybridAlpha);
    setChunkStrategyRaw(base.chunkStrategy || 'structured');
    setChunkSeparator(base.chunkSeparator || '');
    setChunkSize(base.chunkSize);
    setChunkOverlap(base.chunkOverlap);
    setFileProcessorId(base.fileProcessorId || 'auto');
  }, [base]);

  // info 保存
  const handleSave = useCallback(async () => {
    if (!embeddingModelChanged) {
      // info 未变更嵌入模型，直接保存
      try {
        await edit({
          data: {
            id: base.id,
            embeddingModelId: embeddingModelId || undefined,
            rerankModelId: rerankModelId || undefined,
            documentCount,
            threshold,
            searchMode,
            hybridAlpha,
            chunkStrategy,
            chunkSeparator: chunkSeparator || undefined,
            chunkSize,
            chunkOverlap,
            fileProcessorId,
          },
        });
        success('RAG 配置已保存');
        onSuccess();
        onClose();
      } catch (_err) {
        showError('保存 RAG 配置失败');
      }
      return;
    }

    const route = resolveEmbeddingModelChangeRoute(
      itemCount,
      base.embeddingModelId || null,
    );

    if (route === 'restore') {
      // info 切换模型 -> 需要重建知识库
      onRestore(embeddingModelId || '');
      return;
    }

    // info save-directly 或 enable-in-place
    try {
      await edit({
        data: {
          id: base.id,
          embeddingModelId: embeddingModelId || undefined,
          rerankModelId: rerankModelId || undefined,
          documentCount,
          threshold,
          searchMode,
          hybridAlpha,
          chunkStrategy,
          chunkSeparator: chunkSeparator || undefined,
          chunkSize,
          chunkOverlap,
          fileProcessorId,
        },
      });
      success('RAG 配置已保存');
      onSuccess();
      onClose();
    } catch (_err) {
      showError('保存 RAG 配置失败');
    }
  }, [
    embeddingModelId,
    rerankModelId,
    documentCount,
    threshold,
    searchMode,
    hybridAlpha,
    chunkStrategy,
    chunkSeparator,
    chunkSize,
    chunkOverlap,
    fileProcessorId,
    base.id,
    base.embeddingModelId,
    itemCount,
    edit,
    onSuccess,
    onClose,
    onRestore,
    embeddingModelChanged,
    success,
    showError,
  ]);

  // info 本地模型下载完成回调
  const handleLocalEmbeddingDownloaded = useCallback((modelId: string) => {
    setEmbeddingModelId(modelId);
  }, []);

  const canSave = isDirty || embeddingModelChanged;

  return (
    <Modal
      getContainer={() => getAiWindowContainer()}
      title={
        <Space>
          <SettingOutlined />
          <span>RAG 配置 - {base.name}</span>
        </Space>
      }
      open={open}
      onCancel={onClose}
      width={600}
      zIndex={16000}
      footer={
        <Space style={{ width: '100%', justifyContent: 'space-between' }}>
          <Button onClick={handleReset} disabled={!isDirty || saving}>
            重置
          </Button>
          <Space>
            <Button onClick={onClose}>取消</Button>
            <Button
              type="primary"
              loading={saving}
              disabled={!canSave}
              onClick={handleSave}
            >
              {requiresRestore ? '保存并重建知识库' : '保存'}
            </Button>
          </Space>
        </Space>
      }
    >
      <Content>
        {/* info 路由提示 */}
        {embeddingModelChanged && (
          <Alert
            type={requiresRestore ? 'warning' : 'info'}
            title={
              requiresRestore
                ? '切换嵌入模型需要重建知识库，这将重新索引所有知识项'
                : canEnableEmbeddingInPlace
                  ? '首次配置嵌入模型，将原地启用向量搜索（无需重建）'
                  : '知识库为空，配置将直接保存'
            }
            showIcon
            style={{ marginBottom: 16 }}
          />
        )}

        <Divider>嵌入与重排序</Divider>
        <EmbeddingSection
          embeddingModelId={embeddingModelId}
          onEmbeddingModelChange={setEmbeddingModelId}
          onLocalEmbeddingDownloaded={handleLocalEmbeddingDownloaded}
        />
        <Spacer />
        <RerankSection
          rerankModelId={rerankModelId}
          onRerankModelChange={setRerankModelId}
        />

        <Divider>检索</Divider>
        <RetrievalSection
          documentCount={documentCount}
          threshold={threshold}
          searchMode={searchMode}
          hybridAlpha={hybridAlpha}
          rerankModelId={rerankModelId}
          onDocumentCountChange={setDocumentCount}
          onThresholdChange={setThreshold}
          onSearchModeChange={setSearchMode}
          onHybridAlphaChange={setHybridAlpha}
        />

        <Divider>分块</Divider>
        <ChunkingSection
          chunkStrategy={chunkStrategy}
          chunkSeparator={chunkSeparator}
          chunkSize={chunkSize}
          chunkOverlap={chunkOverlap}
          onChunkStrategyChange={setChunkStrategy}
          onChunkSeparatorChange={setChunkSeparator}
          onChunkSizeChange={setChunkSize}
          onChunkOverlapChange={setChunkOverlap}
        />

        <Divider>文件解析</Divider>
        <FileProcessorSection
          fileProcessorId={fileProcessorId}
          onFileProcessorIdChange={setFileProcessorId}
        />
      </Content>
    </Modal>
  );
};

export default RagConfigPanel;

// info 样式定义
const Content = styled.div`
  max-height: 500px;
  overflow-y: auto;
  padding: 4px 0;
`;

const Divider = styled.div`
  font-size: ${FontSize.Small};
  font-weight: 600;
  color: ${Color.TextSecondary};
  text-transform: uppercase;
  letter-spacing: 0.5px;
  margin: 20px 0 12px;
  padding-bottom: 4px;
  border-bottom: 1px solid rgba(0, 0, 0, 0.06);
`;

const Spacer = styled.div`
  height: 16px;
`;
