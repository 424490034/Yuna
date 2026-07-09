import React from 'react';
import styled from 'styled-components';
import { KnowledgeHeader } from './components/KnowledgeHeader';
import { KnowledgeListCard } from './components/KnowledgeListCard';
import { KnowledgeOperateModal } from './components/KnowledgeOperateModal';
import { KnowledgeDetailPanel } from './components/KnowledgeDetailPanel';
import {
  KnowledgeBaseStoreProvider,
  useKnowledgeBaseStoreContext,
} from './providers/useKnowledgeBaseStore';
import { Color } from '../../../../styles/Color';

// info 知识库内部内容组件，确保在 Provider 内部访问 store
const KnowledgeBaseInner = React.memo(() => {
  const { detailBaseId, detailPanelOpen, onCloseDetail } =
    useKnowledgeBaseStoreContext();

  return (
    <>
      <KnowledgeHeader />
      <KnowledgeListCard />
      <KnowledgeOperateModal />
      {/* info 知识库详情面板 */}
      {detailBaseId !== undefined && (
        <KnowledgeDetailPanel
          baseId={detailBaseId}
          open={detailPanelOpen}
          onClose={onCloseDetail}
        />
      )}
    </>
  );
});

// info 设置 displayName 满足 react/display-name 规则
KnowledgeBaseInner.displayName = 'KnowledgeBaseInner';

export const KnowledgeBase = () => {
  return (
    <Wrapper>
      <KnowledgeBaseStoreProvider>
        <KnowledgeBaseInner />
      </KnowledgeBaseStoreProvider>
    </Wrapper>
  );
};

const Wrapper = styled.div`
  width: 100%;
  height: 100%;
  position: relative;
  z-index: 5;
  display: flex;
  flex-direction: column;
  background: linear-gradient(
    135deg,
    ${Color.Background} 0%,
    rgba(255, 255, 255, 0.4) 100%
  );
  backdrop-filter: blur(20px);
`;
