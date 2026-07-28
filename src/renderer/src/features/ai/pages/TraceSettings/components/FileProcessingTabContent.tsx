// info 文件处理器 Tab 内容（从 FileProcessor 页面迁移，去除页面头部，适应 Tab 布局）
import React from 'react';
import styled from 'styled-components';
import { CheckCircleOutlined } from '@ant-design/icons';
import { Color } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';
import { FontWeight } from '../../../../../styles/FontWeight';
import { useFileProcessor } from '../../FileProcessor/hooks/useFileProcessor';
import { FeatureFilter } from '../../FileProcessor/components/FeatureFilter';
import { ProcessorCapabilityTag } from '../../FileProcessor/components/ProcessorCapabilityTag';
import { ProcessorAvatar } from '../../FileProcessor/components/ProcessorAvatar';
import { ProcessorPanel } from '../../FileProcessor/components/ProcessorPanel';

const ContentLayout = styled.div`
  display: flex;
  flex: 1;
  overflow: hidden;
  gap: 16px;
  min-height: 0;
  height: 100%;
`;

const Sidebar = styled.div`
  width: 280px;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
  overflow-y: auto;
`;

const SidebarItem = styled.div<{ $selected: boolean; $isDefault: boolean }>`
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 16px;
  border-radius: 10px;
  cursor: pointer;
  border: 1px solid ${(props) => {
    if (props.$isDefault) return Color.Success;
    if (props.$selected) return Color.Primary;
    return Color.BorderColorTwo;
  }};
  background: ${(props) =>
    props.$selected ? Color.BackgroundSecondary : 'transparent'};
  transition: all 0.2s ease;
  position: relative;

  &:hover {
    background: ${Color.BackgroundSecondary};
    border-color: ${Color.Primary};
  }
`;

const SidebarItemInfo = styled.div`
  flex: 1;
  overflow: hidden;
`;

const SidebarItemName = styled.div`
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.Medium};
  color: ${Color.TextColor};
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
`;

const SidebarItemTags = styled.div`
  display: flex;
  gap: 4px;
  margin-top: 4px;
`;

const DefaultDot = styled.div`
  position: absolute;
  top: -1px;
  right: 8px;
  font-size: 10px;
  color: ${Color.Success};
`;

const DetailPanel = styled.div`
  flex: 1;
  border: 1px solid ${Color.BorderColorTwo};
  border-radius: 12px;
  overflow: hidden;
  background: ${Color.BackgroundSecondary};
`;

const EmptyDetail = styled.div`
  display: flex;
  align-items: center;
  justify-content: center;
  height: 100%;
  color: ${Color.TextSecondary};
  font-size: ${FontSize.Medium};
`;

/** 文件处理器 Tab 内容组件 */
export const FileProcessingTabContent: React.FC = () => {
  const {
    defaultProcessor,
    activeFeature,
    selectedProcessor,
    selectedProcessorId,
    filteredProcessors,
    availabilities,
    overrides,
    saveApiKeys,
    saveCapabilityOverride,
    saveOptions,
    handleSetDefault,
    handleSelectProcessor,
    handleFeatureChange,
  } = useFileProcessor();

  return (
    <ContentLayout>
      <Sidebar>
        <FeatureFilter value={activeFeature} onChange={handleFeatureChange} />

        {filteredProcessors
          .filter(processor => availabilities[processor.id] !== false)
          .map((processor) => {
          const isDefault = defaultProcessor === processor.id;
          const isSelected = selectedProcessorId === processor.id;
          const features = processor.capabilities.map((c) => c.feature);
          const available = availabilities[processor.id] ?? false;

          return (
            <SidebarItem
              key={processor.id}
              $selected={isSelected}
              $isDefault={isDefault}
              onClick={() => handleSelectProcessor(processor.id)}
            >
              <ProcessorAvatar
                icon={
                  processor.id === 'tesseract'
                    ? '📖'
                    : processor.id === 'system'
                      ? '⚙️'
                      : processor.id === 'paddleocr'
                        ? '🔤'
                        : processor.id === 'local-paddleocr'
                          ? '💻'
                          : processor.id === 'ovocr'
                            ? '🧠'
                            : processor.id === 'mineru'
                              ? '📄'
                              : processor.id === 'open-mineru'
                                ? '📄'
                                : processor.id === 'doc2x'
                                  ? '📝'
                                  : processor.id === 'mistral'
                                    ? '🔮'
                                    : '🔓'
                }
                size={36}
                available={available}
              />
              <SidebarItemInfo>
                <SidebarItemName>{processor.displayName}</SidebarItemName>
                <SidebarItemTags>
                  {features.map((feature) => (
                    <ProcessorCapabilityTag key={feature} feature={feature} />
                  ))}
                </SidebarItemTags>
              </SidebarItemInfo>
              {isDefault && (
                <DefaultDot>
                  <CheckCircleOutlined />
                </DefaultDot>
              )}
            </SidebarItem>
          );
        })}
      </Sidebar>

      <DetailPanel>
        {selectedProcessor ? (
          <ProcessorPanel
            processor={selectedProcessor}
            isDefault={defaultProcessor === selectedProcessor.id}
            available={availabilities[selectedProcessor.id] ?? false}
            overrides={overrides[selectedProcessor.id] ?? undefined}
            onSetDefault={handleSetDefault}
            onSaveApiKeys={saveApiKeys}
            onSaveCapabilityOverride={saveCapabilityOverride}
            onSaveLanguages={async (id, langs) => {
              await saveOptions(id, { langs });
            }}
          />
        ) : (
          <EmptyDetail>请选择一个处理器查看详情</EmptyDetail>
        )}
      </DetailPanel>
    </ContentLayout>
  );
};