import React from 'react';
import type { RecordingHistoryPanelModel } from '../types';
import { RecordingHistoryRow } from './RecordingHistoryRow';
import styled from 'styled-components';

type RecordingHistoryListProps = {
  history: RecordingHistoryPanelModel;
};

export const RecordingHistoryList: React.FC<RecordingHistoryListProps> = ({
  history,
}) => {
  return (
    <Wrapper className="space-y-2">
      {history.items.length > 0 ? (
        history.items.map((item) => (
          <RecordingHistoryRow
            key={item.id}
            item={item}
            onPlay={history.onPlay}
            onDelete={history.onDelete}
          />
        ))
      ) : (
        <div
          className="rounded-xl bg-white/10 px-4 py-6 text-center text-sm"
          style={{ color: 'var(--theme-text-secondary)' }}
        >
          暂无录音历史
        </div>
      )}
    </Wrapper>
  );
};

const Wrapper = styled.div`
  max-height: 400px;
  overflow-y: auto;
`;
