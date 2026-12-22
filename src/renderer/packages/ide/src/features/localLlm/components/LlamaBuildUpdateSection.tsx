/**
 * llama.cpp 构建自动更新区块：检查更新、开始更新、轮询状态、切换构建与清理旧构建。
 */
import { useCallback, useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import { Button } from 'antd';
import styled from 'styled-components';
import {
  LOCAL_LLM_UNAVAILABLE_MESSAGE,
} from '../../../../../../../shared/localLlm/contracts';
import type {
  LocalLlmBuildCleanupItem,
  LocalLlmBuildUpdateCheck,
  LocalLlmBuildUpdateStatus,
} from '../../../../../../../shared/localLlm/llamaBuildUpdate';
import { localLlmApi } from '../apis/localLlmApi';
import { localLlmTheme as theme } from '../theme/localLlmTheme';
import { formatBytes } from '../utils/modelFormat';

// 区块
const Section = styled.div`
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-top: 14px;
  padding-top: 12px;
  border-top: 1px solid ${theme.borderSoft};
`;

// 标题
const Title = styled.div`
  color: ${theme.textPrimary};
  font-size: var(--void-font-size-sm);
  font-weight: var(--void-font-weight-semibold);
`;

// 说明
const Hint = styled.div`
  color: ${theme.textMuted};
  font-size: var(--void-font-size-xs);
  line-height: 1.5;
  overflow-wrap: anywhere;
`;

// 行
const Row = styled.div`
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
`;

// 记录条目
const RecordRow = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 10px;
  border: 1px solid ${theme.borderSoft};
  border-radius: var(--void-radius-sm);
  color: ${theme.textMuted};
  font-size: var(--void-font-size-xs);
  overflow-wrap: anywhere;
`;

// 日志
const Log = styled.pre`
  margin: 0;
  padding: 8px 10px;
  max-height: 140px;
  overflow-y: auto;
  background: ${theme.panel};
  border-radius: var(--void-radius-sm);
  color: ${theme.textMuted};
  font-size: var(--void-font-size-xs);
  white-space: pre-wrap;
`;

// 错误
const ErrorText = styled(Hint)`
  color: ${theme.danger};
`;

// 构建更新区块
export function LlamaBuildUpdateSection(): ReactElement {
  // 检查结果
  const [check, setCheck] = useState<LocalLlmBuildUpdateCheck | null>(null);
  // 更新状态
  const [status, setStatus] = useState<LocalLlmBuildUpdateStatus | null>(null);
  // 可清理旧构建
  const [cleanup, setCleanup] = useState<LocalLlmBuildCleanupItem[] | null>(null);
  // 检查中
  const [checking, setChecking] = useState(false);
  // 取消 / 清理请求中
  const [acting, setActing] = useState(false);
  // 启动中
  const [starting, setStarting] = useState(false);
  // 清理中
  const [cleaning, setCleaning] = useState(false);
  // 提示
  const [message, setMessage] = useState<string | null>(null);
  // 失败
  const [failed, setFailed] = useState(false);

  // 运行中
  const running = status?.running ?? false;

  // 读取当前状态
  const refreshStatus = useCallback(async () => {
    try {
      setStatus(await localLlmApi.buildUpdateStatus());
    } catch {
      // 忽略轮询失败
    }
  }, []);

  // 挂载时读取状态
  useEffect(() => {
    void refreshStatus();
  }, [refreshStatus]);

  // 运行中轮询
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => {
      void refreshStatus();
    }, 800);
    return () => clearInterval(timer);
  }, [running, refreshStatus]);

  // 检查更新
  const handleCheck = useCallback(async () => {
    if (checking) return;
    setChecking(true);
    setFailed(false);
    setMessage(null);
    try {
      setCheck(await localLlmApi.buildUpdateCheck());
    } catch {
      setFailed(true);
    } finally {
      setChecking(false);
    }
  }, [checking]);

  // 开始更新
  const handleStart = useCallback(async () => {
    if (!check?.newest || starting || running) return;
    setStarting(true);
    setFailed(false);
    setMessage(null);
    try {
      setStatus(await localLlmApi.buildUpdateStart(check.newest.build));
    } catch {
      setFailed(true);
    } finally {
      setStarting(false);
    }
  }, [check, running, starting]);

  // 取消更新
  const handleCancel = useCallback(async () => {
    if (acting) return;
    setActing(true);
    try {
      await localLlmApi.buildUpdateCancel();
      await refreshStatus();
    } catch {
      setFailed(true);
    } finally {
      setActing(false);
    }
  }, [acting, refreshStatus]);

  // 切换构建
  const handleSwitch = useCallback(
    async (dir: string) => {
      setFailed(false);
      setMessage(null);
      try {
        const result = await localLlmApi.buildUpdateSwitch(dir);
        setMessage(result.ok ? '已切换到该构建，引擎会按需重启。' : (result.error ?? '切换失败'));
        if (!result.ok) setFailed(true);
      } catch {
        setFailed(true);
      }
    },
    [],
  );

  // 读取可清理旧构建
  const handleCleanupList = useCallback(async () => {
    if (acting) return;
    setActing(true);
    setFailed(false);
    try {
      setCleanup(await localLlmApi.buildUpdateCleanupList());
    } catch {
      setFailed(true);
    } finally {
      setActing(false);
    }
  }, [acting]);

  // 清理旧构建
  const handleCleanup = useCallback(
    async (dir: string) => {
      if (cleaning) return;
      setCleaning(true);
      setFailed(false);
      try {
        const result = await localLlmApi.buildUpdateCleanup([dir]);
        if (result.failed.length > 0) {
          setMessage(`清理失败：${result.failed[0].error}`);
        } else {
          setMessage('已清理旧构建。');
        }
        setCleanup((items) => (items ?? []).filter((item) => item.dir !== dir));
      } catch {
        setFailed(true);
      } finally {
        setCleaning(false);
      }
    },
    [cleaning],
  );

  return (
    <Section>
      <Title>自动更新 llama.cpp 构建</Title>
      <Hint>
        从 GitHub 的 ggml-org/llama.cpp releases 获取最新 b&lt;N&gt;：fast-forward 本地源码，按当前构建的
        CMake 选项编译到新的 build-cuda-b&lt;N&gt; 目录，并通过版本与设备数冒烟测试。正在使用的构建不会被修改。
      </Hint>
      <Row>
        <Button
          size="small"
          loading={checking}
          disabled={checking || running}
          onClick={() => {
            void handleCheck();
          }}
        >
          检查更新
        </Button>
        {check?.updateAvailable && check.newest ? (
          <Button
            size="small"
            type="primary"
            loading={starting}
            disabled={starting || running}
            onClick={() => {
              void handleStart();
            }}
          >
            更新到 {check.newest.tag}
          </Button>
        ) : null}
        {running ? (
          <Button size="small" loading={acting} disabled={acting} onClick={() => void handleCancel()}>
            取消更新
          </Button>
        ) : null}
        <Button size="small" loading={acting} disabled={acting} onClick={() => void handleCleanupList()}>
          查看可清理的旧构建
        </Button>
      </Row>
      {check ? (
        <Hint>
          {check.installedBuild !== null
            ? `当前构建：b${check.installedBuild}`
            : '当前构建编号未知'}
          {check.newest ? ` · 最新发布：${check.newest.tag}` : ''}
          {check.problem ? ` · ${check.problem}` : check.updateAvailable ? ' · 有可用更新' : ' · 已是最新'}
        </Hint>
      ) : null}
      {status?.step ? <Hint>{`正在执行：${status.step}`}</Hint> : null}
      {status?.outcome ? (
        <Hint>
          {status.outcome.message}
          {status.outcome.warnings.length > 0 ? ` 注意：${status.outcome.warnings.join(' ')}` : ''}
        </Hint>
      ) : null}
      {status && status.log.length > 0 ? (
        <Log aria-label="构建更新日志">{status.log.slice(-12).join('\n')}</Log>
      ) : null}
      {status && status.records.length > 0 ? (
        <>
          <Title>构建记录</Title>
          {status.records.map((record) => (
            <RecordRow key={record.dir}>
              <span>
                b{record.build} · {record.state} · {record.dir}
                {record.note ? ` · ${record.note}` : ''}
              </span>
              {record.state === 'ready' ? (
                <Button
                  size="small"
                  onClick={() => {
                    void handleSwitch(record.dir);
                  }}
                >
                  切换到此构建
                </Button>
              ) : null}
            </RecordRow>
          ))}
        </>
      ) : null}
      {cleanup ? (
        cleanup.length === 0 ? (
          <Hint>没有可清理的旧构建。</Hint>
        ) : (
          cleanup.map((item) => (
            <RecordRow key={item.dir}>
              <span>
                b{item.build} · {formatBytes(item.sizeBytes)} · {item.dir}
              </span>
              <Button
                size="small"
                danger
                loading={cleaning}
                disabled={cleaning}
                onClick={() => {
                  void handleCleanup(item.dir);
                }}
              >
                清理
              </Button>
            </RecordRow>
          ))
        )
      ) : null}
      {failed ? <ErrorText>{LOCAL_LLM_UNAVAILABLE_MESSAGE}</ErrorText> : null}
      {message ? <Hint>{message}</Hint> : null}
    </Section>
  );
}
