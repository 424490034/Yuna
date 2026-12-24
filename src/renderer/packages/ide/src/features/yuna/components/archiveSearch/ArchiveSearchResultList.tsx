/** 归档检索结果列表：会话标题、元信息与命中片段 */

import type { TFunction } from '../../../../../../agent-chat/src/i18n';
import type {
  ArchiveSearchHit,
  ArchiveSearchMatch,
  ArchiveSearchMatchSource,
} from '../../../../../../agent-chat/src/types/sessionPackRpcTypes';

/** 单条命中最多展示的消息片段数 */
const MAX_SNIPPET_LINES = 3;

/** 结果列表属性 */
interface Props {
  /** 翻译函数 */
  t: TFunction;
  /** 命中会话 */
  records: readonly ArchiveSearchHit[];
  /** 列表可访问名称 */
  listLabel: string;
  /** 打开会话 */
  onSelect: (hit: ArchiveSearchHit) => void;
}

/** 命中来源文案 */
function sourceLabel(t: TFunction, source: ArchiveSearchMatchSource): string {
  if (source === 'title') {
    return t('archiveSearch.source.title');
  }
  return source === 'user'
    ? t('archiveSearch.source.user')
    : t('archiveSearch.source.assistant');
}

/** 截取非标题命中片段 */
function snippetMatches(matches: readonly ArchiveSearchMatch[]): ArchiveSearchMatch[] {
  return matches.filter((match) => match.source !== 'title').slice(0, MAX_SNIPPET_LINES);
}

/** 格式化更新时间 */
function formatTime(at: number): string {
  return new Date(at).toLocaleString();
}

/** 归档检索结果列表 */
export function ArchiveSearchResultList({ t, records, listLabel, onSelect }: Props) {
  return (
    <ul className="ref-archive-search-list" role="list" aria-label={listLabel}>
      {records.map((hit) => {
        const snippets = snippetMatches(hit.matches);
        const titleHit = hit.matches.some((match) => match.source === 'title');
        return (
          <li key={hit.threadId} className="ref-archive-search-item">
            <button
              type="button"
              className="ref-archive-search-item-btn"
              onClick={() => onSelect(hit)}
              title={t('archiveSearch.open')}
            >
              <span className="ref-archive-search-item-head">
                <span
                  className="ref-archive-search-item-title"
                  title={hit.title || t('archiveSearch.untitled')}
                >
                  {hit.title || t('archiveSearch.untitled')}
                </span>
                {titleHit ? (
                  <span className="ref-archive-search-item-badge">
                    {t('archiveSearch.source.title')}
                  </span>
                ) : null}
              </span>
              <span className="ref-archive-search-item-meta" title={hit.workspaceKey}>
                {t('archiveSearch.meta', {
                  messages: String(hit.messages),
                  time: formatTime(hit.updatedAt),
                })}
                {' · '}
                {hit.workspaceKey}
              </span>
              {snippets.length > 0 ? (
                <span className="ref-archive-search-item-snippets">
                  {snippets.map((match, index) => (
                    <span
                      key={`${hit.threadId}-${match.source}-${index}`}
                      className="ref-archive-search-snippet"
                    >
                      <span className="ref-archive-search-snippet-source">
                        {sourceLabel(t, match.source)}
                      </span>
                      <span className="ref-archive-search-snippet-text" title={match.text}>
                        {match.text}
                      </span>
                    </span>
                  ))}
                </span>
              ) : null}
            </button>
          </li>
        );
      })}
    </ul>
  );
}
