// info 知识项列表（分页 / 多选 / 批量删除与重建索引 / 展开分块）
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button, Checkbox, Empty, Pagination, Spin, message } from 'antd';
import { DeleteOutlined, ReloadOutlined } from '@ant-design/icons';
import {
  useKnowledgeItemBatchDelete,
  useKnowledgeItemBatchReindex,
  useKnowledgeItemDelete,
  useKnowledgeItemList,
} from '../../../apis/knowledgeItem';
import type { KnowledgeItem, KnowledgeJobProgress } from '../../../apis/knowledgeTypes';
import { settingsOverlayConfirm } from '../SettingsOverlayShells';
import { KnowledgeItemRow } from './KnowledgeItemRow';
import { KnowledgeChunkList } from './KnowledgeChunkList';

/** 知识项列表入参 */
interface KnowledgeItemListProps {
  /** 知识库 ID */
  baseId: number;
  /** 任务进度列表 */
  progressList: KnowledgeJobProgress[];
  /** 外部刷新信号 */
  refreshKey: number;
  /** 预览知识项 */
  onPreview: (item: KnowledgeItem) => void;
}

/** 每页条数 */
const PAGE_SIZE = 20;

/** 知识项列表 */
export function KnowledgeItemList(props: KnowledgeItemListProps) {
  const { baseId, progressList, refreshKey, onPreview } = props;
  const [items, setItems] = useState<KnowledgeItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [batchBusy, setBatchBusy] = useState(false);
  const [, fetchItems] = useKnowledgeItemList();
  const [, deleteItem] = useKnowledgeItemDelete();
  const [, batchDelete] = useKnowledgeItemBatchDelete();
  const [, batchReindex] = useKnowledgeItemBatchReindex();
  const fetchRef = useRef(fetchItems);
  fetchRef.current = fetchItems;

  /** 加载指定页 */
  const load = useCallback(
    async (nextPage: number): Promise<void> => {
      setLoading(true);
      try {
        const result = await fetchRef.current({ data: { baseId, page: nextPage, pageSize: PAGE_SIZE } });
        setItems(result?.data?.list ?? []);
        setTotal(result?.data?.total ?? 0);
      } catch {
        setItems([]);
        setTotal(0);
      } finally {
        setLoading(false);
      }
    },
    [baseId],
  );

  useEffect(() => {
    setPage(1);
    setSelectedIds([]);
    void load(1);
  }, [baseId, load, refreshKey]);

  /** 删除单个知识项（二次确认后执行） */
  const removeItem = useCallback(
    (itemId: string): void => {
      settingsOverlayConfirm({
        title: '删除知识项',
        content: '确定删除该知识项？删除后不可恢复。',
        danger: true,
        onOk: async () => {
          try {
            await deleteItem({ data: { id: itemId, baseId } });
            message.success('知识项已删除');
            await load(page);
          } catch {
            message.error('知识项删除失败');
          }
        },
      });
    },
    [baseId, deleteItem, load, page],
  );

  /** 批量删除（二次确认后执行） */
  const removeSelected = useCallback((): void => {
    if (selectedIds.length === 0) return;
    settingsOverlayConfirm({
      title: '批量删除知识项',
      content: `确定删除选中的 ${selectedIds.length} 个知识项？删除后不可恢复。`,
      danger: true,
      onOk: async () => {
        setBatchBusy(true);
        try {
          const result = await batchDelete({ data: { baseId, itemIds: selectedIds } });
          const data = result?.data;
          message.success(`已删除 ${data?.successCount ?? 0} 个知识项`);
          if (data && data.failedCount > 0) message.warning(`${data.failedCount} 个知识项删除失败`);
          setSelectedIds([]);
          await load(page);
        } catch {
          message.error('批量删除失败');
        } finally {
          setBatchBusy(false);
        }
      },
    });
  }, [baseId, batchDelete, load, page, selectedIds]);

  /** 批量重建索引 */
  const reindexSelected = useCallback(async (): Promise<void> => {
    if (selectedIds.length === 0) return;
    setBatchBusy(true);
    try {
      const result = await batchReindex({ data: { baseId, itemIds: selectedIds } });
      const data = result?.data;
      message.success(`已重新索引 ${data?.successCount ?? 0} 个知识项`);
      if (data && data.failedCount > 0) message.warning(`${data.failedCount} 个知识项重新索引失败`);
      setSelectedIds([]);
      await load(page);
    } catch {
      message.error('批量重新索引失败');
    } finally {
      setBatchBusy(false);
    }
  }, [baseId, batchReindex, load, page, selectedIds]);

  /** 进度按知识项建索引 */
  const progressByItem = useMemo(() => {
    const map = new Map<string, KnowledgeJobProgress>();
    for (const job of progressList) {
      if (job.itemId) map.set(job.itemId, job);
    }
    return map;
  }, [progressList]);

  const allSelected = items.length > 0 && selectedIds.length === items.length;

  /** 全选/取消全选 */
  const toggleAll = useCallback(
    (checked: boolean) => setSelectedIds(checked ? items.map((item) => item.id) : []),
    [items],
  );

  return (
    <div className="ref-kb-item-list">
      <div className="ref-kb-item-toolbar">
        <Checkbox
          checked={allSelected}
          indeterminate={selectedIds.length > 0 && !allSelected}
          onChange={(event) => toggleAll(event.target.checked)}
        >
          全选
        </Checkbox>
        {selectedIds.length > 0 ? (
          <span className="ref-kb-item-batch">
            <span className="ref-kb-muted">已选中 {selectedIds.length} 项</span>
            <Button
              size="small"
              danger
              icon={<DeleteOutlined />}
              loading={batchBusy}
              onClick={() => void removeSelected()}
            >
              批量删除
            </Button>
            <Button
              size="small"
              icon={<ReloadOutlined />}
              loading={batchBusy}
              onClick={() => void reindexSelected()}
            >
              批量重新索引
            </Button>
          </span>
        ) : null}
      </div>

      <Spin spinning={loading}>
        {items.length === 0 && !loading ? (
          <Empty description="暂无知识项，请先扫描目录或添加内容" image={Empty.PRESENTED_IMAGE_SIMPLE} />
        ) : (
          <div className="ref-kb-item-rows">
            {items.map((item) => (
              <div key={item.id}>
                <KnowledgeItemRow
                  item={item}
                  selected={selectedIds.includes(item.id)}
                  expanded={expandedId === item.id}
                  progress={progressByItem.get(item.id)}
                  onSelect={(itemId, checked) =>
                    setSelectedIds((prev) =>
                      checked ? [...prev, itemId] : prev.filter((id) => id !== itemId),
                    )
                  }
                  onToggle={(itemId) => setExpandedId((prev) => (prev === itemId ? null : itemId))}
                  onDelete={(itemId) => void removeItem(itemId)}
                  onPreview={onPreview}
                />
                {expandedId === item.id ? (
                  <div className="ref-kb-item-expanded">
                    <KnowledgeChunkList itemId={item.id} />
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </Spin>

      {total > PAGE_SIZE ? (
        <div className="ref-kb-item-pagination">
          <Pagination
            size="small"
            current={page}
            total={total}
            pageSize={PAGE_SIZE}
            onChange={(next) => {
              setPage(next);
              void load(next);
            }}
            showTotal={(count) => `共 ${count} 项`}
          />
        </div>
      ) : null}
    </div>
  );
}
