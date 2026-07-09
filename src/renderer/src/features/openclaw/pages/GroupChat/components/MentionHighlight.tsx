/**
 * 提及高亮渲染组件
 * 解析消息文本中的@提及，生成高亮渲染数据
 * 参照Botgroup.chat的提及标签渲染
 */
import React, { useMemo } from 'react';
import styled from 'styled-components';
import { ThemeColor as WhiteColor } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';
import { FontWeight } from '../../../../../styles/FontWeight';
import { parseMentionText, buildRoleMap } from '../utils/mention-parser';
import { useRoleStore } from '../stores/roleStore';
import type { MentionHighlight as MentionHighlightType } from '../types/mention';

/* 高亮容器 */
const HighlightWrapper = styled.span`
  display: inline;
`;

/* 普通文本片段 */
const TextSpan = styled.span`
  font-size: ${FontSize.Medium};
  color: ${WhiteColor.TextPrimary};
`;

/* 提及标签片段 */
const MentionSpan = styled.span`
  display: inline-flex;
  align-items: center;
  padding: 1px 6px;
  border-radius: 10px;
  background: ${WhiteColor.PrimaryLight};
  color: ${WhiteColor.Primary};
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.Medium};
  cursor: pointer;
  white-space: nowrap;
  transition: background-color 0.15s ease;

  &:hover {
    background: ${WhiteColor.Primary};
    color: ${WhiteColor.White};
  }
`;

/* 组件属性 */
interface MentionHighlightProps {
  /* 原始消息文本 */
  text: string;
  /* 点击提及角色的回调 */
  onMentionClick?: (roleId: string) => void;
}

/**
 * 提及高亮渲染组件
 * 解析消息文本中的@提及，生成高亮片段
 */
export const MentionHighlightRenderer: React.FC<MentionHighlightProps> = ({
  text,
  onMentionClick,
}) => {
  /* Store */
  const roles = useRoleStore((s) => s.roles);

  /* 构建角色映射并解析提及 */
  const parseResult = useMemo(() => {
    const roleMap = buildRoleMap(
      roles.map((r) => ({ roleId: r.id, roleName: r.name })),
    );
    return parseMentionText(text, roleMap);
  }, [text, roles]);

  /* 渲染高亮片段 */
  const renderHighlight = (highlight: MentionHighlightType, index: number) => {
    if (highlight.type === 'text') {
      return <TextSpan key={index}>{highlight.content}</TextSpan>;
    }

    return (
      <MentionSpan
        key={index}
        onClick={(e) => {
          e.stopPropagation();
          if (highlight.roleId && onMentionClick) {
            onMentionClick(highlight.roleId);
          }
        }}
      >
        {highlight.content}
      </MentionSpan>
    );
  };

  return (
    <HighlightWrapper>
      {parseResult.highlights.map(renderHighlight)}
    </HighlightWrapper>
  );
};
