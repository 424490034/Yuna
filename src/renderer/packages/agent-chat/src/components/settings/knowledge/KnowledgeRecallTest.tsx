// info 知识库召回测试（查询 + 历史 + 结果展示）
import { useCallback, useEffect, useState } from 'react';
import { Button, Empty, Input, Spin, Tag, message } from 'antd';
import { CloseCircleOutlined, SearchOutlined } from '@ant-design/icons';
import { useKnowledgeSearch } from '../../../apis/knowledgeBase';
import type { KnowledgeSearchResultItem } from '../../../apis/knowledgeTypes';
import { readLocal, writeLocal } from '../../../utils/localStore';

/** 历史键前缀 */
const HISTORY_PREFIX = 'yuna:kb-recall-history:';
/** 最多历史条数 */
const MAX_HISTORY = 5;

/** 召回测试入参 */
interface KnowledgeRecallTestProps {
  /** 知识库 ID */
  baseId: number;
}

/** 读取历史 */
function readHistory(baseId: number): string[] {
  try {
    const raw = readLocal(`${HISTORY_PREFIX}${baseId}`);
    return raw ? (JSON.parse(raw) as string[]) : [];
  } catch {
    return [];
  }
}

/** 写入历史 */
function writeHistory(baseId: number, query: string): string[] {
  const next = [query, ...readHistory(baseId).filter((item) => item !== query)].slice(0, MAX_HISTORY);
  try {
    writeLocal(`${HISTORY_PREFIX}${baseId}`, JSON.stringify(next));
  } catch {
    // info 写入失败忽略
  }
  return next;
}

/** 知识库召回测试 */
export function KnowledgeRecallTest(props: KnowledgeRecallTestProps) {
  const { baseId } = props;
  const [query, setQuery] = useState('');
  const [history, setHistory] = useState<string[]>(() => readHistory(baseId));
  const [results, setResults] = useState<KnowledgeSearchResultItem[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [, runSearch] = useKnowledgeSearch();

  useEffect(() => {
    setHistory(readHistory(baseId));
    setResults(null);
  }, [baseId]);

  /** 执行搜索 */
  const search = useCallback(
    async (value: string) => {
      const trimmed = value.trim();
      if (!trimmed) {
        message.warning('请输入搜索内容');
        return;
      }
      setLoading(true);
      try {
        const result = await runSearch({ data: { query: trimmed, knowledgeBaseId: baseId } });
        setResults(result?.data ?? []);
        setHistory(writeHistory(baseId, trimmed));
      } catch {
        message.error('召回测试失败');
      } finally {
        setLoading(false);
      }
    },
    [baseId, runSearch],
  );

  /** 删除历史项 */
  const removeHistory = useCallback(
    (value: string) => {
      const next = history.filter((item) => item !== value);
      setHistory(next);
      try {
        writeLocal(`${HISTORY_PREFIX}${baseId}`, JSON.stringify(next));
      } catch {
        // info 写入失败忽略
      }
    },
    [baseId, history],
  );

  return (
    <div className="ref-kb-recall">
      <div className="ref-kb-recall-search">
        <Input
          value={query}
          allowClear
          placeholder="输入搜索查询内容..."
          onChange={(event) => setQuery(event.target.value)}
          onPressEnter={() => void search(query)}
        />
        <Button type="primary" icon={<SearchOutlined />} loading={loading} onClick={() => void search(query)}>
          搜索
        </Button>
      </div>
      {history.length > 0 ? (
        <div className="ref-kb-recall-history">
          <span className="ref-kb-muted">最近搜索</span>
          {history.map((item) => (
            <Tag
              key={item}
              closable
              closeIcon={<CloseCircleOutlined />}
              onClose={(event) => {
                event.preventDefault();
                removeHistory(item);
              }}
              onClick={() => void search(item)}
            >
              {item}
            </Tag>
          ))}
        </div>
      ) : null}
      <div className="ref-kb-recall-results">
        {loading ? (
          <div className="ref-kb-recall-loading">
            <Spin tip="搜索中…" />
          </div>
        ) : results && results.length > 0 ? (
          results.map((item) => (
            <div key={item.chunkId} className="ref-kb-recall-card">
              <div className="ref-kb-recall-head">
                <span className="ref-kb-recall-rank">#{item.rank}</span>
                <span className="ref-kb-recall-score">{item.score.toFixed(4)}</span>
                <Tag color={item.scoreKind === 'relevance' ? 'blue' : 'purple'}>
                  {item.scoreKind === 'relevance' ? '相关度' : '排序分'}
                </Tag>
              </div>
              <div className="ref-kb-recall-content">
                {item.content.length > 200 ? `${item.content.slice(0, 200)}...` : item.content}
              </div>
              <div className="ref-kb-recall-source">
                来源：{item.itemName} · 知识库：{item.knowledgeBaseName}
              </div>
            </div>
          ))
        ) : results ? (
          <Empty description="未找到匹配结果" image={Empty.PRESENTED_IMAGE_SIMPLE} />
        ) : (
          <span className="ref-kb-muted">输入查询内容并点击搜索</span>
        )}
      </div>
    </div>
  );
}
