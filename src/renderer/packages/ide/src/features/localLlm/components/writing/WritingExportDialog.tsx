/**
 * 写作导出窗口：把全书导出为 Markdown 或纯文本，写入项目的 exports 目录。
 */
import { useCallback, useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import { Button, Modal, Select } from 'antd';
import styled from 'styled-components';
import { localLlmTheme as theme } from '../../theme/localLlmTheme';
import { localLlmApi } from '../../apis/localLlmApi';
import { getYunaRootPopupContainer } from '../../../../../../agent-chat/src/utils/yunaPopupContainer';
import { useLocalLlmT } from '../../i18n/useLocalLlmT';

// 字段
const Field = styled.label`
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin-bottom: 10px;
  color: ${theme.textMuted};
  font-size: var(--void-font-size-xs);
`;

// 行
const Row = styled.div`
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 8px;
`;

// 结果
const Result = styled.div`
  margin-top: 10px;
  padding: 8px 10px;
  border: 1px solid ${theme.borderSoft};
  border-radius: var(--void-radius-sm);
  background: ${theme.panel};
  color: ${theme.textPrimary};
  font-size: var(--void-font-size-xs);
  overflow-wrap: anywhere;
`;

// 错误
const ErrorText = styled.div`
  margin-top: 8px;
  color: ${theme.danger};
  font-size: var(--void-font-size-xs);
`;

// 导出窗口属性
interface WritingExportDialogProps {
  open: boolean;
  onClose: () => void;
  projectId: string;
}

// 写作导出窗口
export function WritingExportDialog(props: WritingExportDialogProps): ReactElement {
  // 翻译函数
  const t = useLocalLlmT();
  // 导出格式
  const [format, setFormat] = useState<'markdown' | 'text'>('markdown');
  // 导出中
  const [busy, setBusy] = useState(false);
  // 导出结果
  const [result, setResult] = useState<{ path: string; words: number } | null>(null);
  // 错误
  const [error, setError] = useState<string | null>(null);

  // 打开时重置
  useEffect(() => {
    if (!props.open) return;
    setResult(null);
    setError(null);
  }, [props.open]);

  // 导出
  const run = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      setResult(await localLlmApi.writingExport(props.projectId, format));
    } catch {
      setError(t('llm.导出失败'));
    } finally {
      setBusy(false);
    }
  }, [busy, format, props.projectId, t]);

  return (
    <Modal
      rootClassName="local-llm-modal"
      open={props.open}
      title={t('llm.导出全书')}
      footer={null}
      width={560}
      destroyOnHidden
      onCancel={props.onClose}
      getContainer={getYunaRootPopupContainer}
    >
      <Field>
        <span>{t('llm.格式')}</span>
        <Select
          value={format}
          options={[
            { value: 'markdown', label: t('llm.Markdown（.md，带章节 / 场景标题）') },
            { value: 'text', label: t('llm.纯文本（.txt）') },
          ]}
          onChange={(value: 'markdown' | 'text') => setFormat(value)}
        />
      </Field>
      <Row>
        <Button onClick={props.onClose}>{t('llm.关闭对话框')}</Button>
        <Button type="primary" loading={busy} disabled={busy} onClick={() => void run()}>
          {t('llm.导出')}
        </Button>
      </Row>
      {result ? (
        <Result>
          {t('llm.已导出 {{p0}} 字到：{{p1}}', {
            p0: result.words.toLocaleString('en-US'),
            p1: result.path,
          })}
        </Result>
      ) : null}
      {error ? <ErrorText>{error}</ErrorText> : null}
    </Modal>
  );
}
