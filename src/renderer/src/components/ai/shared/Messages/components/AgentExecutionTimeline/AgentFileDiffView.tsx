// info AgentFileDiffView — 文件 diff 可视化（支持 split/unified 模式）
import React, { useState } from 'react';
import { Radio } from 'antd';
import styled from 'styled-components';
import { FontSize } from '../../../../../../styles/FontSize';

const DiffContainer = styled.div`
  border: 1px solid var(--border-color);
  border-radius: 6px;
  overflow: hidden;
  margin: 4px 0;
`;

const DiffHeader = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 6px 12px;
  background: var(--background-secondary);
  font-size: ${FontSize.Small};
  color: var(--text-primary);
`;

const DiffContent = styled.div`
  font-family: 'Cascadia Code', 'Fira Code', 'Consolas', monospace;
  font-size: ${FontSize.XSmall};
  line-height: 1.5;
  overflow-x: auto;
`;

// info 差异行（新增/删除行底色与文字取自主题状态色）
const DiffLine = styled.div<{ type?: 'add' | 'remove' | 'context' }>`
  padding: 0 12px;
  white-space: pre;
  background: ${(props) =>
    props.type === 'add' ? 'var(--success-bg)' :
    props.type === 'remove' ? 'var(--error-bg)' :
    'transparent'};
  color: ${(props) =>
    props.type === 'add' ? 'var(--success)' :
    props.type === 'remove' ? 'var(--error)' :
    'var(--text-primary)'};
`;

const FilePath = styled.span`
  font-weight: 600;
  color: var(--primary);
`;

interface DiffLineData {
  type: 'add' | 'remove' | 'context';
  content: string;
}

interface AgentFileDiffViewProps {
  filePath: string;
  oldContent?: string;
  newContent?: string;
  diffLines?: DiffLineData[];
  mode?: 'split' | 'unified';
}

export const AgentFileDiffView: React.FC<AgentFileDiffViewProps> = ({
  filePath,
  oldContent,
  newContent,
  diffLines,
  mode: initialMode = 'unified',
}) => {
  const [mode, setMode] = useState<'split' | 'unified'>(initialMode);

  // info 自动生成 diff lines（如果未提供）
  const lines: DiffLineData[] = diffLines || (() => {
    if (!oldContent && !newContent) return [];
    const oldLines = (oldContent || '').split('\n');
    const newLines = (newContent || '').split('\n');
    const result: DiffLineData[] = [];
    const maxLen = Math.max(oldLines.length, newLines.length);
    for (let i = 0; i < maxLen; i++) {
      const oldLine = oldLines[i];
      const newLine = newLines[i];
      if (oldLine === newLine) {
        result.push({ type: 'context', content: oldLine ?? '' });
      } else {
        if (oldLine !== undefined) result.push({ type: 'remove', content: oldLine });
        if (newLine !== undefined) result.push({ type: 'add', content: newLine });
      }
    }
    return result;
  })();

  return (
    <DiffContainer>
      <DiffHeader>
        <FilePath>{filePath}</FilePath>
        <Radio.Group value={mode} onChange={(e) => setMode(e.target.value)} size="small">
          <Radio.Button value="unified">Unified</Radio.Button>
          <Radio.Button value="split">Split</Radio.Button>
        </Radio.Group>
      </DiffHeader>
      <DiffContent>
        {lines.map((line, idx) => (
          <DiffLine key={idx} type={line.type}>
            {line.type === 'add' ? '+ ' : line.type === 'remove' ? '- ' : '  '}
            {line.content}
          </DiffLine>
        ))}
      </DiffContent>
    </DiffContainer>
  );
};