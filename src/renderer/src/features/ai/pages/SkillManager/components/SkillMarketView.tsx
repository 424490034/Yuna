// info Skills 市场浏览子页面
// info 三源并发搜索(claude-plugins/skills.sh/clawhub),按 source 路由安装
import React, { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import { Empty } from 'antd';
import styled from 'styled-components';
import { Color } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';
import { SkillSearchBar } from './SkillSearchBar';
import { SkillCard } from './SkillCard';
import { SkillDetailModal } from './SkillDetailModal';
import { getMarketSkillKey } from '../utils/marketSkill';
import type {
  MarketSkill,
  SkillItem,
} from '../../../../../apis/aiRuntime/skillManager';

// info 页面容器
const ViewWrapper = styled.div`
  display: flex;
  flex-direction: column;
  height: 100%;
`;

// info 卡片网格
const CardGrid = styled.div`
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(320px, 1fr));
  gap: 16px;
  padding: 16px 32px 24px;
  flex: 1;
  overflow-y: auto;
  align-content: start;
`;

// info 空状态容器
const EmptyWrapper = styled.div`
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 60px 32px;
  flex: 1;
  gap: 16px;
`;

// info 错误提示
const ErrorText = styled.p`
  font-size: ${FontSize.Medium};
  color: ${Color.TextSecondary};
  margin: 0;
`;

// info SkillMarketView 组件 Props
interface SkillMarketViewProps {
  // info 搜索结果(三源归一)
  skills: MarketSkill[];
  // info 搜索关键词
  searchKeyword: string;
  // info 搜索变化回调
  onSearchChange: (keyword: string) => void;
  // info 加载状态
  loading: boolean;
  // info 错误信息
  error: string | null;
  // info 触发搜索
  onSearch: () => void;
  // info 已安装技能 slug 集合
  installedSlugs: string[];
  // info 当前安装中的条目标识
  installingKey: string | null;
  // info 安装市场技能
  onInstall: (skill: MarketSkill) => Promise<void>;
}

// info Skills 市场浏览子页面组件
export const SkillMarketView: React.FC<SkillMarketViewProps> = ({
  skills,
  searchKeyword,
  onSearchChange,
  loading,
  error,
  onSearch,
  installedSlugs,
  installingKey,
  onInstall,
}) => {
  // info 选中的 Skill（用于详情弹窗）
  const [detailSkill, setDetailSkill] = useState<MarketSkill | null>(null);

  // info 已安装集合（判断市场卡片安装态）
  const installedSet = useMemo(
    () => new Set(installedSlugs),
    [installedSlugs],
  );

  // info onSearch 用 ref 包裹，避免其引用变化导致 useEffect 额外触发搜索
  // info doSearch 内部已有 300ms 防抖，useEffect 只应在 searchKeyword 变化时触发
  const onSearchRef = useRef(onSearch);
  onSearchRef.current = onSearch;

  // info 输入变化时触发搜索（仅依赖 searchKeyword，避免 fetcher 引用不稳定导致反复请求 → skills.sh 429）
  useEffect(() => {
    if (searchKeyword.trim()) {
      onSearchRef.current();
    }
  }, [searchKeyword]);

  // info 点击查看详情
  const handleShowDetail = useCallback((skill: MarketSkill) => {
    setDetailSkill(skill);
  }, []);

  // info 关闭详情弹窗
  const handleCloseDetail = useCallback(() => {
    setDetailSkill(null);
  }, []);

  // info 点击安装（统一走市场 Hook 的 yuna 通道）
  const handleInstall = useCallback(
    async (skill: MarketSkill) => {
      try {
        await onInstall(skill);
      } finally {
        handleCloseDetail();
      }
    },
    [onInstall, handleCloseDetail],
  );

  return (
    <ViewWrapper>
      {/* 搜索栏 */}
      <SkillSearchBar
        keyword={searchKeyword}
        onKeywordChange={onSearchChange}
      />

      {/* 错误提示 */}
      {error && (
        <EmptyWrapper>
          <ErrorText>操作失败: {error}</ErrorText>
        </EmptyWrapper>
      )}

      {/* 卡片网格或空状态 */}
      {loading ? (
        <EmptyWrapper>
          <Empty description="搜索中..." />
        </EmptyWrapper>
      ) : !searchKeyword.trim() ? (
        <EmptyWrapper>
          <Empty description="输入关键词搜索 Skills 市场" />
        </EmptyWrapper>
      ) : skills.length === 0 ? (
        <EmptyWrapper>
          <Empty
            description={
              skills.length === 0
                ? `未找到包含 "${searchKeyword}" 的 Skill`
                : '当前筛选条件下无匹配 Skill'
            }
          />
        </EmptyWrapper>
      ) : (
        <CardGrid>
          {skills.map((skill) => (
            <SkillCard
              key={skill.slug}
              skill={skill}
              installed={installedSet.has(skill.slug)}
              installing={installingKey === getMarketSkillKey(skill)}
              onShowDetail={handleShowDetail}
              onInstall={handleInstall}
            />
          ))}
        </CardGrid>
      )}

      {/* 详情弹窗 */}
      {detailSkill && (
        <SkillDetailModal
          skill={detailSkill as unknown as SkillItem}
          open={!!detailSkill}
          onClose={handleCloseDetail}
        />
      )}
    </ViewWrapper>
  );
};
