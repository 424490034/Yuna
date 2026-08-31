// info PermissionDialog：站点权限请求浮层（对齐 VS Code 权限 prompt 交互）
// info 定位：主进程 setPermissionRequestHandler 委托 hook 推送 permission-request 后，
// info 本组件展示「站点请求 xx 权限」提示；允许/拒绝经 setPermissionDecision op 回传主进程；
// info 主进程 30 秒超时自动拒绝，本组件随 request 清空同步隐藏。
// info 置于 Content 层渲染（EdgeWebView 容器 display:none 时浮层仍可见）

import React, { memo, useCallback, useEffect, useState } from 'react';
import styled from 'styled-components';
import { Color } from '../../../../styles/Color';

// info 权限请求负载（对齐主进程 permission-request 事件 payload）
export interface PermissionRequestPayload {
  permission: string;
  requestingOrigin: string;
}

/**
 * PermissionDialog 组件属性
 */
interface PermissionDialogProps {
  /** 当前权限请求（null 时隐藏） */
  request: PermissionRequestPayload | null;

  /** 用户决策（granted = 允许/拒绝；remember = 记住选择按站点生效） */
  onDecide: (granted: boolean, remember?: boolean) => void;
}

// info 权限类别中文标题映射（未收录类别回退原值）
const PERMISSION_LABELS: Record<string, string> = {
  geolocation: '位置信息',
  notifications: '通知',
  'media': '摄像头/麦克风',
  'audioCapture': '麦克风',
  'videoCapture': '摄像头',
  'clipboard-read': '读取剪贴板',
  'clipboard-sanitized-write': '写入剪贴板',
  'midi': 'MIDI 设备',
  'midiSysex': 'MIDI 系统消息',
  'display-capture': '屏幕共享',
  'persistent-storage': '持久化存储',
  'background-sync': '后台同步',
  'accessibility-events': '辅助功能事件',
};

/**
 * 遮罩层
 */
const DialogMask = styled.div`
  position: absolute;
  inset: 0;
  z-index: 45;
  display: flex;
  align-items: flex-start;
  justify-content: center;
  padding-top: 96px;
  background: transparent;
`;

/**
 * 弹窗面板（QuickPick 风格）
 */
const DialogPanel = styled.div`
  width: 420px;
  border-radius: 8px;
  background: ${Color.BackgroundPrimary};
  border: 1px solid ${Color.BorderColor};
  box-shadow: 0 8px 32px ${Color.CardShadow};
  overflow: hidden;
`;

/**
 * 标题栏
 */
const DialogHeader = styled.div`
  padding: 12px 14px;
  font-size: 13px;
  font-weight: 600;
  color: ${Color.TextColor};
  border-bottom: 1px solid ${Color.BorderColor};
`;

/**
 * 操作按钮区
 */
const DialogActions = styled.div`
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  padding: 12px 14px;
`;

/**
 * 记住选择行（勾选后同站点同权限不再询问）
 */
const RememberRow = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 14px 0;
`;

/**
 * 记住选择复选框
 */
const RememberCheck = styled.input`
  width: 14px;
  height: 14px;
  accent-color: ${Color.Primary};
  cursor: pointer;
`;

/**
 * 记住选择文案
 */
const RememberLabel = styled.label`
  font-size: 12px;
  color: ${Color.TextGray};
  cursor: pointer;
`;

/**
 * 操作按钮
 */
const ActionButton = styled.button<{ $primary?: boolean }>`
  padding: 6px 18px;
  border: 1px solid ${Color.BorderColor};
  border-radius: 4px;
  background: ${(props) => (props.$primary ? Color.Primary : 'transparent')};
  color: ${(props) =>
    props.$primary ? Color.TextOnPrimary : Color.TextColor};
  font-size: 13px;
  cursor: pointer;

  &:hover {
    opacity: 0.9;
  }
`;

// info 权限类别展示名（未收录回退原值）
function permissionLabel(permission: string): string {
  return PERMISSION_LABELS[permission] ?? permission;
}

// info origin 展示（去协议前缀，仅显示主机名部分）
function originLabel(origin: string): string {
  return origin.replace(/^https?:\/\//, '') || origin;
}

/**
 * 站点权限请求浮层组件
 */
export const PermissionDialog = memo<PermissionDialogProps>(
  ({ request, onDecide }) => {
    // info 是否记住本次选择（按站点记忆，同站点同权限不再询问）
    const [remember, setRemember] = useState(false);

    // info 请求变化时重置记忆勾选
    useEffect(() => {
      setRemember(false);
    }, [request?.permission, request?.requestingOrigin]);

    // info 决策透传（携带记忆标记）
    const handleDecide = useCallback(
      (granted: boolean) => {
        onDecide(granted, remember);
      },
      [onDecide, remember],
    );

    // info Esc = 拒绝（不记忆，对齐浏览器权限 prompt 语义）
    useEffect(() => {
      if (!request) {
        return;
      }
      const handleKeyDown = (event: KeyboardEvent): void => {
        if (event.key === 'Escape') {
          event.stopPropagation();
          onDecide(false);
        }
      };
      document.addEventListener('keydown', handleKeyDown, true);
      return () => {
        document.removeEventListener('keydown', handleKeyDown, true);
      };
    }, [request, onDecide]);

    if (!request) {
      return null;
    }

    return (
      // info data-edge-overlay：浮层遮挡检测标记（原生视图隐藏让位，见 utils/overlayDetector.ts）
      <DialogMask data-edge-overlay="permission-dialog">
        <DialogPanel>
          <DialogHeader>
            {originLabel(request.requestingOrigin)} 请求{permissionLabel(request.permission)}权限
          </DialogHeader>
          <RememberRow>
            <RememberCheck
              checked={remember}
              id="edge-permission-remember"
              onChange={(e) => setRemember(e.target.checked)}
            />
            <RememberLabel htmlFor="edge-permission-remember">
              记住此站点选择
            </RememberLabel>
          </RememberRow>
          <DialogActions>
            <ActionButton onClick={() => handleDecide(false)}>拒绝</ActionButton>
            <ActionButton $primary onClick={() => handleDecide(true)}>
              允许
            </ActionButton>
          </DialogActions>
        </DialogPanel>
      </DialogMask>
    );
  },
);

PermissionDialog.displayName = 'PermissionDialog';
