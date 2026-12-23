// info 编码 CLI 设置面板折叠项（面板头 + 懒挂载展开体）
// info 面板头只订阅本工具忙态/版本切片，其他工具或全局刷新不触发本项重渲染
import { memo, useCallback, useMemo } from 'react';
import { StarFilled, StarOutlined } from '@ant-design/icons';
import { useI18n } from '../../../i18n';
import type { TFunction } from '../../../i18n/types';
import type { CliToolOption } from '../../../hooks/codeCli/types';
import type { VersionStatus } from '../../../hooks/codeCli/types';
import {
  useCodeCliToolBusy,
  useCodeCliToolStatus,
} from '../../../hooks/codeCli/store/codeCliStoreHooks';
import type { CodeCliToolBusySlice } from '../../../hooks/codeCli/store/codeCliStoreTypes';
import { useToolPanelViewModel } from '../../../hooks/codeCli/useToolPanelViewModel';
import { CodeCliToolPanelBody } from './CodeCliToolPanelBody';
import { AccordionHeadRow, PinToggle } from './settingsCodeCliPanel.styles';

// info 折叠项 Props
interface ToolAccordionItemProps {
  // info 工具选项（id / label / 图标）
  tool: CliToolOption;
  // info 弹窗挂载容器
  containerEl: HTMLElement | null;
  // info 是否展开
  expanded: boolean;
  // info 是否已挂载过展开体
  mounted: boolean;
  // info 展开/收起回调
  onToggle: (toolId: string, open: boolean) => void;
  // info 是否已固定
  pinned: boolean;
  // info 切换固定
  onTogglePin: (toolId: string) => void;
}

// info 解析面板头状态标签
function resolveStatusLabel(
  busy: CodeCliToolBusySlice,
  status: VersionStatus | undefined,
  t: TFunction,
): string {
  // info 安装/升级忙态优先
  if (busy.installing) return t('settings.codeCli.status.installing');
  if (busy.upgrading) return t('settings.codeCli.status.upgrading');
  // info 未收录/未安装
  if (!status?.installed) return t('settings.codeCli.status.notInstalled');
  // info 可升级 / 已安装
  if (status.canUpgrade) return t('settings.codeCli.status.canUpgrade');
  return t('settings.codeCli.status.installed');
}

/** 编码 CLI 设置面板折叠项组件 */
export const ToolAccordionItem = memo(function ToolAccordionItem(props: ToolAccordionItemProps) {
  const { tool, containerEl, expanded, mounted, onToggle, pinned, onTogglePin } = props;
  // info i18n
  const { t } = useI18n();
  // info 本工具忙态与版本状态（独立切片订阅）
  const busy = useCodeCliToolBusy(tool.value);
  const status = useCodeCliToolStatus(tool.value);
  // info 展开体容器 id
  const bodyId = useMemo(
    () => `codecli-tool-body-${tool.value.replace(/[^A-Za-z0-9_-]/g, '-')}`,
    [tool.value],
  );
  // info 展开/收起
  const handleToggle = useCallback(() => {
    onToggle(tool.value, !expanded);
  }, [onToggle, tool.value, expanded]);
  // info 固定开关
  const handleTogglePin = useCallback(() => {
    onTogglePin(tool.value);
  }, [onTogglePin, tool.value]);

  return (
    <li className="ref-settings-provider-shell">
      <div className={`ref-settings-provider-details ${expanded ? 'is-open' : ''}`}>
        <AccordionHeadRow>
          <button
            type="button"
            className="ref-settings-provider-summary"
            aria-expanded={expanded}
            aria-controls={bodyId}
            onClick={handleToggle}
          >
            <span className="ref-settings-provider-summary-chev" aria-hidden />
            <span className="ref-settings-codecli-tool-icon" aria-hidden>
              <tool.icon />
            </span>
            <span className="ref-settings-provider-summary-text">{tool.label}</span>
            <span className="ref-settings-provider-summary-tag">
              {resolveStatusLabel(busy, status, t)}
            </span>
          </button>
          <PinToggle
            type="button"
            $active={pinned}
            aria-label={t(pinned ? 'settings.codeCli.pin.unpin' : 'settings.codeCli.pin.pin')}
            aria-pressed={pinned}
            onClick={handleTogglePin}
          >
            {pinned ? <StarFilled /> : <StarOutlined />}
          </PinToggle>
        </AccordionHeadRow>
        <div id={bodyId} className="ref-settings-provider-collapse" aria-hidden={!expanded}>
          <div className="ref-settings-provider-collapse-inner">
            {mounted ? (
              <CodeCliToolPanelMount toolId={tool.value} containerEl={containerEl} />
            ) : null}
          </div>
        </div>
      </div>
    </li>
  );
});

// info 懒挂载展开体容器 Props
interface CodeCliToolPanelMountProps {
  // info 目标工具 id
  toolId: string;
  // info 弹窗挂载容器
  containerEl: HTMLElement | null;
}

/** 懒挂载展开体容器（挂载时创建每工具视图模型） */
function CodeCliToolPanelMount({ toolId, containerEl }: CodeCliToolPanelMountProps) {
  // info 弹窗容器获取函数
  const getContainer = useCallback(() => containerEl, [containerEl]);
  // info 每工具视图模型
  const vm = useToolPanelViewModel(toolId, { getContainer });
  return <CodeCliToolPanelBody vm={vm} containerEl={containerEl} />;
}
