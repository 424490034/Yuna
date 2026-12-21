/**
 * 写作历史版本窗口：列出当前场景的历史快照，可预览并恢复到某个版本。
 */
import { useCallback, useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import { Button, Modal } from 'antd';
import styled from 'styled-components';
import type { WritingHistoryItem } from '../../../../../../../../shared/localLlm/writing';
import { localLlmTheme as theme } from '../../theme/localLlmTheme';
import { localLlmApi } from '../../apis/localLlmApi';
import { getYunaRootPopupContainer } from '../../../yuna/utils/yunaPopupContainer';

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

// 写作历史版本窗口
export function WritingHistoryDialog(props: WritingHistoryDialogProps): ReactElement {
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

  // 预览
  const handlePreview = useCallback(
    async (item: WritingHistoryItem) => {
      try {
        setPreview(await localLlmApi.writingHistoryRead(props.projectId, item.snapshot));
      } catch {
        setPreview(null);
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
      open={props.open}
      title="历史版本"
      footer={null}
      width={720}
      destroyOnHidden
      onCancel={props.onClose}
      getContainer={getYunaRootPopupContainer}
    >
      {items.length === 0 ? (
        <Hint>这个场景还没有历史版本（保存正文时会自动为旧文本建立快照）。</Hint>
      ) : (
        <List>
          {items.map((item) => (
            <Row key={item.stamp}>
              <span>
                {item.stamp} · {item.bytes} 字节
              </span>
              <Button size="small" onClick={() => void handlePreview(item)}>
                预览
              </Button>
              <Button size="small" loading={busy} disabled={busy} onClick={() => void handleRestore(item)}>
                恢复
              </Button>
            </Row>
          ))}
        </List>
      )}
      {preview !== null ? <Preview>{preview}</Preview> : null}
    </Modal>
  );
}
