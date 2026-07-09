import React, { useCallback, useMemo } from 'react';
import { Delete, PlayOne } from '@icon-park/react';
import { IconPack } from '../../../../../../../../../components/Icon';
import type { RecordingHistoryRowProps } from '../types';

/* 格式化录音时长 */
const formatDuration = (duration: number) => {
  const minutes = Math.floor(duration / 60);
  const seconds = duration % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
};

export const RecordingHistoryRow: React.FC<RecordingHistoryRowProps> = ({
  item,
  onPlay,
  onDelete,
}) => {
  /* 录音时长文本 */
  const durationText = useMemo(() => formatDuration(item.duration), [item.duration]);

  /* 播放录音 */
  const handlePlay = useCallback(() => {
    onPlay(item);
  }, [item, onPlay]);

  /* 删除录音 */
  const handleDelete = useCallback(() => {
    onDelete(item.id);
  }, [item.id, onDelete]);

  return (
    <div className="flex items-center justify-between gap-3 rounded-xl bg-white/10 px-3 py-2 hover:bg-white/20 transition-colors">
      <div className="min-w-0 flex-1">
        <div
          className="truncate text-sm font-medium"
          style={{ color: 'var(--theme-text-primary)' }}
        >
          {item.title}
        </div>
        <div
          className="mt-0.5 text-xs"
          style={{ color: 'var(--theme-text-secondary)' }}
        >
          {durationText} · {item.fileName}
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={handlePlay}
          className="flex h-8 w-8 items-center justify-center rounded-full bg-white/10 hover:bg-white/20 transition-colors"
          title="播放录音"
        >
          <IconPack Comp={PlayOne} size={14} color="var(--theme-text-primary)" />
        </button>
        <button
          type="button"
          onClick={handleDelete}
          className="flex h-8 w-8 items-center justify-center rounded-full bg-white/10 hover:bg-red-500/80 transition-colors"
          title="删除录音"
        >
          <IconPack Comp={Delete} size={14} color="var(--theme-text-primary)" />
        </button>
      </div>
    </div>
  );
};
