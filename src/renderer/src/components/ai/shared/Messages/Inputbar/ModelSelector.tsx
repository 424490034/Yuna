// info ModelSelector — 模型选择器组件
// info 支持 Plan 模式（Space.Compact + 多模型配置 Popover）和默认模式（普通下拉框）
import { useCallback, useMemo, useState, type JSX } from 'react';
import { AntDesignOutlined, UpOutlined } from '@ant-design/icons';
import { Button, Dropdown, Popover, Select, Space } from 'antd';
import type { MenuProps } from 'antd';
import type { ModelInfo } from './types';
import { getModelIconPath } from '../../../../../features/openclaw/lib/model-icons';
import { useAiSharedThemeContext } from '../../providers/AiSharedThemeProvider';
import { Theme } from '../../../../../consts/theme';

// info ModelSelector 组件 Props
export interface ModelSelectorProps {
  // info 可用模型列表
  models?: ModelInfo[];
  // info 当前选中模型 ID
  selectedModelId?: string;
  // info 模型变更回调
  onModelChange?: (modelId: string) => void;
  // info 预构建模型菜单项（带 provider 图标），优先于 models 使用
  menuItems?: NonNullable<MenuProps['items']>;
  // info 运行时模式：'default' = 普通下拉框，'plan' = Space.Compact + 多模型配置
  permissionMode: 'default' | 'plan';
  // info Plan 模式专用 — 计划模型 ID
  planModelId?: string;
  // info Plan 模式专用 — 小模型 ID
  smallModelId?: string;
  // info 计划模型变更回调
  onPlanModelChange?: (modelId: string) => void;
  // info 小模型变更回调
  onSmallModelChange?: (modelId: string) => void;
  // info 下拉框展开状态控制（用于 / 面板「切换模型」命令）
  open?: boolean;
  // info 下拉框展开状态变更回调
  onOpenChange?: (open: boolean) => void;
}

// info 处理菜单项，给 img 图标添加 invert(1) 确保暗色主题可见
function addInvertToMenuIcon(
  item: NonNullable<MenuProps['items']>[number],
  isDark: boolean,
): typeof item {
  if (!item || typeof item !== 'object' || !('icon' in item)) return item;
  const node = item as unknown as Record<string, unknown>;
  const icon = node.icon;
  if (!icon || typeof icon !== 'object') return item;
  const el = icon as Record<string, unknown>;
  if (el.type !== 'img') return item;
  const existingProps = (el.props as unknown as Record<string, unknown>) || {};
  const existingStyle =
    (existingProps.style as unknown as Record<string, unknown>) || {};
  node.icon = {
    ...el,
    props: {
      ...existingProps,
      style: { ...existingStyle, filter: isDark ? 'invert(1)' : 'none' },
    },
  };
  return item;
}

export function ModelSelector(props: ModelSelectorProps): JSX.Element | null {
  const {
    models,
    selectedModelId,
    onModelChange,
    menuItems,
    permissionMode,
    planModelId,
    smallModelId,
    onPlanModelChange,
    onSmallModelChange,
    open,
    onOpenChange,
  } = props;

  // info 获取当前主题（用于图标 invert 滤镜条件判断）
  const { theme } = useAiSharedThemeContext();
  const isDark = theme === Theme.Dark;

  // info Plan 模式多模型配置弹窗展开状态
  const [planModelPopoverOpen, setPlanModelPopoverOpen] = useState(false);

  // info 是否有可用模型
  const hasModels =
    models && models.length > 0 && selectedModelId !== undefined;

  // info 模型下拉菜单项（预构建，带 provider 图标），优先于 models 使用
  const dropdownMenuItems: MenuProps['items'] = useMemo(() => {
    // info 如果传入了预构建菜单项，直接用（含图标，追加 invert 滤镜）
    if (menuItems && menuItems.length > 0) {
      return menuItems.map((item) => addInvertToMenuIcon(item, isDark));
    }

    // info 否则从 models 构建
    return (
      models?.map((m) => {
        const iconPath = getModelIconPath(m.providerId);
        return {
          key: m.id,
          label: <span>{m.name}</span>,
          icon: iconPath ? (
            <img src={iconPath} alt="" style={{ width: 18, height: 18 }} />
          ) : (
            <AntDesignOutlined />
          ),
        };
      }) ?? []
    );
  }, [models, menuItems, isDark]);

  // info 模型选择回调
  const handleModelMenuClick = useCallback<NonNullable<MenuProps['onClick']>>(
    (info) => {
      onModelChange?.(info.key);
      // info Plan 模式切换主模型时，同步重置 planModel/smallModel 为新模型
      if (permissionMode === 'plan') {
        onPlanModelChange?.(info.key);
        onSmallModelChange?.(info.key);
      }
    },
    [onModelChange, permissionMode, onPlanModelChange, onSmallModelChange],
  );

  // info 当前选中模型名称
  const selectedModelLabel = useMemo(
    () => models?.find((m) => m.id === selectedModelId)?.name ?? '选择模型',
    [models, selectedModelId],
  );

  // info 当前选中模型图标
  const selectedModelIcon = useMemo(() => {
    // info 优先从预构建菜单项取图标（已有正确 provider 图标）
    if (menuItems && selectedModelId) {
      const found = menuItems.find(
        (m) =>
          m &&
          typeof m === 'object' &&
          'key' in m &&
          (m as unknown as Record<string, unknown>).key === selectedModelId,
      );
      if (found && typeof found === 'object' && 'icon' in found) {
        const icon = (found as unknown as Record<string, unknown>).icon;
        if (icon) return icon as JSX.Element;
      }
    }
    // info 从 models 的 providerId 构建
    const currentModel = models?.find((m) => m.id === selectedModelId);
    if (!currentModel) return <AntDesignOutlined />;
    const iconPath = getModelIconPath(currentModel.providerId);
    if (iconPath) {
      return (
        <img
          src={iconPath}
          alt=""
          style={{
            width: 18,
            height: 18,
            filter: isDark ? 'invert(1)' : 'none',
          }}
        />
      );
    }
    return <AntDesignOutlined />;
  }, [models, selectedModelId, menuItems, isDark]);

  if (!hasModels) return null;

  // info Plan 模式：Space.Compact + 多模型配置按钮
  if (permissionMode === 'plan') {
    return (
      <Space.Compact>
        <Dropdown
          open={open}
          onOpenChange={onOpenChange}
          menu={{
            selectedKeys: selectedModelId ? [selectedModelId] : [],
            onClick: handleModelMenuClick,
            items: dropdownMenuItems,
            style: { maxHeight: 300, overflow: 'auto' },
          }}
          trigger={['click']}
        >
          <Button type="text" icon={selectedModelIcon}>
            {selectedModelLabel}
          </Button>
        </Dropdown>
        <Popover
          open={planModelPopoverOpen}
          onOpenChange={setPlanModelPopoverOpen}
          trigger="click"
          placement="topRight"
          arrow={false}
          content={
            <div style={{ width: 280, padding: '8px 0' }}>
              <div
                style={{
                  fontWeight: 600,
                  fontSize: 13,
                  color: 'var(--text-primary)',
                  marginBottom: 12,
                  padding: '0 8px',
                }}
              >
                Plan 模式模型配置
              </div>
              <div style={{ marginBottom: 12 }}>
                <div
                  style={{
                    fontSize: 12,
                    color: 'var(--text-secondary)',
                    marginBottom: 4,
                    padding: '0 8px',
                  }}
                >
                  计划模型（Sonnet）
                </div>
                <Select
                  value={planModelId ?? selectedModelId}
                  onChange={(val) => onPlanModelChange?.(val as string)}
                  options={
                    models?.map((m) => ({
                      label: m.name,
                      value: m.id,
                    })) ?? []
                  }
                  style={{ width: '100%' }}
                  size="small"
                  placeholder="默认同主模型"
                />
              </div>
              <div>
                <div
                  style={{
                    fontSize: 12,
                    color: 'var(--text-secondary)',
                    marginBottom: 4,
                    padding: '0 8px',
                  }}
                >
                  小模型（Haiku）
                </div>
                <Select
                  value={smallModelId ?? selectedModelId}
                  onChange={(val) => onSmallModelChange?.(val as string)}
                  options={
                    models?.map((m) => ({
                      label: m.name,
                      value: m.id,
                    })) ?? []
                  }
                  style={{ width: '100%' }}
                  size="small"
                  placeholder="默认同主模型"
                />
              </div>
            </div>
          }
        >
          <Button
            icon={<UpOutlined />}
            type={planModelId || smallModelId ? 'primary' : 'default'}
          />
        </Popover>
      </Space.Compact>
    );
  }

  // info 默认模式：普通下拉框
  return (
    <Dropdown
      open={open}
      onOpenChange={onOpenChange}
      menu={{
        selectedKeys: selectedModelId ? [selectedModelId] : [],
        onClick: handleModelMenuClick,
        items: dropdownMenuItems,
        style: { maxHeight: 300, overflow: 'auto' },
      }}
      trigger={['click']}
    >
      <Button type="text" icon={selectedModelIcon}>
        {selectedModelLabel}
      </Button>
    </Dropdown>
  );
}