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
import { useLocalLlmT } from '../i18n/useLocalLlmT';
import type { TFunction } from '../../../../../agent-chat/src/i18n';

// 翻译词条中的中文，纯英文术语保持原样
function translateTermText(text: string, t: TFunction): string {
  if (!/[\u4e00-\u9fff]/.test(text)) {
    return text;
  }
  const key = `llm.${text}`;
  const translated = t(key);
  return translated === key ? text : translated;
}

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
  // 界面文案翻译函数
  const t = useLocalLlmT();
  const entry = findTermEntry(termId);
  if (!entry) {
    return null;
  }
  // 当前语言下的术语名称
  const term = translateTermText(entry.term, t);
  return (
    <Popover
      trigger={['hover', 'click']}
      getPopupContainer={getYunaRootPopupContainer}
      title={term}
      content={
        <TipBody>
          <p>{translateTermText(entry.short, t)}</p>
          <p>{translateTermText(entry.detail, t)}</p>
        </TipBody>
      }
    >
      <Button
        type="text"
        size="small"
        shape="circle"
        icon={<QuestionCircleOutlined />}
        aria-label={t('llm.术语说明：{{p0}}', { p0: term })}
        title={t('llm.什么是{{p0}}？', { p0: term })}
      />
    </Popover>
  );
}
