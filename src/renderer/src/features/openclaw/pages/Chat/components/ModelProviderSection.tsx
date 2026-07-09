/**
 * ModelProviderSection 组件
 * 按提供商分组展示模型列表
 */
import { memo } from 'react';
import type { ModelCatalogItem } from '../../../stores/chat';
import type { ModelProviderGroup } from '../utils/toolbar-helpers';
import { getModelIconPath } from '../../../lib/model-icons';
import {
  ModelProviderLabel,
  ModelItemButton,
  ModelItemIcon,
  ModelItemName,
  ModelItemProvider,
} from '../ChatToolbarStyles';

/* 模型提供商分组渲染组件 */
export const ModelProviderSection = memo(function ModelProviderSection({
  group,
  activeModelId,
  onSelect,
}: {
  /* 分组数据 */
  group: ModelProviderGroup;
  /* 当前生效的模型 ID */
  activeModelId: string | undefined;
  /* 选择模型回调 */
  onSelect: (modelId: string) => void;
}) {
  /* 当前分组的模型图标路径 */
  const providerIconPath = getModelIconPath(group.provider);

  return (
    <div>
      <ModelProviderLabel>{group.provider}</ModelProviderLabel>
      {group.models.map((model: ModelCatalogItem) => {
        const isActive = model.id === activeModelId;
        const displayName = model.name || model.id.split('/').pop() || model.id;

        return (
          <ModelItemButton
            key={model.id}
            $active={isActive}
            onClick={() => {
              if (!isActive) onSelect(model.id);
            }}
          >
            <ModelItemIcon>
              <img
                src={providerIconPath}
                alt=""
                className="dark:invert"
                style={{ width: 16, height: 16 }}
              />
            </ModelItemIcon>
            <ModelItemName>{displayName}</ModelItemName>
            <ModelItemProvider>{group.provider}</ModelItemProvider>
          </ModelItemButton>
        );
      })}
    </div>
  );
});
