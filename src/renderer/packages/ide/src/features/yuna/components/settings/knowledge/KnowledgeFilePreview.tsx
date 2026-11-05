// info 知识项内容预览弹窗（读取全部分块拼接展示）
import { useEffect, useMemo, useRef, useState } from 'react';
import { Spin } from 'antd';
import { EditorThemeModal } from '../../../components/common/editorThemeModal.styles';
import { useKnowledgeChunkList } from '../../../apis/knowledgeItem';

/** 预览弹窗入参 */
interface KnowledgeFilePreviewProps {
  /** 知识项 ID */
  itemId: string;
  /** 知识项名称 */
  itemName: string;
  /** 知识项类型 */
  itemType: string;
  /** 是否打开 */
  open: boolean;
  /** 关闭 */
  onClose: () => void;
}

/** 知识项内容预览 */
export function KnowledgeFilePreview(props: KnowledgeFilePreviewProps) {
  const { itemId, itemName, itemType, open, onClose } = props;
  const [loading, setLoading] = useState(false);
  const [content, setContent] = useState('');
  const [, fetchChunks] = useKnowledgeChunkList();
  const fetchRef = useRef(fetchChunks);
  fetchRef.current = fetchChunks;

  useEffect(() => {
    if (!open || !itemId) return;
    setLoading(true);
    fetchRef.current({ data: { itemId, page: 1, pageSize: 200 } })
      .then((result) => {
        const chunks = result?.data?.chunks ?? [];
        setContent(chunks.map((chunk) => chunk.content).join('\n\n'));
      })
      .catch(() => setContent(''))
      .finally(() => setLoading(false));
  }, [itemId, open]);

  const isPdf = useMemo(
    () => itemName.toLowerCase().endsWith('.pdf'),
    [itemName],
  );

  return (
    <EditorThemeModal
      title={`预览：${itemName}`}
      open={open}
      onCancel={onClose}
      footer={null}
      width={800}
    >
      <div className="ref-kb-preview">
        {loading ? (
          <div className="ref-kb-preview-loading">
            <Spin />
          </div>
        ) : isPdf ? (
          <div className="ref-kb-preview-empty">PDF 预览需下载后查看，以下为已索引文本内容。</div>
        ) : null}
        {!loading ? (
          <pre className="ref-kb-preview-text">
            {content || (itemType === 'note' ? '（笔记暂无内容）' : '（无内容）')}
          </pre>
        ) : null}
      </div>
    </EditorThemeModal>
  );
}
