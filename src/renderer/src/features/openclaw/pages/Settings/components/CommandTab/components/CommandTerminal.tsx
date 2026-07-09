/**
 * 命令终端组件
 * 基于 xterm.js 的终端组件，支持 OpenClaw CLI 命令执行
 */
import { useState, useCallback, useEffect, useRef } from 'react';
import { Input, Button, Card, Tooltip } from 'antd';
import {
  PlayCircleOutlined,
  ClearOutlined,
  StopOutlined,
  CopyOutlined,
  ExportOutlined,
} from '@ant-design/icons';
import { useCliSession } from '../../../../../hooks/useCliSession';
import { useCommandHistory } from '../../../../../hooks/useCommandHistory';
import type { OpenClawEnvStatus } from '../../../../../types/cli-terminal';
import type { OutputLine } from '../../../../../hooks/useCliSession';

interface CommandTerminalProps {
  /** 环境状态 */
  envStatus: OpenClawEnvStatus;
}

/** OpenClaw 命令列表（用于自动补全） */
const OPENCLAW_COMMANDS = [
  'config get',
  'config set',
  'config list',
  'doctor',
  'channels status',
  'channels list',
  'gateway start',
  'gateway stop',
  'agents list',
  'sessions list',
  'skills list',
  'providers list',
  '--help',
  '--version',
];

/** 命令自动补全 */
function autoCompleteCommand(input: string): string[] {
  if (!input.trim()) {
    return [];
  }

  const partial = input.toLowerCase();
  return OPENCLAW_COMMANDS.filter((cmd) =>
    cmd.toLowerCase().startsWith(partial),
  );
}

/** 命令验证 */
function validateCommand(command: string): { valid: boolean; error?: string } {
  if (!command.trim()) {
    return { valid: false, error: '命令不能为空' };
  }

  return { valid: true };
}

/** 过滤 openclaw 前缀 */
function stripOpenclawPrefix(command: string): string {
  const trimmed = command.trim();
  const prefixPattern = /^openclaw\s+/i;
  return trimmed.replace(prefixPattern, '').trim();
}

export function CommandTerminal({ envStatus }: CommandTerminalProps) {
  const [inputValue, setInputValue] = useState('');
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const terminalRef = useRef<HTMLDivElement>(null);

  const {
    status,
    outputLines,
    createSession,
    destroySession,
    sendInput,
    clearOutput,
  } = useCliSession(envStatus);

  const { addHistory } = useCommandHistory();

  /** 执行命令 */
  const handleExecute = useCallback(() => {
    const rawCommand = inputValue.trim();
    const validation = validateCommand(rawCommand);

    if (!validation.valid) {
      return;
    }

    /** 过滤 openclaw 前缀，用户可能输入 openclaw -v */
    const command = stripOpenclawPrefix(rawCommand);

    if (!command) {
      return;
    }

    sendInput(command);
    addHistory({
      command,
      timestamp: Date.now(),
      status: 'success',
    });
    setInputValue('');
    setSuggestions([]);
  }, [inputValue, sendInput, addHistory]);

  /** 输入变化处理 */
  const handleInputChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const value = e.target.value;
      setInputValue(value);

      // 自动补全
      const completions = autoCompleteCommand(value);
      setSuggestions(completions.slice(0, 5));
    },
    [],
  );

  /** 快捷键处理 */
  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        handleExecute();
      }
    },
    [handleExecute],
  );

  /** 复制输出 */
  const handleCopyOutput = useCallback(() => {
    const text = outputLines.map((line) => line.content).join('');
    navigator.clipboard.writeText(text);
  }, [outputLines]);

  /** 导出日志 */
  const handleExportLog = useCallback(() => {
    const text = outputLines.map((line) => line.content).join('');
    const blob = new Blob([text], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `openclaw-cli-${Date.now()}.log`;
    a.click();
    URL.revokeObjectURL(url);
  }, [outputLines]);

  /** 自动滚动到底部 */
  useEffect(() => {
    if (terminalRef.current) {
      terminalRef.current.scrollTop = terminalRef.current.scrollHeight;
    }
  }, [outputLines]);

  /** 渲染输出行 */
  const renderOutputLine = (line: OutputLine) => {
    const lineClass =
      line.type === 'stderr'
        ? 'text-red-400'
        : line.type === 'input'
          ? 'text-blue-400'
          : 'text-green-400';

    return (
      <div
        key={line.id}
        className={`${lineClass} whitespace-pre-wrap break-all`}
      >
        {line.content}
      </div>
    );
  };

  return (
    <Card className="flex flex-col ">
      {/* 终端标题栏 */}
      <div className="flex items-center justify-between p-3 border-b border-border">
        <h3 className="text-base font-medium text-foreground">命令终端</h3>
        <div className="flex gap-2">
          {status === 'idle' && (
            <Button
              variant="outlined"
              size="small"
              onClick={createSession}
              disabled={!envStatus.available}
              className="rounded-full"
            >
              <PlayCircleOutlined style={{ marginRight: 4 }} />
              启动会话
            </Button>
          )}
          {status === 'active' && (
            <Button
              variant="outlined"
              size="small"
              onClick={destroySession}
              danger
              className="rounded-full"
            >
              <StopOutlined style={{ marginRight: 4 }} />
              停止会话
            </Button>
          )}
          <Tooltip title="清空输出">
            <Button
              variant="outlined"
              size="small"
              onClick={clearOutput}
              className="rounded-full"
            >
              <ClearOutlined />
            </Button>
          </Tooltip>
          <Tooltip title="复制输出">
            <Button
              variant="outlined"
              size="small"
              onClick={handleCopyOutput}
              className="rounded-full"
            >
              <CopyOutlined />
            </Button>
          </Tooltip>
          <Tooltip title="导出日志">
            <Button
              variant="outlined"
              size="small"
              onClick={handleExportLog}
              className="rounded-full"
            >
              <ExportOutlined />
            </Button>
          </Tooltip>
        </div>
      </div>

      {/* 输出区域 */}
      <div
        ref={terminalRef}
        className="flex-1 overflow-y-auto p-3 bg-black/90 text-green-400 font-mono text-sm"
        style={{ minHeight: 300 }}
      >
        {outputLines.length === 0 ? (
          <div className="text-gray-500 text-center py-8">
            点击 启动会话 开始使用 OpenClaw CLI
          </div>
        ) : (
          outputLines.map(renderOutputLine)
        )}
      </div>

      {/* 输入区域 */}
      <div className="p-3 border-t border-border" style={{ marginTop: 12 }}>
        <div className="flex gap-2">
          <span className="text-gray-500 font-mono self-center">$</span>
          <Input
            value={inputValue}
            onChange={handleInputChange}
            onKeyDown={handleKeyDown}
            placeholder="输入 openclaw 命令..."
            disabled={status !== 'active'}
            className="flex-1 font-mono"
          />
          <Button
            type="primary"
            onClick={handleExecute}
            disabled={status !== 'active' || !inputValue.trim()}
            className="rounded-full"
          >
            执行
          </Button>
        </div>

        {/* 自动补全建议 */}
        {suggestions.length > 0 && status === 'active' && (
          <div className="mt-2 flex flex-wrap gap-1">
            {suggestions.map((suggestion) => (
              <Button
                key={suggestion}
                variant="text"
                size="small"
                onClick={() => setInputValue(suggestion)}
                className="rounded-full text-xs"
              >
                {suggestion}
              </Button>
            ))}
          </div>
        )}
      </div>
    </Card>
  );
}
