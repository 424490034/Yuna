// info 编码 CLI 设置面板折叠项（面板头 + 懒挂载展开体；类名复用 ref-settings-provider-* 范式）
// info 展开体挂载时经 useToolPanelViewModel 创建每工具视图模型，收起不卸载（保持已挂载状态）
import { useCallback, useMemo } from 'react';
import { StarFilled, StarOutlined } from '@ant-design/icons';
import { useI18n } from '../../../i18n';
import type { TFunction } from '../../../i18n/types';
import type { CodeCliCore } from '../../../hooks/codeCli/useCodeCliCore';
import { useToolPanelViewModel } from '../../../hooks/codeCli/useToolPanelViewModel';
import type { CliToolOption } from '../../../hooks/codeCli/types';
import { CodeCliToolPanelBody } from './CodeCliToolPanelBody';
import { AccordionHeadRow, PinToggle } from './settingsCodeCliPanel.styles';

// info 折叠项组件 Props
interface ToolAccordionItemProps {
  // info 面板业务核心层（状态标签 + 视图模型数据源）
  core: CodeCliCore;
  // info 当前工具选项（id / label / 图标）
  tool: CliToolOption;
  // info 弹窗挂载容器（面板根元素）
  containerEl: HTMLElement | null;
  // info 当前是否展开
  expanded: boolean;
  // info 是否已挂载过展开体（首次展开后保持）
  mounted: boolean;
  // info 展开/收起回调（透传 open 态给外壳）
  onToggle: (toolId: string, open: boolean) => void;
  // info 是否已固定到快捷区
  pinned: boolean;
  // info 切换固定状态回调
  onTogglePin: (toolId: string) => void;
}

// info 解析面板头状态标签（安装中/升级中/未安装/可升级/已安装）
function resolveStatusLabel(core: CodeCliCore, toolId: string, t: TFunction): string {
  // info 安装/升级忙态优先（操作即时反馈）
  if (core.installingTools.has(toolId)) return t('settings.codeCli.status.installing');
  if (core.upgradingTools.has(toolId)) return t('settings.codeCli.status.upgrading');
  // info 版本状态未收录（如 OpenClaw 不走安装链路）时按未安装展示
  const status = core.statuses[toolId];
  if (!status?.installed) return t('settings.codeCli.status.notInstalled');
  if (status.canUpgrade) return t('settings.codeCli.status.canUpgrade');
  return t('settings.codeCli.status.installed');
}

/** 编码 CLI 设置面板折叠项组件 */
export function ToolAccordionItem({
  core,
  tool,
  containerEl,
  expanded,
  mounted,
  onToggle,
  pinned,
  onTogglePin,
}: ToolAccordionItemProps) {
  // info i18n 翻译函数（面板头状态标签）
  const { t } = useI18n();
  // info 展开体容器 id（aria-controls 关联）
  const bodyId = useMemo(
    () => `codecli-tool-body-${tool.value.replace(/[^A-Za-z0-9_-]/g, '-')}`,
    [tool.value],
  );
  // info 展开/收起点击处理（受控切换，交由外壳记录状态与强刷信号）
  const handleToggle = useCallback(() => {
    onToggle(tool.value, !expanded);
  }, [onToggle, tool.value, expanded]);
  // info 固定开关点击处理（不触发展开/收起）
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
            {/* info 工具品牌图标（@lobehub/icons 单色 SVG，跟随主题文字色） */}
            <span className="ref-settings-codecli-tool-icon" aria-hidden>
              <tool.icon />
            </span>
            <span className="ref-settings-provider-summary-text">{tool.label}</span>
            <span className="ref-settings-provider-summary-tag">
              {resolveStatusLabel(core, tool.value, t)}
            </span>
          </button>
          {/* info 固定到快捷区开关（与摘要按钮并排，避免嵌套按钮） */}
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
              // info 懒挂载展开体（首次展开才创建视图模型与面板）
              <CodeCliToolPanelMount core={core} toolId={tool.value} containerEl={containerEl} />
            ) : null}
          </div>
        </div>
      </div>
    </li>
  );
}

// info 懒挂载展开体容器 Props
interface CodeCliToolPanelMountProps {
  // info 面板业务核心层
  core: CodeCliCore;
  // info 目标工具 id
  toolId: string;
  // info 弹窗挂载容器（面板根元素）
  containerEl: HTMLElement | null;
}

/** 懒挂载展开体容器（挂载时创建每工具视图模型并渲染面板展开体） */
function CodeCliToolPanelMount({ core, toolId, containerEl }: CodeCliToolPanelMountProps) {
  // info 弹窗容器获取函数（卸载确认等 modal.confirm 挂载窗口容器）
  const getContainer = useCallback(() => containerEl, [containerEl]);
  // info 每工具视图模型（数据读自核心层，弹窗 open 态由运行时编排）
  const vm = useToolPanelViewModel(core, { toolId, getContainer });

  return <CodeCliToolPanelBody core={core} vm={vm} containerEl={containerEl} />;
}
