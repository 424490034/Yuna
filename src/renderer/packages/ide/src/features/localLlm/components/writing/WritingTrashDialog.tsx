/**
 * 写作回收站窗口：列出已删除的写作项目，可恢复或彻底删除。
 */
import { useCallback, useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import { Button, Modal, Popconfirm } from 'antd';
import styled from 'styled-components';
import type { WritingTrashItem } from '../../../../../../../../shared/localLlm/writing';
import { localLlmTheme as theme } from '../../theme/localLlmTheme';
import { localLlmApi } from '../../apis/localLlmApi';
import { getYunaRootPopupContainer } from '../../../../../../agent-chat/src/utils/yunaPopupContainer';
import { useLocalLlmT } from '../../i18n/useLocalLlmT';

// 列表
const List = styled.div`
  display: flex;
  flex-direction: column;
  gap: 6px;
  max-height: 320px;
  overflow-y: auto;
`;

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

// 标题
const Title = styled.div`
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

// 提示
const Hint = styled.div`
  color: ${theme.textMuted};
  font-size: var(--void-font-size-xs);
`;

// 回收站窗口属性
interface WritingTrashDialogProps {
  open: boolean;
  onClose: () => void;
  // 恢复成功后回调
  onRestored: () => void;
}

// 格式化时间
function formatTime(value: number): string {
  const date = new Date(value);
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

// 写作回收站窗口
export function WritingTrashDialog(props: WritingTrashDialogProps): ReactElement {
  // 翻译函数
  const t = useLocalLlmT();
  // 回收站条目
  const [items, setItems] = useState<WritingTrashItem[]>([]);
  // 忙碌
  const [busy, setBusy] = useState(false);
  // 已加载
  const [loaded, setLoaded] = useState(false);

  // 读取回收站
  const refresh = useCallback(async () => {
    try {
      setItems(await localLlmApi.writingTrashList());
    } catch {
      setItems([]);
    } finally {
      setLoaded(true);
    }
  }, []);

  // 打开时读取
  useEffect(() => {
    if (!props.open) return;
    setLoaded(false);
    void refresh();
  }, [props.open, refresh]);

  // 恢复项目
  const restore = useCallback(
    async (item: WritingTrashItem) => {
      if (busy) return;
      setBusy(true);
      try {
        await localLlmApi.writingTrashRestore(item.id);
        props.onRestored();
        await refresh();
      } finally {
        setBusy(false);
      }
    },
    [busy, props, refresh],
  );

  // 彻底删除
  const purge = useCallback(
    async (item: WritingTrashItem) => {
      if (busy) return;
      setBusy(true);
      try {
        await localLlmApi.writingTrashPurge(item.id);
        await refresh();
      } finally {
        setBusy(false);
      }
    },
    [busy, refresh],
  );

  return (
    <Modal
      rootClassName="local-llm-modal"
      open={props.open}
      title={t('llm.回收站')}
      footer={null}
      width={640}
      destroyOnHidden
      onCancel={props.onClose}
      getContainer={getYunaRootPopupContainer}
    >
      {!loaded ? (
        <Hint>{t('llm.正在读取…')}</Hint>
      ) : items.length === 0 ? (
        <Hint>{t('llm.回收站是空的。')}</Hint>
      ) : (
        <List>
          {items.map((item) => (
            <Row key={item.id}>
              <Title>
                {item.title} · {t('llm.删除于 {{p0}}', { p0: formatTime(item.deletedAt) })}
              </Title>
              <Button size="small" loading={busy} disabled={busy} onClick={() => void restore(item)}>
                {t('llm.恢复')}
              </Button>
              <Popconfirm
                title={t('llm.彻底删除这个项目？')}
                description={t('llm.删除后无法恢复。')}
                okText={t('llm.彻底删除')}
                cancelText={t('llm.取消')}
                onConfirm={() => void purge(item)}
              >
                <Button size="small" danger loading={busy} disabled={busy}>
                  {t('llm.彻底删除')}
                </Button>
              </Popconfirm>
            </Row>
          ))}
        </List>
      )}
    </Modal>
  );
}
