/**
 * 房间列表组件
 * 包含搜索、状态筛选、创建按钮、房间卡片网格、空状态
 */
import { useCallback, useEffect, useMemo, useRef } from 'react';
import {
  SearchOutlined,
  PlusOutlined,
  TeamOutlined,
  BankOutlined,
  UnorderedListOutlined,
} from '@ant-design/icons';
import { Input, Select, Button } from 'antd';
import { useDebouncedCallback } from 'use-debounce';
import { useRoomStore } from '../stores/roomStore';
import { useRoomList } from '../../../apis';
import type { RoomStatus } from '../types/room';
import { RoomCard } from './RoomCard';
import {
  RoomListWrapper,
  RoomListGrid,
  RoomListHeader,
  HeaderLeft,
  HeaderRight,
  PageTitle,
  SearchInput,
  StatusFilterWrapper,
  EmptyState,
  EmptyIcon,
  EmptyText,
  EmptySubText,
} from './RoomListStyles';

/* 组件属性 */
interface RoomListProps {
  /* 点击创建房间按钮回调 */
  onCreateClick: () => void;
  /* 切换成员面板回调 */
  onToggleMemberPanel: () => void;
  /* 切换公司面板回调 */
  onToggleCompanyPanel: () => void;
  /* 切换任务面板回调 */
  onToggleTaskPanel: () => void;
}

/* 状态筛选选项 */
const STATUS_OPTIONS = [
  { value: 'all', label: '全部状态' },
  { value: 'active', label: '活跃' },
  { value: 'archived', label: '归档' },
];

/* 房间列表组件 */
export function RoomList({
  onCreateClick,
  onToggleMemberPanel,
  onToggleCompanyPanel,
  onToggleTaskPanel,
}: RoomListProps) {
  /* Store 状态 */
  const rooms = useRoomStore((s) => s.rooms);
  const loading = useRoomStore((s) => s.loading);
  const searchKeyword = useRoomStore((s) => s.searchKeyword);
  const statusFilter = useRoomStore((s) => s.statusFilter);
  const activeRoomId = useRoomStore((s) => s.activeRoomId);
  const setRooms = useRoomStore((s) => s.setRooms);
  const setLoading = useRoomStore((s) => s.setLoading);
  const setError = useRoomStore((s) => s.setError);
  const setSearchKeyword = useRoomStore((s) => s.setSearchKeyword);
  const setStatusFilter = useRoomStore((s) => s.setStatusFilter);
  const setPagination = useRoomStore((s) => s.setPagination);

  /* 房间列表 API */
  const [, roomListFetch] = useRoomList();

  /* 加载房间列表数据 */
  const fetchRoomList = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await roomListFetch({
        data: {
          page: 1,
          pageSize: 20,
          keyword: searchKeyword || null,
          status: statusFilter || null,
        },
      });
      const data = res?.data?.data;
      if (data) {
        setRooms(data.rooms ?? []);
        setPagination({ total: data.total ?? 0 });
      }
    } catch {
      setError('加载房间列表失败');
    } finally {
      setLoading(false);
    }
  }, [
    searchKeyword,
    statusFilter,
    roomListFetch,
    setRooms,
    setLoading,
    setError,
    setPagination,
  ]);

  /* fetchRoomList 的 ref，避免 useEffect 依赖函数 */
  const fetchRoomListRef = useRef(fetchRoomList);
  fetchRoomListRef.current = fetchRoomList;

  /* 初始化加载数据 */
  useEffect(() => {
    void fetchRoomListRef.current();
  }, []);

  /* 搜索关键词变化时重新加载（防抖300ms） */
  const debouncedFetch = useDebouncedCallback(() => {
    void fetchRoomListRef.current();
  }, 300);

  /* 搜索输入变化 */
  const handleSearchChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      setSearchKeyword(e.target.value);
      debouncedFetch();
    },
    [setSearchKeyword, debouncedFetch],
  );

  /* 状态筛选变化 */
  const handleStatusChange = useCallback(
    (value: string) => {
      const filterValue: RoomStatus | null =
        value === 'all' ? null : (value as RoomStatus);
      setStatusFilter(filterValue);
      /* 状态筛选变化立即请求 */
      setTimeout(() => void fetchRoomListRef.current(), 0);
    },
    [setStatusFilter],
  );

  /* 当前筛选值（用于 Select 显示） */
  const currentStatusValue = useMemo(
    () => statusFilter ?? 'all',
    [statusFilter],
  );

  /* 是否有搜索或筛选条件 */
  const hasFilter = useMemo(
    () => !!searchKeyword || !!statusFilter,
    [searchKeyword, statusFilter],
  );

  /* 是否已选中房间（未选中时面板按钮置灰） */
  const hasActiveRoom = useMemo(() => !!activeRoomId, [activeRoomId]);

  /* 是否为空状态 */
  const isEmpty = useMemo(
    () => !loading && (rooms?.length ?? 0) === 0,
    [loading, rooms],
  );

  /* 空状态文案（区分无房间和搜索无结果） */
  const emptyText = useMemo(
    () => (hasFilter ? '未找到匹配的群聊' : '暂无群聊房间'),
    [hasFilter],
  );

  const emptySubText = useMemo(
    () =>
      hasFilter
        ? '尝试调整搜索关键词或筛选条件'
        : '点击「创建房间」开始群聊协作',
    [hasFilter],
  );

  return (
    <RoomListWrapper>
      <RoomListHeader>
        <HeaderLeft>
          <PageTitle>群聊房间</PageTitle>
        </HeaderLeft>

        <HeaderRight>
          {/* 搜索框 */}
          <SearchInput>
            <Input
              prefix={<SearchOutlined />}
              placeholder="搜索房间..."
              value={searchKeyword}
              onChange={handleSearchChange}
              allowClear
            />
          </SearchInput>

          {/* 状态筛选 */}
          <StatusFilterWrapper>
            <Select
              value={currentStatusValue}
              onChange={handleStatusChange}
              options={STATUS_OPTIONS}
            />
          </StatusFilterWrapper>

          {/* 创建房间按钮 */}
          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={onCreateClick}
          >
            创建房间
          </Button>
          {/* 公司管理按钮 */}
          <Button icon={<BankOutlined />} onClick={onToggleCompanyPanel}>
            公司
          </Button>
          {/* 成员面板按钮 */}
          <Button
            icon={<TeamOutlined />}
            disabled={!hasActiveRoom}
            onClick={hasActiveRoom ? onToggleMemberPanel : undefined}
          >
            成员
          </Button>

          {/* 任务面板按钮 */}
          <Button
            icon={<UnorderedListOutlined />}
            disabled={!hasActiveRoom}
            onClick={hasActiveRoom ? onToggleTaskPanel : undefined}
          >
            任务
          </Button>
        </HeaderRight>
      </RoomListHeader>

      {/* 房间卡片网格 */}
      {isEmpty ? (
        <EmptyState>
          <EmptyIcon>
            <TeamOutlined />
          </EmptyIcon>
          <EmptyText>{emptyText}</EmptyText>
          <EmptySubText>{emptySubText}</EmptySubText>
        </EmptyState>
      ) : (
        <RoomListGrid>
          {(rooms ?? []).map((room) => (
            <RoomCard key={room.id} room={room} />
          ))}
        </RoomListGrid>
      )}
    </RoomListWrapper>
  );
}
