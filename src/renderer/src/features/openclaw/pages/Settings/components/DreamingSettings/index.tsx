/**
 * 梦境系统设置组件
 * 用于配置和查看梦境系统状态
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Switch, Spin } from 'antd';
import { useMessage } from '../../../../../../hooks/useMessage';
import {
  useDreamingStatus,
  useDreamDiary,
  useDreamingToggle,
} from '../../../../apis/dreaming';
import type { DreamingStatus, DreamDiary } from '../../../../types/dreaming';
import {
  Container,
  StatusCard,
  StatusHeader,
  StatusIndicator,
  StatusDot,
  StatusText,
  ConfigInfo,
  ConfigItem,
  ConfigLabel,
  ConfigValue,
  StatsCard,
  StatsCardTitle,
  StatsGrid,
  StatItem,
  StatValue,
  StatLabel,
  DiaryCard,
  DiaryCardHeader,
  DiaryCardTitle,
  RefreshButton,
  LoadingContainer,
  DiaryContent,
  EmptyDiary,
} from './DreamingSettingsStyles';
import { DreamingActions } from './components/DreamingActions';

/** 梦境系统设置组件 */
function DreamingSettings() {
  /** 消息提示 hook */
  const message = useMessage();
  /** 梦境状态 */
  const [status, setStatus] = useState<DreamingStatus>({ enabled: false });
  /** 梦境日记 */
  const [diary, setDiary] = useState<DreamDiary | null>(null);
  /** 加载状态 */
  const [diaryLoading, setDiaryLoading] = useState(false);
  const [toggleLoading, setToggleLoading] = useState(false);

  /* 自动获取梦境状态 */
  const [statusResponse, statusRefetch] = useDreamingStatus();
  /* 自动获取梦境日记 */
  const [diaryResponse, diaryRefetch] = useDreamDiary();
  /* 切换梦境开关（手动触发） */
  const [, toggleFetch] = useDreamingToggle();

  /* 请求函数的 ref */
  const statusRefetchRef = useRef(statusRefetch);
  statusRefetchRef.current = statusRefetch;
  const diaryRefetchRef = useRef(diaryRefetch);
  diaryRefetchRef.current = diaryRefetch;
  const toggleFetchRef = useRef(toggleFetch);
  toggleFetchRef.current = toggleFetch;

  /* 同步梦境状态数据 */
  useEffect(() => {
    if (statusResponse?.data) {
      setStatus(statusResponse.data);
    }
  }, [statusResponse]);

  /* 同步梦境日记数据 */
  useEffect(() => {
    if (diaryResponse?.data) {
      setDiary(diaryResponse.data);
    }
    if (diaryResponse?.loading !== undefined) {
      setDiaryLoading(diaryResponse.loading);
    }
  }, [diaryResponse]);

  /** 切换梦境系统开关 */
  const handleToggle = useCallback(
    async (enabled: boolean) => {
      setToggleLoading(true);
      try {
        const result = await toggleFetchRef.current({
          data: { enabled },
        });
        if (result.data) {
          setStatus((prev) => ({ ...prev, enabled: result.data!.enabled }));
          message.success(enabled ? '梦境系统已启用' : '梦境系统已禁用');
        } else {
          message.error('操作失败');
        }
      } catch {
        message.error('操作失败，请重试');
      } finally {
        setToggleLoading(false);
      }
    },
    [message],
  );

  /** 刷新日记 */
  const handleRefreshDiary = useCallback(() => {
    void diaryRefetchRef.current();
  }, []);

  /** Switch 变更处理 */
  const handleSwitchChange = useCallback(
    (checked: boolean) => {
      void handleToggle(checked);
    },
    [handleToggle],
  );

  /** 统计数据 */
  const stats = useMemo(() => {
    if (!status.stats) return null;
    return [
      { label: '短期记忆', value: status.stats.shortTermCount },
      { label: '信号数', value: status.stats.recallSignalCount },
      { label: '今日信号', value: status.stats.dailySignalCount },
      { label: '已提升', value: status.stats.promotedTotal },
      { label: '今日提升', value: status.stats.promotedToday },
      { label: '浅睡命中', value: status.stats.lightPhaseHitCount },
    ];
  }, [status.stats]);

  return (
    <Container>
      {/* 状态卡片 */}
      <StatusCard>
        <StatusHeader>
          <StatusIndicator>
            <StatusDot $enabled={status.enabled} />
            <StatusText>{status.enabled ? '已启用' : '已禁用'}</StatusText>
          </StatusIndicator>
          <Switch
            checked={status.enabled}
            onChange={handleSwitchChange}
            loading={toggleLoading}
          />
        </StatusHeader>
        {status.config && (
          <ConfigInfo>
            <ConfigItem>
              <ConfigLabel>时区：</ConfigLabel>
              <ConfigValue>{status.config.timezone}</ConfigValue>
            </ConfigItem>
            <ConfigItem>
              <ConfigLabel>调度：</ConfigLabel>
              <ConfigValue>{status.config.schedule}</ConfigValue>
            </ConfigItem>
          </ConfigInfo>
        )}
      </StatusCard>

      {/* 统计卡片 */}
      {stats && (
        <StatsCard>
          <StatsCardTitle>记忆统计</StatsCardTitle>
          <StatsGrid>
            {stats.map((stat) => (
              <StatItem key={stat.label}>
                <StatValue>{stat.value}</StatValue>
                <StatLabel>{stat.label}</StatLabel>
              </StatItem>
            ))}
          </StatsGrid>
        </StatsCard>
      )}

      {/* 梦境日记 */}
      <DiaryCard>
        <DiaryCardHeader>
          <DiaryCardTitle>梦境日记</DiaryCardTitle>
          <RefreshButton
            onClick={handleRefreshDiary}
            disabled={diaryLoading}
          >
            {diaryLoading ? '加载中...' : '刷新'}
          </RefreshButton>
        </DiaryCardHeader>
        {diaryLoading ? (
          <LoadingContainer>
            <Spin />
          </LoadingContainer>
        ) : diary?.found && diary.content ? (
          <DiaryContent>{diary.content}</DiaryContent>
        ) : (
          <EmptyDiary>暂无梦境日记</EmptyDiary>
        )}
      </DiaryCard>
      <DreamingActions />
    </Container>
  );
}

export default DreamingSettings;
