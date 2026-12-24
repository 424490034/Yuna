/**
 * 术语「?」提示气泡组件：悬停或点击显示名词解释。
 */
import type { ReactElement } from 'react';
import { Button, Popover } from 'antd';
import { QuestionCircleOutlined } from '@ant-design/icons';
import styled from 'styled-components';
import { findTermEntry } from '../utils/termGlossary';
import { getYunaRootPopupContainer } from '../../../../../agent-chat/src/utils/yunaPopupContainer';
import { localLlmTheme as theme } from '../theme/localLlmTheme';

// 气泡内容容器
const TipBody = styled.div`
  max-width: 300px;
  display: flex;
  flex-direction: column;
  gap: 6px;

  strong {
    font-size: var(--void-font-size-sm);
    color: ${theme.textPrimary};
  }

  p {
    margin: 0;
    font-size: var(--void-font-size-xs);
    line-height: 1.6;
    color: ${theme.textSecondary};
  }
`;

// 属性
interface TermHintProps {
  // 词条 ID
  termId: string;
}

// 术语问号按钮
export function TermHint({ termId }: TermHintProps): ReactElement | null {
  const entry = findTermEntry(termId);
  if (!entry) {
    return null;
  }
  return (
    <Popover
      trigger={['hover', 'click']}
      getPopupContainer={getYunaRootPopupContainer}
      title={entry.term}
      content={<TipBody><p>{entry.short}</p><p>{entry.detail}</p></TipBody>}
    >
      <Button
        type="text"
        size="small"
        shape="circle"
        icon={<QuestionCircleOutlined />}
        aria-label={`术语说明：${entry.term}`}
        title={`什么是${entry.term}？`}
      />
    </Popover>
  );
}
