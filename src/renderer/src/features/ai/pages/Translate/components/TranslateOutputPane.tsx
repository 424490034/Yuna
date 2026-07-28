// info 输出面板组件
// info 提供译文展示、Markdown 渲染、复制、导出到笔记、字符数统计
import React, { useCallback, useMemo } from 'react';
import { Button, Tooltip, message } from 'antd';
import { CopyOutlined, ExportOutlined } from '@ant-design/icons';
import { SafeMarkdown } from '../../../../../components/ai/shared/Messages/Markdown/SafeMarkdown';
import {
  Pane,
  PaneActions,
  PaneBody,
  PaneFooter,
  PaneHeader,
  PaneTitle,
  OutputContent,
  Placeholder,
} from '../styles';

// info 组件 Props
interface TranslateOutputPaneProps {
  value: string;
  isTranslating: boolean;
  copied: boolean;
  onCopy: () => void;
  onExport?: () => void;
}

// info 输出面板组件
export const TranslateOutputPane: React.FC<TranslateOutputPaneProps> = ({
  value,
  isTranslating,
  copied,
  onCopy,
  onExport,
}) => {
  // info 字符数统计
  const charStats = useMemo(() => {
    if (!value) return null;
    const charCount = value.length;
    const wordCount = value.split(/\s+/).filter(Boolean).length;
    return `${charCount} 字符 · ${wordCount} 词`;
  }, [value]);

  return (
    <Pane>
      <PaneHeader>
        <PaneTitle>译文</PaneTitle>
        <PaneActions>
          {onExport && value ? (
            <Tooltip title="导出到笔记">
              <Button
                size="small"
                type="text"
                icon={<ExportOutlined />}
                onClick={onExport}
              />
            </Tooltip>
          ) : null}
          <Tooltip title={copied ? '已复制' : '复制译文'}>
            <Button
              size="small"
              type="text"
              icon={<CopyOutlined />}
              onClick={onCopy}
              disabled={!value}
            />
          </Tooltip>
        </PaneActions>
      </PaneHeader>
      <PaneBody>
        <OutputContent>
          {value ? (
            <SafeMarkdown>{value}</SafeMarkdown>
          ) : (
            <Placeholder>
              {isTranslating ? '翻译中...' : '译文将在这里展示'}
            </Placeholder>
          )}
        </OutputContent>
      </PaneBody>
      {charStats ? (
        <PaneFooter>{charStats}</PaneFooter>
      ) : null}
    </Pane>
  );
};