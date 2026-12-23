/**
 * read 结果警告行列表：按头部/尾部放置，无行时完全不渲染占位。
 */

import type { ReadNoteLine, ReadNotePlacement } from '../../utils/readResultNotes';

/** 警告行列表属性 */
interface Props {
  /** 全部警告行 */
  notes: readonly ReadNoteLine[];
  /** 仅渲染该放置位置的行 */
  placement: ReadNotePlacement;
}

/** 渲染指定位置的 read 警告行 */
export function ReadNoteList({ notes, placement }: Props) {
  // info 仅取当前放置位置的行，空集合直接不占位
  const visible = notes.filter((note) => note.placement === placement);
  if (visible.length === 0) {
    return null;
  }
  return (
    <div className={`ref-tool-card-notes ref-tool-card-notes--${placement}`}>
      {visible.map((note) => (
        <div key={note.key} className="ref-tool-card-note" title={note.text}>
          {note.text}
        </div>
      ))}
    </div>
  );
}
