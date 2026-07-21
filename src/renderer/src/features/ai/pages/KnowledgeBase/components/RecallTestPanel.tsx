import React, { useCallback, useEffect, useState } from 'react';
import styled from 'styled-components';
import { Button, Input, Spin, Tag } from 'antd';
import { CloseCircleOutlined, SearchOutlined } from '@ant-design/icons';
import { useAIKnowledgeSearch } from '../../../../../apis/ai/knowledge';
import { Storage } from '../../../../../utils/storage';
import { useMessage } from '../../../../../hooks/useMessage';
import { FontSize } from '../../../../../styles/FontSize';
import { Color } from '../../../../../styles/Color';
import { FontWeight } from '../../../../../styles/FontWeight';

// info 分数类型中文映射
const SCORE_KIND_LABELS: Record<string, string> = {
  relevance: '相关性',
  ranking: '排序分',
};

// info 分数类型颜色映射
const SCORE_KIND_COLORS: Record<string, string> = {
  relevance: 'blue',
  ranking: 'purple',
};

// info 搜索历史存储常量
const SEARCH_HISTORY_PREFIX = 'knowledge_recall_search_history';
const MAX_HISTORY_ITEMS = 5;

// info 获取搜索历史 localStorage 键名
const getSearchHistoryKey = (baseId: number): string =>
  `${SEARCH_HISTORY_PREFIX}_${baseId}`;

// info 从 Storage 读取搜索历史
const readSearchHistory = (baseId: number): string[] => {
  try {
    const key = getSearchHistoryKey(baseId);
    return Storage.get<string[]>(key, []);
  } catch {
    return [];
  }
};

// info 写入搜索历史到 Storage（去重后前置插入，最多保留 MAX_HISTORY_ITEMS 条）
const writeSearchHistory = (baseId: number, newQuery: string): void => {
  try {
    const key = getSearchHistoryKey(baseId);
    const existing = readSearchHistory(baseId);
    const filtered = existing.filter((item) => item !== newQuery);
    const updated = [newQuery, ...filtered].slice(0, MAX_HISTORY_ITEMS);
    Storage.set(key, updated);
  } catch {
    // Storage 写入失败时静默忽略
  }
};

type RecallTestPanelProps = {
  baseId: number;
};

export const RecallTestPanel = ({ baseId }: RecallTestPanelProps) => {
  const { success, error: showError } = useMessage('ai-content-wrapper');

  // info 搜索查询文本
  const [query, setQuery] = useState('');

  // info 搜索历史（从 localStorage 初始化）
  const [searchHistory, setSearchHistory] = useState<string[]>(() =>
    readSearchHistory(baseId),
  );

  // info 当 baseId 变化时重新加载搜索历史
  useEffect(() => {
    setSearchHistory(readSearchHistory(baseId));
  }, [baseId]);

  // info 搜索请求
  const [{ data: results, loading: searchLoading }, search] =
    useAIKnowledgeSearch();

  // info 处理搜索
  const handleSearch = useCallback(async () => {
    // info 校验输入不为空
    const trimmedQuery = query.trim();
    if (!trimmedQuery) {
      showError('请输入搜索查询内容');
      return;
    }

    try {
      await search({ data: { query: trimmedQuery, knowledgeBaseId: baseId } });
      // info 搜索成功后保存到历史
      writeSearchHistory(baseId, trimmedQuery);
      setSearchHistory(readSearchHistory(baseId));
      success('搜索完成');
    } catch (_e) {
      // info 错误已在 useRequest 中统一处理
    }
  }, [query, baseId, search, success, showError]);

  // info 处理输入框回车搜索
  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key === 'Enter') {
        handleSearch();
      }
    },
    [handleSearch],
  );

  // info 点击历史记录项触发搜索
  const handleHistoryClick = useCallback(
    async (historyQuery: string) => {
      setQuery(historyQuery);
      try {
        await search({
          data: { query: historyQuery, knowledgeBaseId: baseId },
        });
        success('搜索完成');
      } catch (_e) {
        // 错误已在 useRequest 中统一处理
      }
    },
    [baseId, search, success],
  );

  // info 移除单条搜索历史
  const handleHistoryRemove = useCallback(
    (e: React.MouseEvent<HTMLElement>, queryToRemove: string) => {
      e.preventDefault();
      const filtered = searchHistory.filter((item) => item !== queryToRemove);
      const key = getSearchHistoryKey(baseId);
      Storage.set(key, filtered);
      setSearchHistory(filtered);
    },
    [baseId, searchHistory],
  );

  return (
    <Container>
      {/* info 搜索区域 */}
      <SearchSection>
        <SearchInput
          placeholder="输入搜索查询内容..."
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={handleKeyDown}
          allowClear
        />
        <SearchButton
          type="primary"
          icon={<SearchOutlined />}
          onClick={handleSearch}
          loading={searchLoading}
          shape="round"
        >
          搜索
        </SearchButton>
      </SearchSection>

      {/* info 搜索历史区域 */}
      {searchHistory.length > 0 && (
        <HistorySection>
          <HistoryLabel>最近搜索:</HistoryLabel>
          {searchHistory.map((item) => (
            <HistoryTag
              key={item}
              closable
              closeIcon={<CloseCircleOutlined />}
              onClose={(e) => handleHistoryRemove(e, item)}
              onClick={() => handleHistoryClick(item)}
            >
              {item}
            </HistoryTag>
          ))}
        </HistorySection>
      )}

      {/* info 搜索结果区域 */}
      <ResultSection>
        {searchLoading ? (
          <LoadingWrapper>
            <Spin tip="搜索中..." />
          </LoadingWrapper>
        ) : results && results.length > 0 ? (
          <>
            <ResultHeader>
              <ResultCount>共找到 {results.length} 条结果</ResultCount>
            </ResultHeader>
            {results.map((item) => (
              <ResultCard key={item.chunkId}>
                {/* info 排名与分数 */}
                <CardHeader>
                  <RankBadge>#{item.rank}</RankBadge>
                  <ScoreValue>{item.score.toFixed(4)}</ScoreValue>
                  <ScoreKindTag color={SCORE_KIND_COLORS[item.scoreKind] || 'default'}>
                    {SCORE_KIND_LABELS[item.scoreKind] || item.scoreKind}
                  </ScoreKindTag>
                </CardHeader>

                {/* info 内容片段 */}
                <ContentSnippet>
                  {truncateContent(item.content, 200)}
                </ContentSnippet>

                {/* info 来源信息 */}
                <SourceInfo>
                  <SourceLabel>来源项:</SourceLabel>
                  <SourceValue>{item.itemName}</SourceValue>
                  <SourceDivider />
                  <SourceLabel>知识库:</SourceLabel>
                  <SourceValue>{item.knowledgeBaseName}</SourceValue>
                </SourceInfo>
              </ResultCard>
            ))}
          </>
        ) : results && results.length === 0 ? (
          <EmptyState>
            <EmptyIcon>?</EmptyIcon>
            <EmptyText>未找到匹配的搜索结果</EmptyText>
            <EmptyHint>请尝试修改查询内容后重新搜索</EmptyHint>
          </EmptyState>
        ) : (
          <EmptyState>
            <EmptyIcon>?</EmptyIcon>
            <EmptyText>输入查询内容并点击搜索按钮</EmptyText>
            <EmptyHint>系统将检索知识库中的相关内容</EmptyHint>
          </EmptyState>
        )}
      </ResultSection>
    </Container>
  );
};

// info 截断内容到指定长度
const truncateContent = (content: string, maxLength: number): string => {
  if (content.length <= maxLength) {
    return content;
  }
  return `${content.slice(0, maxLength)}...`;
};

// info 样式定义
const Container = styled.div`
  display: flex;
  flex-direction: column;
  gap: 16px;
`;

const SearchSection = styled.div`
  display: flex;
  gap: 8px;
  align-items: center;
`;

const SearchInput = styled(Input)`
  flex: 1;
  font-size: ${FontSize.Medium};
`;

const SearchButton = styled(Button)`
  flex-shrink: 0;
`;

const ResultSection = styled.div`
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-height: 120px;
`;

const LoadingWrapper = styled.div`
  display: flex;
  justify-content: center;
  align-items: center;
  padding: 48px 0;
`;

const ResultHeader = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 4px;
`;

const ResultCount = styled.span`
  font-size: ${FontSize.Small};
  color: ${Color.TextSecondary};
`;

const ResultCard = styled.div`
  background: ${Color.CardBg};
  border: 1px solid ${Color.BorderColorTwo};
  border-radius: 8px;
  padding: 12px 16px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  transition: box-shadow 0.2s ease;

  &:hover {
    box-shadow: 0 2px 8px ${Color.CardShadow};
  }
`;

const CardHeader = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
`;

const RankBadge = styled.span`
  font-size: ${FontSize.Small};
  font-weight: ${FontWeight.SemiBold};
  color: ${Color.Primary};
  background: ${Color.PrimaryLight};
  padding: 2px 8px;
  border-radius: 4px;
  min-width: 32px;
  text-align: center;
`;

const ScoreValue = styled.span`
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.Medium};
  color: ${Color.TextColor};
  font-family: 'monospace';
`;

const ScoreKindTag = styled(Tag)`
  margin-right: 0;
  font-size: ${FontSize.XSmall};
`;

const ContentSnippet = styled.div`
  font-size: ${FontSize.Small};
  color: ${Color.TextSecondary};
  line-height: 1.6;
  word-break: break-all;
  white-space: pre-wrap;
`;

const SourceInfo = styled.div`
  display: flex;
  align-items: center;
  gap: 4px;
  flex-wrap: wrap;
  margin-top: 4px;
`;

const SourceLabel = styled.span`
  font-size: ${FontSize.XSmall};
  color: ${Color.TextGray};
`;

const SourceValue = styled.span`
  font-size: ${FontSize.XSmall};
  color: ${Color.TextColor};
  font-weight: ${FontWeight.Medium};
`;

const SourceDivider = styled.span`
  width: 1px;
  height: 12px;
  background: ${Color.BorderColor};
  margin: 0 4px;
`;

const EmptyState = styled.div`
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 48px 0;
  gap: 8px;
`;

const EmptyIcon = styled.div`
  width: 48px;
  height: 48px;
  border-radius: 50%;
  background: ${Color.CardBg};
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: ${FontSize.XXLarge};
  color: ${Color.TextGray};
  margin-bottom: 8px;
`;

const EmptyText = styled.div`
  font-size: ${FontSize.Medium};
  color: ${Color.TextSecondary};
`;

const EmptyHint = styled.div`
  font-size: ${FontSize.Small};
  color: ${Color.TextGray};
`;

// info 搜索历史区域样式
const HistorySection = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  align-items: center;
`;

const HistoryLabel = styled.span`
  font-size: ${FontSize.XSmall};
  color: ${Color.TextGray};
  margin-right: 4px;
  white-space: nowrap;
`;

const HistoryTag = styled(Tag)`
  cursor: pointer;
  font-size: ${FontSize.XSmall};
  margin-right: 0;
`;