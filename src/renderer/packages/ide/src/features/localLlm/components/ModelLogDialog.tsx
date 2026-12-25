/**
 * 本地 LLM 实时日志窗口：打开时每两秒刷新最近修改的模块日志尾部。
 */
import { useCallback, useEffect, useState, useRef } from 'react';
import type { ReactElement } from 'react';
import { Modal, Spin } from 'antd';
import styled from 'styled-components';
import {
  LOCAL_LLM_UNAVAILABLE_MESSAGE,
  type LocalLlmGatewayRequestLogEntry,
} from '../../../../../../../shared/localLlm/contracts';
import { localLlmApi } from '../apis/localLlmApi';
import { useLocalLlmT } from '../i18n/useLocalLlmT';
import { getYunaRootPopupContainer } from '../../../../../agent-chat/src/utils/yunaPopupContainer';
import { localLlmTheme as theme } from '../theme/localLlmTheme';

// 日志正文等宽容器
const LogView = styled.pre`
  margin: 0;
  padding: 12px;
  max-height: 60vh;
  overflow: auto;
  background: ${theme.background};
  color: ${theme.textPrimary};
  border: 1px solid ${theme.borderSoft};
  border-radius: var(--void-radius-md);
  font-family: var(--void-code-font-family);
  font-size: var(--void-font-size-xs);
  line-height: 1.5;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
`;

// 日志来源与状态行
const LogMeta = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 8px;
  color: ${theme.textMuted};
  font-size: var(--void-font-size-sm);
`;

// 日志为空时的提示
const LogEmpty = styled.div`
  padding: 24px 12px;
  text-align: center;
  color: ${theme.textMuted};
`;

// 日志窗口属性
interface ModelLogDialogProps {
  // 是否打开
  open: boolean;
  // 关闭
  onClose: () => void;
}

// 本地 LLM 运行日志窗口
export function ModelLogDialog(props: ModelLogDialogProps): ReactElement {
  const t = useLocalLlmT();
  // 当前日志文件名
  const [file, setFile] = useState<string | null>(null);
  // 当前日志行
  const [lines, setLines] = useState<string[]>([]);
  // 首次加载/手动刷新中
  const [loading, setLoading] = useState(false);
  // 读取失败
  const [failed, setFailed] = useState(false);
  // 本地网关最近请求用量
  const [gatewayRequests, setGatewayRequests] = useState<LocalLlmGatewayRequestLogEntry[]>([]);

  // 在途请求锁（防止轮询与手动刷新重叠导致旧响应覆盖新日志）
  const loadInFlightRef = useRef(false);
  // 拉取一次日志尾部
  const load = useCallback(async () => {
    if (loadInFlightRef.current) return;
    loadInFlightRef.current = true;
    try {
      const [tailResult, requestResult] = await Promise.allSettled([
        localLlmApi.readLogTail(200),
        localLlmApi.readGatewayRequestLog(),
      ]);
      if (tailResult.status === 'fulfilled') {
        setFile(tailResult.value.file);
        setLines(tailResult.value.lines);
        setFailed(false);
      } else {
        setFailed(true);
      }
      if (requestResult.status === 'fulfilled') {
        setGatewayRequests(requestResult.value);
      }
    } finally {
      loadInFlightRef.current = false;
    }
  }, []);

  // 打开期间立即读取并每 2 秒刷新一次
  useEffect(() => {
    if (!props.open) {
      return;
    }
    setLoading(true);
    void load().finally(() => setLoading(false));
    const timer = setInterval(() => {
      void load();
    }, 2000);
    return () => clearInterval(timer);
  }, [load, props.open]);

  return (
    <Modal
      rootClassName="local-llm-modal"
      open={props.open}
      title={t('llm.运行日志')}
      footer={null}
      width={820}
      destroyOnHidden
      onCancel={props.onClose}
      getContainer={getYunaRootPopupContainer}
    >
      <LogMeta>
        {file ? <span>{file}</span> : <span>{t('llm.暂无日志文件')}</span>}
        {loading ? <Spin size="small" /> : null}
        {failed ? <span>{t(`llm.${LOCAL_LLM_UNAVAILABLE_MESSAGE}`)}</span> : null}
      </LogMeta>
      {gatewayRequests.length > 0 ? (
        <>
          <LogMeta>
            {t('llm.网关请求用量（最近 {{p0}} 条）', { p0: gatewayRequests.length })}
          </LogMeta>
          <LogView aria-label={t('llm.网关请求用量')}>
            {gatewayRequests
              .map(
                (entry) =>
                  `${new Date(entry.at).toLocaleTimeString('zh-CN', { hour12: false })}  ${entry.gatewayName}  ${entry.modelId}  ${t('llm.输入 {{p0}} / 输出 {{p1}} / 合计 {{p2}}', {
                    p0: entry.inputTokens,
                    p1: entry.outputTokens,
                    p2: entry.totalTokens,
                  })}`,
              )
              .join('\n')}
          </LogView>
        </>
      ) : null}
      {lines.length > 0 ? (
        <LogView aria-label={t('llm.运行日志内容')}>{lines.join('\n')}</LogView>
      ) : (
        <LogEmpty>{loading ? t('llm.正在读取…') : t('llm.暂无运行日志。')}</LogEmpty>
      )}
    </Modal>
  );
}
