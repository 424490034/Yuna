import React, { useCallback, useState } from 'react';
import styled from 'styled-components';
import { GroupNav } from './components/GroupNav';
import { KnowledgeHeader } from './components/KnowledgeHeader';
import { KnowledgeListCard } from './components/KnowledgeListCard';
import { KnowledgeOperateModal } from './components/KnowledgeOperateModal';
import { KnowledgeDetailPanel } from './components/KnowledgeDetailPanel';
import { VectorModelManager } from './components/VectorModelManager';
import {
  KnowledgeBaseStoreProvider,
  useKnowledgeBaseStoreContext,
} from './providers/useKnowledgeBaseStore';
import { Color } from '../../../../styles/Color';

// info 知识库内部内容组件，确保在 Provider 内部访问 store
const KnowledgeBaseInner = React.memo(() => {
  const { detailBaseId, detailPanelOpen, onCloseDetail, selectedGroupId, onSelectGroup, total } =
    useKnowledgeBaseStoreContext();

  // info 向量模型管理抽屉状态
  const [vectorModelManagerOpen, setVectorModelManagerOpen] = useState(false);

  const handleOpenVectorModelManager = useCallback(() => {
    setVectorModelManagerOpen(true);
  }, []);

  const handleCloseVectorModelManager = useCallback(() => {
    setVectorModelManagerOpen(false);
  }, []);

  return (
    <Layout>
      {/* info 左侧分组导航 */}
      <GroupNav
        selectedGroupId={selectedGroupId}
        onSelectGroup={onSelectGroup}
        totalKnowledgeCount={total}
      />
      {/* info 右侧内容区域 */}
      <RightContent>
        <KnowledgeHeader onOpenVectorModelManager={handleOpenVectorModelManager} />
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
        {/* info 向量模型管理抽屉 */}
        <VectorModelManager
          open={vectorModelManagerOpen}
          onClose={handleCloseVectorModelManager}
        />
      </RightContent>
    </Layout>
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

const Layout = styled.div`
  display: flex;
  flex: 1;
  overflow: hidden;
`;

const RightContent = styled.div`
  flex: 1;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  min-width: 0;
`;