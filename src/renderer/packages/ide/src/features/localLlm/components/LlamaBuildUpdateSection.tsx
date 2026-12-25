/**
 * llama.cpp 构建自动更新区块：检查更新、开始更新、轮询状态、切换构建与清理旧构建。
 */
import { useCallback, useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import { Button } from 'antd';
import {
  LOCAL_LLM_UNAVAILABLE_MESSAGE,
} from '../../../../../../../shared/localLlm/contracts';
import type {
  LocalLlmBuildCleanupItem,
  LocalLlmBuildUpdateCheck,
  LocalLlmBuildUpdateStatus,
} from '../../../../../../../shared/localLlm/llamaBuildUpdate';
import { localLlmApi } from '../apis/localLlmApi';
import { formatBytes } from '../utils/modelFormat';
import { Section, Title, Hint, Row, RecordRow, Log, ErrorText } from './llamaBuildUpdateSectionStyled';
import { useLocalLlmT } from '../i18n/useLocalLlmT';

// 构建更新区块
export function LlamaBuildUpdateSection(): ReactElement {
  // 界面文案翻译函数
  const t = useLocalLlmT();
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
        setMessage(
          result.ok ? t('llm.已切换到该构建，引擎会按需重启。') : (result.error ?? t('llm.切换失败')),
        );
        if (!result.ok) setFailed(true);
      } catch {
        setFailed(true);
      }
    },
    [t],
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
          setMessage(t('llm.清理失败：{{p0}}', { p0: result.failed[0].error }));
        } else {
          setMessage(t('llm.已清理旧构建。'));
        }
        setCleanup((items) => (items ?? []).filter((item) => item.dir !== dir));
      } catch {
        setFailed(true);
      } finally {
        setCleaning(false);
      }
    },
    [cleaning, t],
  );

  return (
    <Section>
      <Title>{t('llm.自动更新 llama.cpp 构建')}</Title>
      <Hint>
        {t('llm.从 GitHub 的 ggml-org/llama.cpp releases 获取最新 b<N>：fast-forward 本地源码，按当前构建的 CMake 选项编译到新的 build-cuda-b<N> 目录，并通过版本与设备数冒烟测试。正在使用的构建不会被修改。')}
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
          {t('llm.检查更新')}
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
            {t('llm.更新到 {{p0}}', { p0: check.newest.tag })}
          </Button>
        ) : null}
        {running ? (
          <Button size="small" loading={acting} disabled={acting} onClick={() => void handleCancel()}>
            {t('llm.取消更新')}
          </Button>
        ) : null}
        <Button size="small" loading={acting} disabled={acting} onClick={() => void handleCleanupList()}>
          {t('llm.查看可清理的旧构建')}
        </Button>
      </Row>
      {check ? (
        <Hint>
          {check.installedBuild !== null
            ? t('llm.当前构建：b{{p0}}', { p0: check.installedBuild })
            : t('llm.当前构建编号未知')}
          {check.newest ? ` · ${t('llm.最新发布：{{p0}}', { p0: check.newest.tag })}` : ''}
          {check.problem
            ? ` · ${check.problem}`
            : check.updateAvailable
              ? ` · ${t('llm.有可用更新')}`
              : ` · ${t('llm.已是最新')}`}
        </Hint>
      ) : null}
      {status?.step ? <Hint>{t('llm.正在执行：{{p0}}', { p0: status.step })}</Hint> : null}
      {status?.outcome ? (
        <Hint>
          {status.outcome.message}
          {status.outcome.warnings.length > 0
            ? ` ${t('llm.注意：{{p0}}', { p0: status.outcome.warnings.join(' ') })}`
            : ''}
        </Hint>
      ) : null}
      {status && status.log.length > 0 ? (
        <Log aria-label={t('llm.构建更新日志')}>{status.log.slice(-12).join('\n')}</Log>
      ) : null}
      {status && status.records.length > 0 ? (
        <>
          <Title>{t('llm.构建记录')}</Title>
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
                  {t('llm.切换到此构建')}
                </Button>
              ) : null}
            </RecordRow>
          ))}
        </>
      ) : null}
      {cleanup ? (
        cleanup.length === 0 ? (
          <Hint>{t('llm.没有可清理的旧构建。')}</Hint>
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
                {t('llm.清理')}
              </Button>
            </RecordRow>
          ))
        )
      ) : null}
      {failed ? <ErrorText>{t(`llm.${LOCAL_LLM_UNAVAILABLE_MESSAGE}`)}</ErrorText> : null}
      {message ? <Hint>{message}</Hint> : null}
    </Section>
  );
}
