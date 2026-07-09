/**
 * 策略选择器组件
 * 展示可用策略列表，支持预览和切换
 * 面板可见时自动加载策略列表和当前策略
 * 参照CrewAI的Process枚举和AutoGen的SelectorGroupChat设计
 */
import React, { useCallback, useEffect, useRef } from 'react';
import { CheckCircleFilled } from '@ant-design/icons';
import styled from 'styled-components';
import { FontSize } from '../../../../../styles/FontSize';
import { FontWeight } from '../../../../../styles/FontWeight';
import { useStrategyStore } from '../stores/strategyStore';
import { useStrategyList, useStrategyPreview } from '../../../apis';
import type { StrategyConfig } from '../types/strategy';

/* 选择器容器 */
const SelectorWrapper = styled.div<{ $visible: boolean }>`
  position: absolute;
  top: 0;
  right: 0;
  width: 320px;
  height: 100%;
  border-left: 1px solid hsl(var(--border));
  background: hsl(var(--card));
  z-index: 50;
  display: ${({ $visible }) => ($visible ? 'flex' : 'none')};
  flex-direction: column;
`;

/* 头部 */
const Header = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 16px;
  border-bottom: 1px solid hsl(var(--border));
`;

/* 标题 */
const Title = styled.span`
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.Medium};
  color: hsl(var(--foreground));
`;

/* 关闭按钮 */
const CloseBtn = styled.span`
  font-size: 14px;
  color: hsl(var(--muted-foreground));
  cursor: pointer;
  &:hover {
    color: hsl(var(--foreground));
  }
`;

/* 策略列表 */
const StrategyListArea = styled.div`
  flex: 1;
  overflow-y: auto;
  padding: 8px;
`;

/* 策略卡片 */
const StrategyCard = styled.div<{ $active: boolean }>`
  display: flex;
  align-items: flex-start;
  gap: 12px;
  padding: 12px;
  border-radius: 8px;
  margin-bottom: 4px;
  cursor: pointer;
  border: 1px solid
    ${({ $active }) => ($active ? 'hsl(var(--primary))' : 'transparent')};
  background: ${({ $active }) =>
    $active ? 'hsl(var(--primary) / 0.12)' : 'transparent'};
  transition:
    background var(--duration-fast) var(--ease-out),
    border-color var(--duration-fast) var(--ease-out);
  &:hover {
    background: hsl(var(--muted));
  }
`;

/* 策略图标 */
const StrategyIcon = styled.span`
  font-size: 24px;
  flex-shrink: 0;
`;

/* 策略信息 */
const StrategyInfo = styled.div`
  flex: 1;
  min-width: 0;
`;

/* 策略名称行 */
const StrategyNameRow = styled.div`
  display: flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 4px;
`;

/* 策略名称 */
const StrategyName = styled.span`
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.Medium};
  color: hsl(var(--foreground));
`;

/* 活跃标记 */
const ActiveMark = styled(CheckCircleFilled)`
  font-size: 14px;
  color: hsl(var(--primary));
`;

/* 策略描述 */
const StrategyDesc = styled.p`
  margin: 0;
  font-size: ${FontSize.XSmall};
  color: hsl(var(--muted-foreground));
  line-height: 1.4;
`;

/* 场景标签 */
const ScenarioTags = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin-top: 6px;
`;

/* 场景标签项 */
const ScenarioTag = styled.span`
  font-size: 10px;
  padding: 1px 6px;
  border-radius: 4px;
  background: hsl(var(--muted));
  color: hsl(var(--muted-foreground));
`;

/* 加载提示 */
const LoadingHint = styled.div`
  padding: 24px;
  text-align: center;
  color: hsl(var(--muted-foreground));
  font-size: ${FontSize.Small};
`;

/* 组件属性 */
interface StrategySelectorProps {
  /* 当前房间ID */
  roomId: string;
  /* 是否可见 */
  visible: boolean;
  /* 关闭回调 */
  onClose: () => void;
}

/* 策略选择器组件 */
export const StrategySelector: React.FC<StrategySelectorProps> = ({
  roomId,
  visible,
  onClose,
}) => {
  /* Store */
  const strategies = useStrategyStore((s) => s.strategies);
  const currentStrategyId = useStrategyStore((s) => s.currentStrategyId);
  const setStrategies = useStrategyStore((s) => s.setStrategies);
  const setCurrentStrategyId = useStrategyStore((s) => s.setCurrentStrategyId);
  const showPreviewDialog = useStrategyStore((s) => s.showPreviewDialog);

  /* API Hooks */
  const [, strategyListFetch] = useStrategyList();
  const [, strategyPreviewFetch] = useStrategyPreview();

  /* 用ref保存策略列表请求函数，避免useEffect依赖函数引用导致重复触发 */
  const strategyListFetchRef = useRef(strategyListFetch);
  strategyListFetchRef.current = strategyListFetch;

  /* 用ref保存store setter，避免useEffect依赖函数引用导致重复触发 */
  const setStrategiesRef = useRef(setStrategies);
  setStrategiesRef.current = setStrategies;
  const setCurrentStrategyIdRef = useRef(setCurrentStrategyId);
  setCurrentStrategyIdRef.current = setCurrentStrategyId;

  /* 加载状态 */
  const [isLoading, setIsLoading] = React.useState(false);

  /* 面板可见时加载策略列表 */
  useEffect(() => {
    if (!visible || !roomId) return;
    setIsLoading(true);
    strategyListFetchRef.current({ data: { roomId } }).then((res) => {
      if (res?.data?.success && res.data.data) {
        const result = res.data.data;
        setStrategiesRef.current(result.strategies);
        setCurrentStrategyIdRef.current(result.currentStrategyId);
      }
      setIsLoading(false);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, roomId]);

  /* 选择策略 */
  const handleSelect = useCallback(
    async (strategy: StrategyConfig) => {
      if (strategy.id === currentStrategyId) return;
      /* 先预览 */
      const result = await strategyPreviewFetch({
        data: { roomId, targetStrategyId: strategy.id },
      });
      if (result?.data?.success && result.data.data) {
        useStrategyStore.getState().setPreviewResult(result.data.data);
      }
      showPreviewDialog(strategy.id);
    },
    [roomId, currentStrategyId, strategyPreviewFetch, showPreviewDialog],
  );

  if (!visible) return null;

  return (
    <SelectorWrapper $visible={visible}>
      <Header>
        <Title>编排策略</Title>
        <CloseBtn onClick={onClose}>✕</CloseBtn>
      </Header>
      <StrategyListArea>
        {isLoading ? (
          <LoadingHint>加载策略列表...</LoadingHint>
        ) : (
          strategies.map((strategy) => (
            <StrategyCard
              key={strategy.id}
              $active={strategy.id === currentStrategyId}
              onClick={() => handleSelect(strategy)}
            >
              <StrategyIcon>{strategy.icon}</StrategyIcon>
              <StrategyInfo>
                <StrategyNameRow>
                  <StrategyName>{strategy.displayName}</StrategyName>
                  {strategy.id === currentStrategyId && <ActiveMark />}
                </StrategyNameRow>
                <StrategyDesc>{strategy.description}</StrategyDesc>
                <ScenarioTags>
                  {strategy.applicableScenarios.map((s) => (
                    <ScenarioTag key={s}>{s}</ScenarioTag>
                  ))}
                </ScenarioTags>
              </StrategyInfo>
            </StrategyCard>
          ))
        )}
      </StrategyListArea>
    </SelectorWrapper>
  );
};
