import React, { useCallback, useRef, useState, useEffect } from 'react';
import { Tag, Tooltip, Popconfirm, message, Checkbox } from 'antd';
import { getAiWindowContainer } from '../../../../../../utils/windowContainer';
import {
  FileTextOutlined,
  DeleteOutlined,
  EyeOutlined,
  ReloadOutlined,
} from '@ant-design/icons';
import { useVirtualizer } from '@tanstack/react-virtual';
import type { VirtualItem } from '@tanstack/react-virtual';
import {
  useAIKnowledgeItemList,
  useAIKnowledgeItemDel,
  useAIKnowledgeItemBatchDel,
  useAIKnowledgeItemBatchReindex,
  type JobProgressData,
} from '../../../../../../apis/ai/knowledge';
import { KnowledgeChunkList } from './KnowledgeChunkList';
import { KnowledgeItemEmbeddingProgress } from './KnowledgeItemEmbeddingProgress';
import type { EmbeddingProgressData } from './KnowledgeItemEmbeddingProgress';
import { FilePreview } from '../FilePreview';
import { Empty } from '../../../../../../components/Empty';
import { Spinner } from '../../../../../../components/Spinner';
import { useMessage } from '../../../../../../hooks/useMessage';
import { Color } from '../../../../../../styles/Color';
import type { AIKnowledgeItem } from '../../../../../../apis/ai/knowledge';
import {
  ItemListWrapper,
  BatchToolbar,
  BatchInfo,
  BatchButton,
  ListHeader,
  HeaderCell,
  VirtualListContainer,
  VirtualListInner,
  VirtualRow,
  CheckboxCell,
  TypeCell,
  InfoCell,
  ItemName,
  ItemPath,
  StatusCell,
  ChunkCount,
  ActionCell,
  DeleteButton,
  PreviewButton,
  ExpandedRow,
  LoadMoreIndicator,
} from './styles';

type KnowledgeItemListProps = {
  baseId: number;
  // info 知识库任务进度列表（由父组件传递，用于显示每个知识项的实时嵌入进度）
  progressList?: JobProgressData[];
  // info 外部刷新信号：值变化时重新拉取列表（新增/删除/重索引终态后由父组件自增）
  refreshKey?: number;
};

// info 状态对应的显示标签信息
const STATUS_CONFIG: Record<string, { color: string; text: string }> = {
  idle: { color: 'default', text: '待处理' },
  reading: { color: 'processing', text: '读取中' },
  embedding: { color: 'processing', text: '嵌入中' },
  completed: { color: 'success', text: '已完成' },
  failed: { color: 'error', text: '失败' },
};

// info 虚拟滚动每行高度估算值
const ROW_HEIGHT = 68;

export const KnowledgeItemList = ({
  baseId,
  progressList,
  refreshKey,
}: KnowledgeItemListProps) => {
  const [{ data, loading }, fetch] = useAIKnowledgeItemList({
    baseId,
    page: 1,
    pageSize: 20,
  });

  const [{ loading: delLoading }, delItem] = useAIKnowledgeItemDel();
  const [{ loading: batchDelLoading }, batchDel] = useAIKnowledgeItemBatchDel();
  const [{ loading: batchReindexLoading }, batchReindex] =
    useAIKnowledgeItemBatchReindex();
  const { success, error: showError } = useMessage();

  // info 当前展开的知识项 ID
  const [expandedItemId, setExpandedItemId] = useState<string | null>(null);

  // info 当前预览的知识项 ID
  const [previewItemId, setPreviewItemId] = useState<string | null>(null);

  // info 当前预览的知识项
  const [previewItem, setPreviewItem] = useState<{
    id: string;
    name: string;
    type: string;
  } | null>(null);

  // info 批量选中的知识项 ID 列表
  const [selectedRowKeys, setSelectedRowKeys] = useState<string[]>([]);

  // info 所有已加载的知识项（累积数据）
  const [allItems, setAllItems] = useState<AIKnowledgeItem[]>([]);
  // info 是否还有更多数据可加载
  const [hasMore, setHasMore] = useState(false);
  // info 是否正在加载更多
  const [loadingMore, setLoadingMore] = useState(false);

  // info 最近一次列表快照（用于乐观删除失败时回滚）
  const allItemsRef = useRef<AIKnowledgeItem[]>([]);
  allItemsRef.current = allItems;

  // info 使用 ref 跟踪内部状态，避免闭包陷阱
  const loadedPageRef = useRef(1);
  const loadingMoreRef = useRef(false);
  const hasMoreRef = useRef(false);
  // info 滚动加载防抖定时器
  const scrollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // info fetch 引用镜像，供 effect 内调用而不引入依赖，避免死循环
  const fetchRef = useRef(fetch);
  fetchRef.current = fetch;
  // info 是否首次进入 baseId 效果（首次由 hook 自动请求，避免重复请求）
  const firstBaseRunRef = useRef(true);

  // info 打开预览弹窗
  const handlePreview = useCallback(
    (item: { id: string; name: string; type: string }) => {
      setPreviewItem(item);
      setPreviewItemId(item.id);
    },
    [],
  );

  // info 关闭预览弹窗
  const handleClosePreview = useCallback(() => {
    setPreviewItemId(null);
    setPreviewItem(null);
  }, []);

  // info 当 baseId 变化时重置所有状态并重新请求列表
  useEffect(() => {
    loadedPageRef.current = 1;
    hasMoreRef.current = false;
    loadingMoreRef.current = false;
    setAllItems([]);
    setHasMore(false);
    setSelectedRowKeys([]);
    setExpandedItemId(null);

    // info 首次进入由 hook 自动请求；后续切换知识库时手动重新拉取
    if (firstBaseRunRef.current) {
      firstBaseRunRef.current = false;
      return;
    }
    if (baseId) {
      fetchRef.current({ data: { baseId, page: 1, pageSize: 20 } });
    }
  }, [baseId]);

  // info 当 API 返回数据时累加到已加载列表中
  useEffect(() => {
    if (data?.list) {
      const currentPage = loadedPageRef.current;
      setAllItems((prev) => {
        // 第 1 页直接替换，后续页面追加
        if (currentPage === 1) return data.list;
        // 去重：避免重复累加同一页数据
        const existingIds = new Set(prev.map((item) => item.id));
        const newItems = data.list.filter(
          (item) => !existingIds.has(item.id),
        );
        if (newItems.length === 0) return prev;
        return [...prev, ...newItems];
      });
      const total = data.total || 0;
      const hasMoreData = total > currentPage * 20;
      hasMoreRef.current = hasMoreData;
      setHasMore(hasMoreData);
    }
  }, [data]);

  // info 加载更多数据
  const loadMore = useCallback(async () => {
    if (loadingMoreRef.current || !hasMoreRef.current) return;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    const nextPage = loadedPageRef.current + 1;
    try {
      await fetch({ data: { baseId, page: nextPage, pageSize: 20 } });
      // info 分页号在 fetch 成功后更新，避免失败后跳页
      loadedPageRef.current = nextPage;
    } finally {
      loadingMoreRef.current = false;
      setLoadingMore(false);
    }
  }, [baseId, fetch]);

  // info 刷新列表（重置到第 1 页）
  const refreshList = useCallback(() => {
    loadedPageRef.current = 1;
    hasMoreRef.current = false;
    loadingMoreRef.current = false;
    setAllItems([]);
    setHasMore(false);
    fetch({ data: { baseId, page: 1, pageSize: 20 } });
  }, [baseId, fetch]);

  // info refreshList 引用镜像，供 refreshKey 效果调用而不引入依赖
  const refreshListRef = useRef(refreshList);
  refreshListRef.current = refreshList;

  // info 外部刷新信号变化时重新拉取列表（新增/删除/重索引终态后由父组件自增）
  useEffect(() => {
    if (refreshKey === undefined) return;
    refreshListRef.current();
  }, [refreshKey]);

  // info 删除知识项（乐观更新：先移除目标行，失败回滚）
  const handleDelete = useCallback(
    async (itemId: string) => {
      const snapshot = allItemsRef.current;
      // info 乐观移除
      setAllItems((prev) => prev.filter((item) => item.id !== itemId));
      try {
        await delItem({ data: { id: itemId, baseId } });
        success('知识项已删除');
        refreshList();
      } catch (err) {
        // info 失败回滚
        setAllItems(snapshot);
        showError(`删除失败: ${String(err)}`);
      }
    },
    [baseId, delItem, success, showError, refreshList],
  );

  // info 批量删除知识项（乐观更新：先移除选中行，失败回滚）
  const handleBatchDelete = useCallback(async () => {
    if (selectedRowKeys.length === 0) return;
    const snapshot = allItemsRef.current;
    const ids = selectedRowKeys;
    // info 乐观移除
    setAllItems((prev) => prev.filter((item) => !ids.includes(item.id)));
    setSelectedRowKeys([]);
    try {
      const result = await batchDel({
        data: { baseId, itemIds: ids },
      });
      const res = result.data;
      success(`已删除 ${res.successCount} 个知识项`);
      if (res.failedCount > 0) {
        // info 存在失败项时回滚并由后续刷新收敛
        setAllItems(snapshot);
        message.warning(`${res.failedCount} 个知识项删除失败`);
      }
      refreshList();
    } catch (err) {
      setAllItems(snapshot);
      showError(`批量删除失败: ${String(err)}`);
    }
  }, [selectedRowKeys, baseId, batchDel, success, showError, refreshList]);

  // info 批量重新索引知识项
  const handleBatchReindex = useCallback(async () => {
    if (selectedRowKeys.length === 0) return;
    try {
      const result = await batchReindex({
        data: { baseId, itemIds: selectedRowKeys },
      });
      const res = result.data;
      success(`已重新索引 ${res.successCount} 个知识项`);
      if (res.failedCount > 0) {
        message.warning(`${res.failedCount} 个知识项重新索引失败`);
      }
      setSelectedRowKeys([]);
      refreshList();
    } catch (err) {
      showError(`批量重新索引失败: ${String(err)}`);
    }
  }, [selectedRowKeys, baseId, batchReindex, success, showError, refreshList]);

  // info 批量操作是否正在加载中
  const isBatchLoading = batchDelLoading || batchReindexLoading;

  // info 切换单个知识项选中状态
  const handleSelectItem = useCallback(
    (itemId: string, checked: boolean) => {
      setSelectedRowKeys((prev) =>
        checked ? [...prev, itemId] : prev.filter((id) => id !== itemId),
      );
    },
    [],
  );

  // info 全选/取消全选
  const handleSelectAll = useCallback(
    (checked: boolean) => {
      setSelectedRowKeys(checked ? allItems.map((item) => item.id) : []);
    },
    [allItems],
  );

  // info 虚拟滚动父容器 ref
  const parentRef = useRef<HTMLDivElement>(null);

  // info 虚拟滚动实例
  const virtualizer = useVirtualizer({
    count: allItems.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 5,
  });

  // info 监听滚动到底部，触发加载更多（带防抖）
  useEffect(() => {
    const el = parentRef.current;
    if (!el) return;

    const handleScroll = () => {
      if (scrollTimerRef.current) {
        clearTimeout(scrollTimerRef.current);
      }
      scrollTimerRef.current = setTimeout(() => {
        const { scrollHeight, scrollTop, clientHeight } = el;
        if (
          scrollHeight - scrollTop - clientHeight < 300 &&
          !loadingMoreRef.current &&
          hasMoreRef.current
        ) {
          loadMore();
        }
      }, 150);
    };

    el.addEventListener('scroll', handleScroll, { passive: true });
    return () => {
      el.removeEventListener('scroll', handleScroll);
      if (scrollTimerRef.current) {
        clearTimeout(scrollTimerRef.current);
      }
    };
  }, [loadMore]);

  // info 渲染单个知识项行
  const renderRow = useCallback(
    (item: AIKnowledgeItem, virtualItem: VirtualItem) => {
      const isExpanded = expandedItemId === item.id;
      const isSelected = selectedRowKeys.includes(item.id);

      // info 查找该知识项是否有活跃的进度
      const itemProgress = progressList?.find(
        (p) =>
          p.itemId === item.id &&
          p.progress < 100 &&
          p.status !== 'completed' &&
          p.status !== 'failed',
      );

      // info 构建进度数据对象
      const progressData: EmbeddingProgressData | null = itemProgress
        ? {
            progress: itemProgress.progress,
            message: itemProgress.message,
            status: itemProgress.status,
          }
        : null;

      return (
        <React.Fragment key={item.id}>
          <VirtualRow
            style={{
              height: `${ROW_HEIGHT}px`,
              transform: `translateY(${virtualItem.start}px)`,
            }}
            isSelected={isSelected}
            onClick={() => {
              setExpandedItemId((prev) =>
                prev === item.id ? null : item.id,
              );
            }}
          >
            <CheckboxCell
              onClick={(e) => e.stopPropagation()}
            >
              <Checkbox
                checked={isSelected}
                onChange={(e) =>
                  handleSelectItem(item.id, e.target.checked)
                }
              />
            </CheckboxCell>
            <TypeCell>
              <FileTextOutlined
                style={{ fontSize: 16, color: Color.Primary }}
              />
            </TypeCell>
            <InfoCell>
              <ItemName>{item.name}</ItemName>
              <ItemPath>{item.path}</ItemPath>
            </InfoCell>
            <StatusCell>
              <Tag color={STATUS_CONFIG[item.status]?.color}>
                {STATUS_CONFIG[item.status]?.text || item.status}
              </Tag>
              <ChunkCount>{item.chunkCount} 个分块</ChunkCount>
              {item.error && (
                <Tooltip title={item.error}>
                  <Tag color="error">错误</Tag>
                </Tooltip>
              )}
              {/* info 显示实时嵌入进度条 */}
              {progressData && (
                <KnowledgeItemEmbeddingProgress
                  progress={progressData}
                />
              )}
            </StatusCell>
            <ActionCell>
              <PreviewButton
                type="text"
                size="small"
                icon={<EyeOutlined />}
                onClick={(e) => {
                  e.stopPropagation();
                  handlePreview({
                    id: item.id,
                    name: item.name,
                    type: item.type,
                  });
                }}
              />
              <Popconfirm
                getPopupContainer={getAiWindowContainer}
                title="确认删除该知识项?"
                onConfirm={(e) => {
                  e?.stopPropagation();
                  handleDelete(item.id);
                }}
                onCancel={(e) => e?.stopPropagation()}
                okText="删除"
                cancelText="取消"
                okType="danger"
              >
                <DeleteButton
                  type="text"
                  size="small"
                  icon={<DeleteOutlined />}
                  onClick={(e) => e.stopPropagation()}
                />
              </Popconfirm>
            </ActionCell>
          </VirtualRow>
          {/* info 展开的分块列表 */}
          {isExpanded && (
            <ExpandedRow
              style={{
                transform: `translateY(${virtualItem.start + ROW_HEIGHT}px)`,
              }}
            >
              <KnowledgeChunkList itemId={item.id} />
            </ExpandedRow>
          )}
        </React.Fragment>
      );
    },
    [
      expandedItemId,
      selectedRowKeys,
      progressList,
      handlePreview,
      handleDelete,
      handleSelectItem,
    ],
  );

  // info 全选状态
  const allSelected =
    allItems.length > 0 && selectedRowKeys.length === allItems.length;
  const someSelected =
    selectedRowKeys.length > 0 && selectedRowKeys.length < allItems.length;

  return (
    <ItemListWrapper>
      {/* info 批量操作工具栏 */}
      {selectedRowKeys.length > 0 && (
        <BatchToolbar>
          <BatchInfo>已选中 {selectedRowKeys.length} 项</BatchInfo>
          <BatchButton
            type="primary"
            size="small"
            danger
            icon={<DeleteOutlined />}
            loading={batchDelLoading}
            disabled={isBatchLoading}
            onClick={handleBatchDelete}
          >
            批量删除 ({selectedRowKeys.length})
          </BatchButton>
          <BatchButton
            type="default"
            size="small"
            icon={<ReloadOutlined />}
            loading={batchReindexLoading}
            disabled={isBatchLoading}
            onClick={handleBatchReindex}
          >
            批量重新索引 ({selectedRowKeys.length})
          </BatchButton>
        </BatchToolbar>
      )}

      {/* info 表头 */}
      <ListHeader>
        <CheckboxCell>
          <Checkbox
            checked={allSelected}
            indeterminate={someSelected}
            onChange={(e) => handleSelectAll(e.target.checked)}
          />
        </CheckboxCell>
        <TypeCell />
        <HeaderCell style={{ flex: 1 }}>名称</HeaderCell>
        <HeaderCell style={{ width: 180 }}>状态</HeaderCell>
        <HeaderCell style={{ width: 120 }}>操作</HeaderCell>
      </ListHeader>

      <Spinner loading={loading || delLoading}>
        <>
          {allItems.length > 0 ? (
            <VirtualListContainer ref={parentRef}>
              <VirtualListInner
                style={{
                  height: `${virtualizer.getTotalSize() + (expandedItemId ? ROW_HEIGHT : 0)}px`,
                }}
              >
                {virtualizer.getVirtualItems().map((virtualItem) => {
                  const item = allItems[virtualItem.index];
                  if (!item) return null;
                  return renderRow(item, virtualItem);
                })}
              </VirtualListInner>
              {/* info 底部加载更多指示器 */}
              {(loadingMore || hasMore) && (
                <LoadMoreIndicator>
                  {loadingMore ? '加载中...' : '下拉加载更多'}
                </LoadMoreIndicator>
              )}
            </VirtualListContainer>
          ) : !loading ? (
            <Empty title="暂无知识项，请先更新目录" />
          ) : null}
        </>
      </Spinner>

      {/* info 知识项预览弹窗 */}
      {previewItem && (
        <FilePreview
          itemId={previewItemId!}
          itemName={previewItem.name}
          itemType={previewItem.type as 'file' | 'directory' | 'url' | 'note'}
          open={true}
          onClose={handleClosePreview}
        />
      )}
    </ItemListWrapper>
  );
};