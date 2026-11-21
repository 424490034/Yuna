/**
 * 七期专业工具状态卡：只读展示 Markit/Stencil/Sharpshooter 等工具的启用与可用状态。
 */

import { useCallback, useMemo } from 'react';
import { usePhase7Runtime } from '../../../../../../../../src/hooks/usePhase7Runtime';

/** 单个专业工具状态 */
interface ProToolStatusItem {
  /** 工具标识 */
  id: string;
  /** 展示名称 */
  displayName: string;
  /** 工具说明 */
  description: string;
  /** 是否已启用 */
  enabled: boolean;
  /** 是否可用 */
  available: boolean;
  /** 可执行文件路径 */
  executablePath: string | null;
  /** 安装提示 */
  installHint: string;
  /** 不可用原因 */
  unavailableReason: string | null;
}

/** 专业工具状态响应 */
interface ProToolsStatusResponse {
  /** 是否允许联网 */
  networkEnabled: boolean;
  /** 已启用数量 */
  enabledCount: number;
  /** 可用数量 */
  availableCount: number;
  /** 工具列表 */
  tools: ProToolStatusItem[];
}

/** 单个工具行属性 */
interface ProToolRowProps {
  /** 工具状态 */
  tool: ProToolStatusItem;
}

/** 渲染单个专业工具状态 */
function ProToolRow({ tool }: ProToolRowProps) {
  // 启用状态文案
  const enabledLabel = tool.enabled ? '已启用' : '未启用';
  // 可用状态文案
  const availableLabel = tool.available ? '可用' : '不可用';
  // 可执行文件路径文案
  const executableLabel = tool.executablePath ? tool.executablePath : '未配置';

  return (
    <div className="ref-settings-field">
      <div className="ref-settings-field-row">
        <span className="ref-settings-git-label">{tool.displayName}</span>
        <span>
          <span
            className={`ref-mcp-status ${
              tool.enabled ? 'ref-mcp-status--connected' : 'ref-mcp-status--disabled'
            }`}
          >
            {enabledLabel}
          </span>
          {' '}
          <span
            className={`ref-mcp-status ${
              tool.available ? 'ref-mcp-status--connected' : 'ref-mcp-status--not-started'
            }`}
          >
            {availableLabel}
          </span>
        </span>
      </div>
      <p className="ref-settings-field-hint">{tool.description}</p>
      <p className="ref-settings-field-hint">{executableLabel}</p>
      {tool.installHint ? (
        <p className="ref-settings-field-hint">{tool.installHint}</p>
      ) : null}
      {tool.unavailableReason ? (
        <p className="ref-settings-field-hint">{tool.unavailableReason}</p>
      ) : null}
    </div>
  );
}

/** 七期专业工具状态卡 */
export function SettingsPhase7ProToolsCard() {
  // 专业工具运行时状态
  const { data, error, loading, run } = usePhase7Runtime<ProToolsStatusResponse>({
    domain: 'proTools',
    action: 'status',
    auto: true,
  });
  // 工具列表
  const tools = useMemo(() => data?.tools ?? [], [data]);

  /** 刷新专业工具状态 */
  const handleRefresh = useCallback(() => {
    void run('status');
  }, [run]);

  return (
    <div className="ref-settings-agent-card" data-testid="settings-phase7-protools-card">
      <div className="ref-settings-agent-card-title">专业工具</div>
      <p className="ref-settings-agent-card-desc">
        查看 Markit/Stencil/Sharpshooter 等专业工具的启用、可用状态与安装提示；本卡片只读，不执行工具。
      </p>
      <button
        type="button"
        className="ref-settings-agent-new-btn"
        disabled={loading}
        onClick={handleRefresh}
      >
        刷新
      </button>

      {loading ? (
        <p className="ref-settings-field-hint" role="status">
          读取中...
        </p>
      ) : null}
      {error ? (
        <div className="ref-settings-plugins-inline-error" role="alert">
          {`读取失败：${error.error}`}
        </div>
      ) : null}
      {data ? (
        <p className="ref-settings-field-hint">
          {`已启用 ${data.enabledCount} 个，可用 ${data.availableCount} 个，网络 ${
            data.networkEnabled ? '允许' : '禁止'
          }`}
        </p>
      ) : null}
      {data && !loading && tools.length === 0 ? (
        <p className="ref-settings-field-hint" role="status">
          未注册专业工具
        </p>
      ) : null}
      {tools.map((tool) => (
        <ProToolRow key={tool.id} tool={tool} />
      ))}
    </div>
  );
}
