/**
 * 命令行 Tab 主组件
 * 提供 OpenClaw CLI 命令输入和执行功能
 */
import { useMemo, useCallback } from 'react';
import { EnvironmentStatus } from './components/EnvironmentStatus';
import { QuickCommands } from './components/QuickCommands';
import { CommandTerminal } from './components/CommandTerminal';
import { CommandHistory } from './components/CommandHistory';
import { EnvMissingGuide } from './components/EnvMissingGuide';
import { useEnvDetection } from '../../../../hooks/useEnvDetection';
import { useCliSession } from '../../../../hooks/useCliSession';

export function CommandTab() {
  // 环境检测
  const { envStatus, isChecking, refresh } = useEnvDetection();

  // CLI 会话
  const { sendInput, status: sessionStatus } = useCliSession(envStatus);

  /** 处理快捷命令点击 */
  const handleQuickCommand = useCallback(
    (command: string) => {
      if (sessionStatus === 'active') {
        sendInput(command);
      }
    },
    [sessionStatus, sendInput],
  );

  /** 处理历史命令点击 */
  const handleHistoryCommand = useCallback(
    (command: string) => {
      if (sessionStatus === 'active') {
        sendInput(command);
      }
    },
    [sessionStatus, sendInput],
  );

  // 根据环境状态渲染不同界面
  const content = useMemo(() => {
    if (!envStatus.available && !isChecking) {
      return <EnvMissingGuide envStatus={envStatus} onRefresh={refresh} />;
    }

    return (
      <>
        {/* 环境状态卡片 */}
        <EnvironmentStatus
          envStatus={envStatus}
          isChecking={isChecking}
          onRefresh={refresh}
        />

        {/* 命令终端 */}
        <CommandTerminal envStatus={envStatus} />
        {/* 常用命令快捷入口 */}
        <QuickCommands onCommandClick={handleQuickCommand} />
        {/* 命令历史 */}
        <CommandHistory onCommandClick={handleHistoryCommand} />
      </>
    );
  }, [
    envStatus,
    isChecking,
    refresh,
    handleQuickCommand,
    handleHistoryCommand,
  ]);

  return <div className="flex flex-col gap-6">{content}</div>;
}

export default CommandTab;
