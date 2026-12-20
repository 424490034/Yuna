/**
 * Super Agent 窗口专属的后端模块加载门控。
 *
 * 在 OSA App 挂载前读取加载器快照并提供选择文件夹、重试与清除入口；
 * 只有后端 ready 后才渲染 OSA 应用。
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import styled from 'styled-components';
import type { SuperAgentSnapshot } from '../../../../../shared/superAgent/contracts';
import {
  clearSuperAgentModule,
  pickSuperAgentModuleFolder,
  readSuperAgentSnapshot,
  selectSuperAgentModule,
  startSuperAgentModule,
} from '../superAgentModuleApi';

// 全窗口加载门控容器
const Gate = styled.div`
  display: flex;
  min-height: 100vh;
  align-items: center;
  justify-content: center;
  padding: 24px;
  background: var(--bg);
  color: var(--fg);
  font-family: inherit;
`;

// 加载卡片
const Card = styled.section`
  width: min(560px, 100%);
  padding: 24px;
  border: 1px solid var(--line);
  border-radius: 12px;
  background: var(--card);
`;

// 标题
const Title = styled.h1`
  margin: 0 0 10px;
  font-size: 20px;
`;

// 说明文字
const Description = styled.p`
  margin: 0 0 16px;
  color: var(--fg2);
  font-size: 13px;
  line-height: 1.7;
`;

// 状态/错误提示
const Status = styled.div<{ $tone?: 'error' | 'muted' }>`
  margin-bottom: 14px;
  padding: 10px 12px;
  border-radius: 8px;
  background: ${(props) => (props.$tone === 'error' ? 'var(--bg3)' : 'var(--bg2)')};
  color: ${(props) => (props.$tone === 'error' ? 'var(--fg)' : 'var(--fg2)')};
  font-size: 12px;
  line-height: 1.6;
  word-break: break-word;
`;

// 操作区域
const Actions = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
`;

// 按钮
const ActionButton = styled.button<{ $primary?: boolean }>`
  min-height: 34px;
  padding: 0 14px;
  border: 1px solid ${(props) => (props.$primary ? 'var(--acc)' : 'var(--line)')};
  border-radius: 8px;
  background: ${(props) => (props.$primary ? 'var(--acc)' : 'transparent')};
  color: ${(props) => (props.$primary ? 'var(--acc-fg)' : 'var(--fg)')};
  cursor: pointer;
  font-size: 13px;
  &:disabled {
    cursor: default;
    opacity: 0.55;
  }
`;

// 加载门控属性
interface SuperAgentModuleGateProps {
  children: ReactNode;
}

// Super Agent 窗口专属加载门控
export function SuperAgentModuleGate(props: SuperAgentModuleGateProps): ReactNode {
  const [snapshot, setSnapshot] = useState<SuperAgentSnapshot | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // 打开时读一次快照，并每秒刷新到进入 ready
  useEffect(() => {
    let active = true;
    const tick = async () => {
      try {
        const next = await readSuperAgentSnapshot();
        if (active) {
          setSnapshot(next);
        }
      } catch {
        if (active) {
          setError('无法读取 Super Agent 后端加载状态。');
        }
      }
    };
    void tick();
    const timer = window.setInterval(() => void tick(), 1000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  // 统一执行异步加载动作
  const runAction = useCallback(
    async (action: string, task: () => Promise<SuperAgentSnapshot | null>) => {
      if (busy) {
        return;
      }
      setBusy(action);
      setError(null);
      try {
        const next = await task();
        if (next) {
          setSnapshot(next);
        }
      } catch (actionError) {
        setError(actionError instanceof Error ? actionError.message : '操作失败，请重试。');
      } finally {
        setBusy(null);
      }
    },
    [busy],
  );

  // 选择本地模块文件夹并提交
  const handlePick = useCallback(() => {
    void runAction('pick', async () => {
      const selection = await pickSuperAgentModuleFolder();
      return selection ? selectSuperAgentModule(selection) : null;
    });
  }, [runAction]);

  // 重试已配置模块
  const handleRetry = useCallback(() => {
    void runAction('retry', () => startSuperAgentModule());
  }, [runAction]);

  // 清除当前模块配置
  const handleClear = useCallback(() => {
    void runAction('clear', () => clearSuperAgentModule());
  }, [runAction]);

  // ready 后直接挂载 OSA 应用
  const content = useMemo(() => {
    if (snapshot?.managerState === 'ready') {
      return props.children;
    }
    return null;
  }, [props.children, snapshot?.managerState]);

  if (snapshot?.managerState === 'ready') {
    return content;
  }

  // 首帧快照尚未到达
  const loadingSnapshot = snapshot === null;
  return (
    <Gate>
      <Card aria-busy={busy !== null || loadingSnapshot}>
        <Title>Super Agent 后端模块</Title>
        <Description>
          Super Agent 使用独立的外部 Rust 后端模块。请选择已构建好的模块文件夹，Yuna
          会校验模块签名与文件后再启动；未配置模块时不会在后台自动启动。
        </Description>
        {loadingSnapshot ? (
          <Status>正在读取后端加载状态…</Status>
        ) : snapshot.managerState === 'validating' || snapshot.managerState === 'starting' ? (
          <Status>正在校验并启动后端模块…</Status>
        ) : snapshot.managerState === 'failed' ? (
          <Status $tone="error">
            {snapshot.userMessage ?? 'Super Agent 后端启动失败。'}
          </Status>
        ) : snapshot.managerState === 'unconfigured' ? (
          <Status>尚未选择 Super Agent 后端模块。</Status>
        ) : null}
        {snapshot?.module ? (
          <Status>
            当前模块：{snapshot.module.moduleId} · {snapshot.module.moduleVersion}
          </Status>
        ) : null}
        {error ? <Status $tone="error">{error}</Status> : null}
        <Actions>
          <ActionButton
            type="button"
            $primary
            disabled={busy !== null}
            aria-label="选择 Super Agent 模块文件夹"
            title="选择 Super Agent 模块文件夹"
            onClick={handlePick}
          >
            {busy === 'pick' ? '正在校验…' : snapshot?.configured ? '更换模块文件夹' : '选择模块文件夹'}
          </ActionButton>
          {snapshot?.configured ? (
            <ActionButton
              type="button"
              disabled={busy !== null}
              title="重新启动 Super Agent 后端"
              onClick={handleRetry}
            >
              {busy === 'retry' ? '正在启动…' : '重试启动'}
            </ActionButton>
          ) : null}
          {snapshot?.configured ? (
            <ActionButton
              type="button"
              disabled={busy !== null}
              title="清除 Super Agent 模块配置"
              onClick={handleClear}
            >
              {busy === 'clear' ? '正在清除…' : '清除配置'}
            </ActionButton>
          ) : null}
        </Actions>
      </Card>
    </Gate>
  );
}
