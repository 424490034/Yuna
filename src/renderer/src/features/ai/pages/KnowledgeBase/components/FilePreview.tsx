import React, { useEffect, useMemo } from 'react';
import styled from 'styled-components';
import { useAIKnowledgeChunkList } from '../../../../../apis/ai/knowledge';
import { FontSize } from '../../../../../styles/FontSize';
import { Color } from '../../../../../styles/Color';
import { Modal } from '../../../../../components/Modal';
import { getAiWindowContainer } from '../../../../../utils/windowContainer';

type FilePreviewProps = {
  /** 知识项 ID */
  itemId: string;
  /** 知识项名称 */
  itemName: string;
  /** 知识项类型 */
  itemType: 'file' | 'directory' | 'url' | 'note';
  /** 是否打开弹窗 */
  open: boolean;
  /** 关闭弹窗回调 */
  onClose: () => void;
};

// 判断是否为文本类型文件（.md / .txt / 笔记）
const isTextContent = (name: string, type: string): boolean => {
  if (type === 'note') return true;
  const ext = name.split('.').pop()?.toLowerCase();
  return ext === 'md' || ext === 'txt';
};

// 判断是否为 PDF 文件
const isPdfFile = (name: string): boolean => {
  const ext = name.split('.').pop()?.toLowerCase();
  return ext === 'pdf';
};

export const FilePreview = ({
  itemId,
  itemName,
  itemType,
  open,
  onClose,
}: FilePreviewProps) => {
  const [{ data, loading }, fetchChunks] = useAIKnowledgeChunkList();

  // 打开弹窗时加载分块数据
  useEffect(() => {
    if (open && itemId) {
      fetchChunks({ data: { itemId, page: 1, pageSize: 100 } });
    }
  }, [open, itemId, fetchChunks]);

  // 拼接所有分块内容
  const fullContent = useMemo(() => {
    const chunks = data?.chunks;
    if (!chunks || chunks.length === 0) return '';
    return chunks.map((chunk) => chunk.content).join('\n\n');
  }, [data]);

  const isPdf = isPdfFile(itemName);
  const isText = isTextContent(itemName, itemType);

  return (
    <Modal
      getContainer={() => getAiWindowContainer()}
      title={`预览: ${itemName}`}
      open={open}
      onCancel={onClose}
      footer={null}
      width={800}
      destroyOnHidden
      zIndex={16000}
    >
      <ContentWrapper>
        {loading ? (
          <LoadingText>加载中...</LoadingText>
        ) : isPdf ? (
          <PdfMessage>
            <FileIcon>📄</FileIcon>
            <MessageText>PDF 预览需要下载后查看</MessageText>
          </PdfMessage>
        ) : isText ? (
          <PreBlock>{fullContent || '（无内容）'}</PreBlock>
        ) : (
          <PreBlock>{fullContent || '（无内容）'}</PreBlock>
        )}
      </ContentWrapper>
    </Modal>
  );
};

const ContentWrapper = styled.div`
  min-height: 200px;
  max-height: 600px;
  overflow-y: auto;
`;

const LoadingText = styled.div`
  text-align: center;
  padding: 40px 0;
  font-size: ${FontSize.Medium};
  color: ${Color.TextSecondary};
`;

const PdfMessage = styled.div`
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 60px 0;
  gap: 16px;
`;

const FileIcon = styled.span`
  font-size: 48px;
`;

const MessageText = styled.div`
  font-size: ${FontSize.Large};
  color: ${Color.TextSecondary};
`;

const PreBlock = styled.pre`
  font-size: ${FontSize.Medium};
  color: ${Color.TextColor};
  line-height: 1.6;
  white-space: pre-wrap;
  word-break: break-word;
  margin: 0;
  padding: 8px;
  background: ${Color.Background || 'rgba(0, 0, 0, 0.02)'};
  border-radius: 8px;
  max-height: 560px;
  overflow-y: auto;
`;
