// info 知识项分块列表（展开行内显示）
import { useCallback, useEffect, useRef, useState } from 'react';
import { Empty, Pagination, Spin } from 'antd';
import { useKnowledgeChunkList } from '../../../apis/knowledgeItem';
import type { KnowledgeChunk } from '../../../apis/knowledgeTypes';

/** 分块列表入参 */
interface KnowledgeChunkListProps {
  /** 知识项 ID */
  itemId: string;
  /** 每页条数 */
  pageSize?: number;
}

/** 知识项分块列表 */
export function KnowledgeChunkList(props: KnowledgeChunkListProps) {
  const { itemId, pageSize = 10 } = props;
  const [page, setPage] = useState(1);
  const [chunks, setChunks] = useState<KnowledgeChunk[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [, fetchChunks] = useKnowledgeChunkList();
  const fetchRef = useRef(fetchChunks);
  fetchRef.current = fetchChunks;

  /** 加载分块数据 */
  const load = useCallback(async () => {
    setLoading(true);
    try {
      const result = await fetchRef.current({ data: { itemId, page, pageSize } });
      setChunks(result?.data?.chunks ?? []);
      setTotal(result?.data?.total ?? 0);
    } catch {
      setChunks([]);
      setTotal(0);
    } finally {
      setLoading(false);
    }
  }, [itemId, page, pageSize]);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading) {
    return (
      <div className="ref-kb-chunk-loading">
        <Spin size="small" />
      </div>
    );
  }
  if (chunks.length === 0) {
    return <Empty description="暂无分块数据" image={Empty.PRESENTED_IMAGE_SIMPLE} />;
  }

  return (
    <div className="ref-kb-chunk-list">
      {chunks.map((chunk) => (
        <div key={chunk.id} className="ref-kb-chunk-card">
          <div className="ref-kb-chunk-head">
            <span>#{chunk.chunkIndex + 1}</span>
            <span>{chunk.tokenCount} tokens</span>
          </div>
          <div className="ref-kb-chunk-content">{chunk.content}</div>
        </div>
      ))}
      {total > pageSize ? (
        <div className="ref-kb-chunk-pagination">
          <Pagination
            size="small"
            current={page}
            total={total}
            pageSize={pageSize}
            onChange={(next) => setPage(next)}
            showTotal={(count) => `${count} 块`}
          />
        </div>
      ) : null}
    </div>
  );
}
