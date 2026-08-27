// info CitationsPanel — 引用来源侧边面板
// info 按消息分组展示引用来源，支持搜索过滤

import React, { useCallback, useMemo, useState } from 'react';
import { Input, Empty } from 'antd';
import { LinkOutlined, RobotOutlined, UserOutlined, DatabaseOutlined } from '@ant-design/icons';
import { Drawer } from '../../../../../components/Drawer';
// info 局部主题上下文（获取主题类名，供 Drawer Portal 携带以解析 CSS 变量）
import { useAiSharedThemeContext } from '../../../providers/AiSharedThemeProvider';
import type { CitationsPanelProps, NormalizedCitation, CitationGroup } from './types';
import {
  PanelWrapper,
  SearchWrapper,
  GroupList,
  GroupHeader,
  CitationList,
  CitationCard,
  CitationIndex,
  CitationContent,
  CitationLink,
  CitationTitle,
  CitationSnippet,
  SourceTag,
} from './CitationsPanel.styles';

// info 消息角色图标映射
const ROLE_ICON_MAP: Record<string, React.ReactNode> = {
  assistant: <RobotOutlined />,
  user: <UserOutlined />,
};

// info 消息角色标签映射
const ROLE_LABEL_MAP: Record<string, string> = {
  assistant: 'AI 回复',
  user: '用户消息',
};

// info 来源类型图标映射
const SOURCE_TYPE_ICON_MAP: Record<string, React.ReactNode> = {
  conversation: <LinkOutlined />,
  knowledge: <DatabaseOutlined />,
};

// info 来源类型标签映射
const SOURCE_TYPE_LABEL_MAP: Record<string, string> = {
  conversation: '对话',
  knowledge: '知识库',
};

// info 使用搜索关键词过滤引用组
function filterGroupsBySearch(
  groups: CitationGroup[],
  searchText: string,
): CitationGroup[] {
  if (!searchText.trim()) return groups;

  const lower = searchText.toLowerCase();
  return groups
    .map((group) => ({
      ...group,
      citations: group.citations.filter(
        (c) =>
          c.title.toLowerCase().includes(lower) ||
          (c.content && c.content.toLowerCase().includes(lower)) ||
          (c.url && c.url.toLowerCase().includes(lower)),
      ),
    }))
    .filter((group) => group.citations.length > 0);
}

// info 使用搜索关键词过滤引用组

// info 渲染单个引用项
const CitationItem: React.FC<{ citation: NormalizedCitation }> = React.memo(
  ({ citation }) => (
    <CitationCard>
      <CitationIndex>[{citation.index}]</CitationIndex>
      <CitationContent>
        {citation.url ? (
          <CitationLink
            href={citation.url}
            target="_blank"
            rel="noopener noreferrer"
          >
            {citation.title}
          </CitationLink>
        ) : (
          <CitationTitle>{citation.title}</CitationTitle>
        )}
        {citation.content && <CitationSnippet>{citation.content}</CitationSnippet>}
        {citation.sourceType === 'knowledge' && (
          <SourceTag>
            {SOURCE_TYPE_ICON_MAP.knowledge}
            {SOURCE_TYPE_LABEL_MAP.knowledge}
          </SourceTag>
        )}
      </CitationContent>
    </CitationCard>
  ),
);

CitationItem.displayName = 'CitationItem';

// info 渲染单个引用组
const CitationGroupSection: React.FC<{ group: CitationGroup }> = React.memo(
  ({ group }) => (
    <div>
      <GroupHeader>
        {ROLE_ICON_MAP[group.messageRole] || null}
        <span>{ROLE_LABEL_MAP[group.messageRole] || group.messageRole}</span>
      </GroupHeader>
      <CitationList>
        {group.citations.map((citation) => (
          <CitationItem key={`${citation.index}-${citation.title}`} citation={citation} />
        ))}
      </CitationList>
    </div>
  ),
);

CitationGroupSection.displayName = 'CitationGroupSection';

// info CitationsPanel 主组件
export const CitationsPanel: React.FC<CitationsPanelProps> = ({
  groups,
  totalCount,
  visible,
  onClose,
}) => {
  // info 搜索文本状态
  const [searchText, setSearchText] = useState('');

  // info 主题类名（供 Drawer Portal 解析主题 CSS 变量）
  const { themeClassName } = useAiSharedThemeContext();

  // info 过滤后的引用组
  const filteredGroups = useMemo(
    () => filterGroupsBySearch(groups, searchText),
    [groups, searchText],
  );

  // info 过滤后的引用数（保留用于后续在搜索时显示匹配数）

  // info 搜索回调
  const handleSearch = useCallback((value: string) => {
    setSearchText(value);
  }, []);

  // info 搜索变化回调
  const handleSearchChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      setSearchText(e.target.value);
    },
    [],
  );

  return (
    <Drawer
      title={`引用来源（${totalCount}）`}
      open={visible}
      onClose={onClose}
      width={480}
      rootClassName={themeClassName}
      titleColor="var(--text-primary)"
      selectionBg="var(--primary)"
    >
      <PanelWrapper>
        {/* 搜索框 */}
        <SearchWrapper>
          <Input.Search
            placeholder="搜索引用..."
            allowClear
            value={searchText}
            onChange={handleSearchChange}
            onSearch={handleSearch}
          />
        </SearchWrapper>

        {/* 引用列表 */}
        {groups.length === 0 ? (
          <Empty description="暂无引用来源" />
        ) : filteredGroups.length === 0 ? (
          <Empty description="未找到匹配的引用" />
        ) : (
          <GroupList>
            {filteredGroups.map((group) => (
              <CitationGroupSection key={group.messageId} group={group} />
            ))}
          </GroupList>
        )}
      </PanelWrapper>
    </Drawer>
  );
};