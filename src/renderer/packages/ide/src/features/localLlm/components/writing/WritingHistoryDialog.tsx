/**
 * 写作历史版本窗口：列出当前场景的历史快照，可预览并恢复到某个版本。
 */
import { useCallback, useEffect, useState, useRef } from 'react';
import type { ReactElement } from 'react';
import { Button, Modal } from 'antd';
import styled from 'styled-components';
import type { WritingHistoryItem } from '../../../../../../../../shared/localLlm/writing';
import { localLlmTheme as theme } from '../../theme/localLlmTheme';
import { localLlmApi } from '../../apis/localLlmApi';
import { getYunaRootPopupContainer } from '../../../../../../agent-chat/src/utils/yunaPopupContainer';
import { useLocalLlmT } from '../../i18n/useLocalLlmT';

// 行
const Row = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 10px;
  border: 1px solid ${theme.borderSoft};
  border-radius: var(--void-radius-sm);
  font-size: var(--void-font-size-xs);
  color: ${theme.textPrimary};
`;

// 列表
const List = styled.div`
  display: flex;
  flex-direction: column;
  gap: 6px;
  max-height: 260px;
  overflow-y: auto;
  margin-bottom: 8px;
`;

// 预览
const Preview = styled.pre`
  margin: 0;
  padding: 10px 12px;
  max-height: 220px;
  overflow-y: auto;
  background: ${theme.panel};
  border-radius: var(--void-radius-sm);
  white-space: pre-wrap;
  color: ${theme.textPrimary};
  font-size: var(--void-font-size-xs);
`;

// 提示
const Hint = styled.div`
  color: ${theme.textMuted};
  font-size: var(--void-font-size-xs);
`;

// 历史窗口属性
interface WritingHistoryDialogProps {
  open: boolean;
  onClose: () => void;
  projectId: string;
  sceneId: string | null;
  // 恢复成功后回调（新文本）
  onRestored: (text: string) => void;
}

// 把紧凑时间戳（20261122T101500）转成可读的本地时间
function stampLabel(stamp: string): string {
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})/.exec(stamp);
  if (!m) return stamp;
  const date = new Date(
    Number(m[1]),
    Number(m[2]) - 1,
    Number(m[3]),
    Number(m[4]),
    Number(m[5]),
    Number(m[6]),
  );
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

// 写作历史版本窗口
export function WritingHistoryDialog(props: WritingHistoryDialogProps): ReactElement {
  // 翻译函数
  const t = useLocalLlmT();
  // 快照列表
  const [items, setItems] = useState<WritingHistoryItem[]>([]);
  // 预览内容
  const [preview, setPreview] = useState<string | null>(null);
  // 忙碌
  const [busy, setBusy] = useState(false);

  // 打开时读取快照列表
  useEffect(() => {
    if (!props.open || !props.sceneId) return;
    setPreview(null);
    void localLlmApi
      .writingHistoryList(props.projectId, props.sceneId)
      .then(setItems)
      .catch(() => setItems([]));
  }, [props.open, props.projectId, props.sceneId]);

  // 预览请求序号（只展示最后一次点击的快照，防慢响应乱序覆盖）
  const previewSeqRef = useRef(0);
  // 预览
  const handlePreview = useCallback(
    async (item: WritingHistoryItem) => {
      const seq = ++previewSeqRef.current;
      try {
        const data = await localLlmApi.writingHistoryRead(props.projectId, item.snapshot);
        if (seq === previewSeqRef.current) setPreview(data);
      } catch {
        if (seq === previewSeqRef.current) setPreview(null);
      }
    },
    [props.projectId],
  );

  // 恢复
  const handleRestore = useCallback(
    async (item: WritingHistoryItem) => {
      if (busy || !props.sceneId) return;
      setBusy(true);
      try {
        const text = await localLlmApi.writingHistoryRestore(
          props.projectId,
          props.sceneId,
          item.snapshot,
        );
        props.onRestored(text);
        props.onClose();
      } finally {
        setBusy(false);
      }
    },
    [busy, props],
  );

  return (
    <Modal
      rootClassName="local-llm-modal"
      open={props.open}
      title={t('llm.历史版本')}
      footer={null}
      width={720}
      destroyOnHidden
      onCancel={props.onClose}
      getContainer={getYunaRootPopupContainer}
    >
      <Hint>{t('llm.恢复旧版本时，当前正文会先保存为新的历史快照，不会丢失。')}</Hint>
      {items.length === 0 ? (
        <Hint>{t('llm.这个场景还没有历史版本（保存正文时会自动为旧文本建立快照）。')}</Hint>
      ) : (
        <List>
          {items.map((item) => (
            <Row key={item.stamp}>
              <span title={item.stamp}>
                {t('llm.{{p0}} · {{p1}} 字节', {
                  p0: stampLabel(item.stamp),
                  p1: item.bytes,
                })}
              </span>
              <Button size="small" onClick={() => void handlePreview(item)}>
                {t('llm.预览')}
              </Button>
              <Button size="small" loading={busy} disabled={busy} onClick={() => void handleRestore(item)}>
                {t('llm.恢复')}
              </Button>
            </Row>
          ))}
        </List>
      )}
      {preview !== null ? <Preview>{preview}</Preview> : null}
    </Modal>
  );
}
