import React, { useCallback, useState } from 'react';
import styled from 'styled-components';
import { Button, Empty } from 'antd';
import { PlusOutlined, BookOutlined, FileTextOutlined, MessageOutlined } from '@ant-design/icons';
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
import { FontSize } from '../../../../styles/FontSize';
import { FontWeight } from '../../../../styles/FontWeight';

// info 知识库内部内容组件，确保在 Provider 内部访问 store
const KnowledgeBaseInner = React.memo(() => {
  const {
    detailBaseId,
    detailPanelOpen,
    onCloseDetail,
    selectedGroupId,
    onSelectGroup,
    total,
    loading,
    list,
    onUpdateModalOpen,
    onUpdateEditingItem,
  } = useKnowledgeBaseStoreContext();

  // info 向量模型管理抽屉状态
  const [vectorModelManagerOpen, setVectorModelManagerOpen] = useState(false);

  const handleOpenVectorModelManager = useCallback(() => {
    setVectorModelManagerOpen(true);
  }, []);

  const handleCloseVectorModelManager = useCallback(() => {
    setVectorModelManagerOpen(false);
  }, []);

  // info 打开新建知识库弹窗
  const handleCreateKnowledgeBase = useCallback(() => {
    onUpdateEditingItem(undefined);
    onUpdateModalOpen(true);
  }, [onUpdateEditingItem, onUpdateModalOpen]);

  // info 渲染内容区域，根据数据状态展示不同视图
  const renderContent = () => {
    // 无知识库时：显示完整引导页
    if (!loading && total === 0) {
      return <KnowledgeBaseEmptyGuide onCreate={handleCreateKnowledgeBase} />;
    }

    // 有知识库但搜索/筛选结果为空时：显示简洁提示
    if (!loading && total > 0 && list.length === 0) {
      return <KnowledgeBaseEmptySearch onCreate={handleCreateKnowledgeBase} />;
    }

    return (
      <RightContent>
        <KnowledgeHeader onOpenVectorModelManager={handleOpenVectorModelManager} />
        <KnowledgeListCard />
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
    );
  };

  return (
    <Layout>
      {/* info 左侧分组导航 */}
      <GroupNav
        selectedGroupId={selectedGroupId}
        onSelectGroup={onSelectGroup}
        totalKnowledgeCount={total}
      />
      {renderContent()}
      {/* info 新建/编辑知识库弹窗置于 Layout 层级，保证空状态与列表状态下均能挂载 */}
      <KnowledgeOperateModal />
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

// info 无知识库时的完整引导页组件
const KnowledgeBaseEmptyGuide = ({ onCreate }: { onCreate: () => void }) => {
  return (
    <EmptyGuideContainer>
      <EmptyGuideInner>
        {/* 引导页头部区域 */}
        <GuideHeader>
          <GuideIcon>
            <BookOutlined />
          </GuideIcon>
          <GuideTitle>开始使用知识库</GuideTitle>
          <GuideDescription>
            知识库是 AI 助手的专属知识来源，将您的文档、网页、笔记等资料接入知识库后，
            AI 助手可以在对话中精准检索并引用这些内容，提供更准确、更有价值的回答。
          </GuideDescription>
        </GuideHeader>

        {/* 创建知识库入口按钮 */}
        <CreateButtonWrapper>
          <Button
            type="primary"
            size="large"
            icon={<PlusOutlined />}
            shape="round"
            onClick={onCreate}
          >
            新建知识库
          </Button>
        </CreateButtonWrapper>

        {/* 使用引导步骤 */}
        <GuideSteps>
          <StepTitle>快速上手</StepTitle>
          <StepsRow>
            <StepCard>
              <StepNumber>1</StepNumber>
              <StepIconWrapper>
                <PlusOutlined />
              </StepIconWrapper>
              <StepCardTitle>创建知识库</StepCardTitle>
              <StepCardDesc>
                设置知识库名称、根目录和 RAG 配置，指定文档分块策略和搜索参数
              </StepCardDesc>
            </StepCard>
            <StepCard>
              <StepNumber>2</StepNumber>
              <StepIconWrapper>
                <FileTextOutlined />
              </StepIconWrapper>
              <StepCardTitle>添加知识项</StepCardTitle>
              <StepCardDesc>
                通过拖拽文件、添加 URL 网页或编写文本笔记，将资料导入知识库中
              </StepCardDesc>
            </StepCard>
            <StepCard>
              <StepNumber>3</StepNumber>
              <StepIconWrapper>
                <MessageOutlined />
              </StepIconWrapper>
              <StepCardTitle>在对话中使用</StepCardTitle>
              <StepCardDesc>
                在 AI 对话中选中知识库，即可让 AI 助手基于您的知识内容进行智能问答
              </StepCardDesc>
            </StepCard>
          </StepsRow>
        </GuideSteps>
      </EmptyGuideInner>
    </EmptyGuideContainer>
  );
};

// info 搜索/筛选结果为空时的简洁提示组件
const KnowledgeBaseEmptySearch = ({ onCreate }: { onCreate: () => void }) => {
  return (
    <EmptySearchContainer>
      <Empty
        image={Empty.PRESENTED_IMAGE_SIMPLE}
        description={
          <EmptySearchContent>
            <EmptySearchTitle>暂无匹配的知识库</EmptySearchTitle>
            <EmptySearchDesc>当前筛选条件下没有找到知识库，您可以新建一个</EmptySearchDesc>
          </EmptySearchContent>
        }
      >
        <Button
          type="primary"
          icon={<PlusOutlined />}
          shape="round"
          onClick={onCreate}
        >
          新建知识库
        </Button>
      </Empty>
    </EmptySearchContainer>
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

// 无知识库引导页样式
const EmptyGuideContainer = styled.div`
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  overflow-y: auto;
  padding: 48px 32px;
`;

const EmptyGuideInner = styled.div`
  max-width: 720px;
  width: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
`;

const GuideHeader = styled.div`
  text-align: center;
  margin-bottom: 32px;
`;

const GuideIcon = styled.div`
  font-size: 56px;
  color: ${Color.Primary};
  margin-bottom: 16px;
  opacity: 0.8;
`;

const GuideTitle = styled.h1`
  font-size: ${FontSize.XXXXXLarge};
  font-weight: ${FontWeight.Bold};
  color: ${Color.TextColor};
  margin: 0 0 16px;
  letter-spacing: -0.5px;
`;

const GuideDescription = styled.p`
  font-size: ${FontSize.Large};
  color: ${Color.TextSecondary};
  line-height: 1.8;
  margin: 0;
  max-width: 560px;
`;

const CreateButtonWrapper = styled.div`
  margin-bottom: 48px;
`;

const GuideSteps = styled.div`
  width: 100%;
`;

const StepTitle = styled.h2`
  font-size: ${FontSize.XXLarge};
  font-weight: ${FontWeight.SemiBold};
  color: ${Color.TextColor};
  margin: 0 0 24px;
  text-align: center;
`;

const StepsRow = styled.div`
  display: flex;
  gap: 20px;

  @media (max-width: 768px) {
    flex-direction: column;
  }
`;

const StepCard = styled.div`
  flex: 1;
  background: rgba(255, 255, 255, 0.6);
  backdrop-filter: blur(20px);
  border-radius: 16px;
  padding: 28px 24px;
  text-align: center;
  box-shadow: 0 4px 24px rgba(0, 0, 0, 0.04);
  border: 1px solid rgba(255, 255, 255, 0.4);
  position: relative;
  transition:
    transform 0.3s cubic-bezier(0.25, 0.1, 0.25, 1),
    box-shadow 0.3s cubic-bezier(0.25, 0.1, 0.25, 1);

  &:hover {
    transform: translateY(-4px);
    box-shadow: 0 12px 32px rgba(0, 0, 0, 0.08);
  }
`;

const StepNumber = styled.div`
  position: absolute;
  top: 12px;
  left: 12px;
  width: 24px;
  height: 24px;
  border-radius: 50%;
  background: ${Color.Primary};
  color: ${Color.TextOnPrimary};
  font-size: ${FontSize.Small};
  font-weight: ${FontWeight.Bold};
  display: flex;
  align-items: center;
  justify-content: center;
`;

const StepIconWrapper = styled.div`
  font-size: 32px;
  color: ${Color.Primary};
  margin-bottom: 12px;
`;

const StepCardTitle = styled.h3`
  font-size: ${FontSize.XLarge};
  font-weight: ${FontWeight.SemiBold};
  color: ${Color.TextColor};
  margin: 0 0 8px;
`;

const StepCardDesc = styled.p`
  font-size: ${FontSize.Medium};
  color: ${Color.TextSecondary};
  line-height: 1.6;
  margin: 0;
`;

// 搜索/筛选为空提示样式
const EmptySearchContainer = styled.div`
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
`;

const EmptySearchContent = styled.div`
  text-align: center;
`;

const EmptySearchTitle = styled.div`
  font-size: ${FontSize.Large};
  color: ${Color.TextColor};
  font-weight: ${FontWeight.Medium};
  margin-bottom: 8px;
`;

const EmptySearchDesc = styled.div`
  font-size: ${FontSize.Medium};
  color: ${Color.TextSecondary};
`;