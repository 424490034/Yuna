/**
 * 本地 LLM 实时日志窗口：打开时每两秒刷新最近修改的模块日志尾部。
 */
import { useCallback, useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import { Modal, Spin } from 'antd';
import styled from 'styled-components';
import { LOCAL_LLM_UNAVAILABLE_MESSAGE } from '../../../../../../../shared/localLlm/contracts';
import { localLlmApi } from '../apis/localLlmApi';
import { getYunaRootPopupContainer } from '../../yuna/utils/yunaPopupContainer';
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
  // 当前日志文件名
  const [file, setFile] = useState<string | null>(null);
  // 当前日志行
  const [lines, setLines] = useState<string[]>([]);
  // 首次加载/手动刷新中
  const [loading, setLoading] = useState(false);
  // 读取失败
  const [failed, setFailed] = useState(false);

  // 拉取一次日志尾部
  const load = useCallback(async () => {
    try {
      const result = await localLlmApi.readLogTail(200);
      setFile(result.file);
      setLines(result.lines);
      setFailed(false);
    } catch {
      setFailed(true);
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
      open={props.open}
      title="运行日志"
      footer={null}
      width={820}
      destroyOnHidden
      onCancel={props.onClose}
      getContainer={getYunaRootPopupContainer}
    >
      <LogMeta>
        {file ? <span>{file}</span> : <span>暂无日志文件</span>}
        {loading ? <Spin size="small" /> : null}
        {failed ? <span>{LOCAL_LLM_UNAVAILABLE_MESSAGE}</span> : null}
      </LogMeta>
      {lines.length > 0 ? (
        <LogView aria-label="运行日志内容">{lines.join('\n')}</LogView>
      ) : (
        <LogEmpty>{loading ? '正在读取…' : '暂无运行日志。'}</LogEmpty>
      )}
    </Modal>
  );
}
