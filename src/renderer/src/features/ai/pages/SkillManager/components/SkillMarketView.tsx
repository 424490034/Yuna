// info Skills 市场浏览子页面
// info 三源并发搜索(claude-plugins/skills.sh/clawhub),按 source 路由安装
import React, { useState, useCallback, useEffect, useRef } from 'react';
import { Empty, message } from 'antd';
import styled from 'styled-components';
import { Color } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';
import { SkillSearchBar } from './SkillSearchBar';
import { SkillCard } from './SkillCard';
import { SkillDetailModal } from './SkillDetailModal';
import { AnimatedList } from '../../ToolsManager/components/AnimatedList';
import { useSkillInstall } from '../../../../openclaw/apis/skill';
import { useSkillManagerInstall } from '../../../../../apis/aiRuntime/skillManager';
import { useInstalledSkills } from '../hooks/useInstalledSkills';
import type { MarketSkill, SkillItem } from '../../../../../apis/aiRuntime/skillManager';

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
}

// info Skills 市场浏览子页面组件
export const SkillMarketView: React.FC<SkillMarketViewProps> = ({
  skills,
  searchKeyword,
  onSearchChange,
  loading,
  error,
  onSearch,
}) => {
  // info 选中的 Skill（用于详情弹窗）
  const [detailSkill, setDetailSkill] = useState<MarketSkill | null>(null);

  // info 安装 API(clawhub 走 ClawHub CLI;其他源走 SkillService)
  const [, installFetch] = useSkillInstall();
  const [, installMulti] = useSkillManagerInstall();

  // info 已安装列表（用于判断是否已安装）
  const installedHook = useInstalledSkills();
  const installedSlugs = new Set(
    [...installedHook.bundledSkills, ...installedHook.customSkills].map((s) => s.slug),
  );

  // info 安装中状态
  const [installingSet, setInstallingSet] = useState<Set<string>>(new Set());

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

  // info 点击安装(按 source 路由:clawhub 走 ClawHub CLI;claude-plugins/skills.sh 走 SkillService git clone)
  const handleInstall = useCallback(
    async (skill: MarketSkill) => {
      setInstallingSet((prev) => {
        const next = new Set(prev);
        next.add(skill.slug);
        return next;
      });

      try {
        if (skill.source === 'clawhub') {
          // info clawhub 源:走 ClawHub CLI install slug
          await installFetch({ data: { slug: skill.installIdentifier } });
        } else {
          // info claude-plugins / skills.sh 源:走 SkillService.install git clone
          const result = await installMulti({
            data: { source: skill.source, identifier: skill.installIdentifier },
          });
          // info handler 返回 { data: { success, error?, skill? } }
          const resp = (result.data as { data?: { success?: boolean; error?: string } })?.data || {};
          if (!resp.success) {
            throw new Error(resp.error || '安装失败');
          }
        }
        message.success(`${skill.name} 安装成功`);
        // info 刷新已安装列表
        installedHook.refresh();
      } catch (err) {
        message.error(`安装失败: ${err instanceof Error ? err.message : String(err)}`);
      } finally {
        setInstallingSet((prev) => {
          const next = new Set(prev);
          next.delete(skill.slug);
          return next;
        });
        handleCloseDetail();
      }
    },
    [installFetch, installMulti, installedHook, handleCloseDetail],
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
          <ErrorText>搜索失败: {error}</ErrorText>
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
          <AnimatedList className="skill-market-animated-list">
            {skills.map((skill) => (
              <SkillCard
                key={skill.slug}
                skill={skill}
                installed={installedSlugs.has(skill.slug)}
                installing={installingSet.has(skill.slug)}
                onShowDetail={handleShowDetail}
                onInstall={handleInstall}
              />
            ))}
          </AnimatedList>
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
