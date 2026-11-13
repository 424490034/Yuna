import React, { useCallback, useEffect, useMemo, useState } from 'react';
import styled from 'styled-components';
import type { TaskStatus } from '../../../../../../apis/aria2/query';
import { useChangeTaskTrackers } from '../../../../../../apis/aria2/query';
import { useMessage } from '../../../../../../hooks/useMessage';
import { DownloaderButton } from '../../../../components/ui/Button';
import { DownloaderTextarea } from '../../../../components/ui/Form';
import { DownloaderTheme } from '../../../../styles/tokens';

/** 列表 */
const List = styled.div`
  display: flex;
  flex-direction: column;
  max-height: 240px;
  overflow: auto;
  border: 1px solid var(--dl-border);
  border-radius: 6px;
`;

/** 行 */
const Row = styled.div`
  display: grid;
  grid-template-columns: 64px minmax(0, 1fr);
  gap: 8px;
  padding: 6px 10px;
  border-bottom: 1px solid color-mix(in srgb, var(--dl-border) 40%, transparent);
  font-size: ${DownloaderTheme.fontSize.small};

  &:last-child {
    border-bottom: none;
  }
`;

/** 层级 */
const Tier = styled.span`
  color: var(--dl-muted-foreground);
`;

/** 地址 */
const Url = styled.span`
  min-width: 0;
  overflow-wrap: anywhere;
`;

/** 空态 */
const Empty = styled.div`
  padding: 12px;
  text-align: center;
  font-size: ${DownloaderTheme.fontSize.body};
  color: var(--dl-muted-foreground);
`;

/** 操作栏 */
const Actions = styled.div`
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 8px;
`;

/** Tracker 页属性 */
export interface TrackersTabProps {
  /** 任务状态 */
  status?: TaskStatus;
}

/**
 * 任务 Tracker 页
 * 支持查看与编辑每任务 Tracker
 * @param props Tracker 页属性
 * @returns Tracker 页元素
 */
export const TrackersTab: React.FC<TrackersTabProps> = ({
  status,
}: TrackersTabProps) => {
  const message = useMessage();
  const [, changeTrackers] = useChangeTaskTrackers();
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [text, setText] = useState('');

  // 展开 Tier 列表
  const trackers = useMemo(() => {
    const announceList = status?.bittorrent?.announceList ?? [];
    return announceList.flatMap((tier, tierIndex) =>
      tier.map((url) => ({ url, tierIndex })),
    );
  }, [status?.bittorrent?.announceList]);

  // 非编辑状态同步文本
  useEffect(() => {
    if (!editing) {
      setText(trackers.map((tracker) => tracker.url).join('\n'));
    }
  }, [editing, trackers]);

  // 保存 Tracker
  const handleSave = useCallback(async () => {
    if (!status?.gid) {
      return;
    }
    const list = text
      .split(/\r?\n/g)
      .map((item) => item.trim())
      .filter(Boolean);
    setSaving(true);
    try {
      await changeTrackers({ data: { gid: status.gid, trackers: list } });
      message.success('Tracker 已保存');
      setEditing(false);
    } catch (err) {
      message.error((err as Error).message || '保存 Tracker 失败');
    } finally {
      setSaving(false);
    }
  }, [changeTrackers, message, status?.gid, text]);

  if (editing) {
    return (
      <>
        <DownloaderTextarea
          rows={8}
          value={text}
          placeholder="每行一个 Tracker URL"
          onChange={(event) => setText(event.target.value)}
        />
        <Actions>
          <DownloaderButton
            size="xs"
            variant="outline"
            onClick={() => setEditing(false)}
          >
            取消
          </DownloaderButton>
          <DownloaderButton
            size="xs"
            variant="primary"
            loading={saving}
            onClick={handleSave}
          >
            保存
          </DownloaderButton>
        </Actions>
      </>
    );
  }

  return (
    <>
      {trackers.length === 0 ? (
        <Empty>暂无 Tracker 信息</Empty>
      ) : (
        <List>
          {trackers.map((tracker) => (
            <Row key={`${tracker.tierIndex}-${tracker.url}`}>
              <Tier>Tier {tracker.tierIndex + 1}</Tier>
              <Url>{tracker.url}</Url>
            </Row>
          ))}
        </List>
      )}
      {status?.gid ? (
        <Actions>
          <DownloaderButton
            size="xs"
            variant="outline"
            onClick={() => setEditing(true)}
          >
            编辑 Tracker
          </DownloaderButton>
        </Actions>
      ) : null}
    </>
  );
};
