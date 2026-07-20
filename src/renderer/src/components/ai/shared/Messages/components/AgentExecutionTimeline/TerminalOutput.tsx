// info TerminalOutput — 终端色化输出组件
import React from 'react';
import styled from 'styled-components';
import { FontSize } from '../../../../../../styles/FontSize';

const TerminalContainer = styled.pre`
  background: #1e1e1e;
  color: #d4d4d4;
  font-family: 'Cascadia Code', 'Fira Code', 'Consolas', monospace;
  font-size: ${FontSize.XSmall};
  line-height: 1.5;
  padding: 12px;
  border-radius: 6px;
  overflow-x: auto;
  white-space: pre-wrap;
  word-break: break-all;
  max-height: 300px;
  overflow-y: auto;
  margin: 4px 0;
`;

const CommandLine = styled.div`
  color: #569cd6;
  margin-bottom: 4px;
`;

const OutputLine = styled.div`
  color: #d4d4d4;
`;

const ErrorLine = styled.div`
  color: #f44747;
`;

const SuccessLine = styled.div`
  color: #6a9955;
`;

interface TerminalOutputProps {
  command?: string;
  output?: string;
  error?: string;
  exitCode?: number;
}

export const TerminalOutput: React.FC<TerminalOutputProps> = ({
  command,
  output,
  error,
  exitCode,
}) => {
  return (
    <TerminalContainer>
      {command && <CommandLine>$ {command}</CommandLine>}
      {output && <OutputLine>{output}</OutputLine>}
      {error && <ErrorLine>{error}</ErrorLine>}
      {exitCode !== undefined && (
        exitCode === 0
          ? <SuccessLine>Exit code: {exitCode}</SuccessLine>
          : <ErrorLine>Exit code: {exitCode}</ErrorLine>
      )}
    </TerminalContainer>
  );
};