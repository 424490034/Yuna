// info MessagePartsRenderer — 将消息 parts 按类型分组渲染。
// info 连续图片 → 一行 ImageBlock
// info 连续工具 → ToolBlockGroup
// info 单条 → 各自渲染器

import React, { useMemo } from 'react';
import type { FilePart } from '../../../types/parts';
import { groupParts } from './messagePartLayouts';
import type { MessagePartsRendererProps } from './MessagePartsRenderer.types';
import * as S from './MessagePartsRenderer.styles';

export const MessagePartsRenderer: React.FC<MessagePartsRendererProps> = ({
  parts,
  isStreaming: _isStreaming,
  messageId: _messageId,
}) => {
  const groups = useMemo(() => groupParts(parts), [parts]);

  return (
    <>
      {groups.map((group, index) => {
        switch (group.type) {
          case 'image':
            return (
              <S.PartGroupContainer key={`img-${index}`} $type="image">
                {group.parts.map((part, i) => {
                  const filePart = part.type === 'file' ? (part as FilePart) : null;
                  return (
                    <div key={i}>
                      图片: {filePart ? filePart.filename || filePart.url : ''}
                    </div>
                  );
                })}
              </S.PartGroupContainer>
            );
          case 'tool':
            return (
              <S.ToolGroupContainer key={`tool-${index}`}>
                {group.parts.map((part, i) => {
                  const toolName =
                    (part.type === 'tool-call' || part.type === 'tool-result')
                      ? part.toolName
                      : '';
                  return <div key={i}>工具: {toolName}</div>;
                })}
              </S.ToolGroupContainer>
            );
          default:
            return <React.Fragment key={`single-${index}`} />;
        }
      })}
    </>
  );
};