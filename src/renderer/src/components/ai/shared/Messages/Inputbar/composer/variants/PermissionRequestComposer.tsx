// info PermissionRequest Composer 组件
// info 用于 agent 工具权限审批的交互界面，支持批准/拒绝工具调用

import type { ReactNode } from 'react';
import React, { useCallback, useState } from 'react';
import { Button } from 'antd';
import { ArrowRight, Shield, Wrench } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import type { ComposerOverride } from '../ComposerContext';
import type {
  PermissionRequestComposerRequest,
  MessageToolApprovalMatch,
  ToolResponseLike,
} from './permissionRequestComposerRequest';

// info 重新导出类型
export type { PermissionRequestComposerRequest } from './permissionRequestComposerRequest';
export { findLatestPendingPermissionRequest } from './permissionRequestComposerRequest';

// info 消息工具审批输入
interface MessageToolApprovalInput {
  // info 审批匹配
  match: MessageToolApprovalMatch;
  // info 是否批准
  approved: boolean;
  // info 拒绝原因（可选）
  reason?: string;
}

// info 简单 className 合并工具
function cn(...classes: (string | undefined | false | null)[]): string {
  return classes.filter(Boolean).join(' ');
}

// info PermissionRequestComposer 属性
export interface PermissionRequestComposerProps {
  // info 请求数据
  request: PermissionRequestComposerRequest;
  // info 响应回调
  onRespond: (input: MessageToolApprovalInput) => void | Promise<void>;
  // info 样式类名
  className?: string;
}

// info 创建覆盖层选项
interface PermissionRequestComposerOverrideOptions {
  // info 请求数据
  request: PermissionRequestComposerRequest;
  // info 响应回调
  onRespond: (input: MessageToolApprovalInput) => void | Promise<void>;
}

// info MCP 工具响应
interface McpToolResponse {
  // info 工具信息
  tool: {
    // info 工具名称
    name: string;
    // info 工具类型
    type: 'mcp';
    // info 工具描述
    description?: string;
  };
  // info 工具参数
  arguments?: unknown;
}

// info 判断是否为 MCP 工具响应
function isMcpToolResponse(toolResponse: ToolResponseLike): toolResponse is McpToolResponse {
  return toolResponse.tool.type === 'mcp';
}

// info 获取权限请求副标题
function getPermissionRequestSubtitle(request: PermissionRequestComposerRequest): string | null {
  const title = request.title.trim();
  const toolName = request.toolResponse.tool.name.trim();

  if (!title || title === toolName) return null;
  return title;
}

// info 获取工具图标
function getToolIconComponent(toolResponse: ToolResponseLike): React.FC<{ className?: string; 'aria-hidden'?: boolean }> {
  if (isMcpToolResponse(toolResponse)) {
    return Shield;
  }
  return Wrench;
}

// info 创建 PermissionRequest Composer 覆盖层
export function createPermissionRequestComposerOverride({
  request,
  onRespond,
}: PermissionRequestComposerOverrideOptions): ComposerOverride {
  return {
    id: `tool-permission:${request.approvalId}`,
    priority: 90,
    render: ({ className }: { className?: string }): ReactNode => (
      <PermissionRequestComposer request={request} onRespond={onRespond} className={className} />
    ),
  };
}

// info 权限选项按钮
function PermissionOption({
  index,
  label,
  ariaLabel,
  destructive,
  disabled,
  onSelect,
}: {
  // info 序号
  index: number;
  // info 标签
  label: string;
  // info 无障碍标签
  ariaLabel: string;
  // info 是否为破坏性操作
  destructive?: boolean;
  // info 是否禁用
  disabled: boolean;
  // info 选择回调
  onSelect: () => void;
}): React.ReactElement {
  return (
    <Button
      type="text"
      className={cn(
        'group !h-auto !min-h-11 !w-full !justify-start !gap-3 !whitespace-normal !rounded-[12px] !px-3 !py-2 !text-left !shadow-none',
      )}
      disabled={disabled}
      aria-label={ariaLabel}
      onClick={onSelect}>
      <span
        className={cn(
          'flex size-8 shrink-0 items-center justify-center rounded-full font-semibold text-sm transition-colors',
          'bg-gray-100 text-gray-400 group-hover:!bg-gray-800 group-hover:!text-white',
        )}>
        {index}
      </span>

      <span
        className={cn(
          'block min-w-0 flex-1 truncate font-semibold text-sm leading-5',
          destructive && '!text-red-500',
        )}>
        {label}
      </span>

      <ArrowRight
        className={cn('size-4 shrink-0 text-gray-400 transition-opacity', 'opacity-0 group-hover:opacity-100')}
      />
    </Button>
  );
}

// info PermissionRequest Composer 组件
export default function PermissionRequestComposer({
  request,
  onRespond,
  className,
}: PermissionRequestComposerProps): React.ReactElement {
  const { t } = useTranslation();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const subtitle = getPermissionRequestSubtitle(request);
  const ToolIcon = getToolIconComponent(request.toolResponse);
  const toolName = request.toolResponse.tool.name;

  // info 发送响应
  const respond = useCallback(
    async (input: MessageToolApprovalInput, action: 'approve' | 'deny') => {
      setIsSubmitting(true);
      try {
        await onRespond(input);
      } catch (error) {
        console.error('[PermissionRequestComposer] Failed to send response', error, {
          action,
          approvalId: request.approvalId,
        });
        toast.error(t('agent.toolPermission.error.sendFailed'));
        setIsSubmitting(false);
      }
    },
    [onRespond, request.approvalId, t],
  );

  // info 批准
  const approve = useCallback(async () => {
    if (isSubmitting) return;
    await respond(
      {
        match: request.match,
        approved: true,
      },
      'approve',
    );
  }, [isSubmitting, request.match, respond]);

  // info 拒绝
  const deny = useCallback(async () => {
    if (isSubmitting) return;
    await respond(
      {
        match: request.match,
        approved: false,
        reason: t('agent.toolPermission.defaultDenyMessage'),
      },
      'deny',
    );
  }, [isSubmitting, request.match, respond, t]);

  return (
    <div
      data-composer-viewport-inset-target=""
      className={cn('pointer-events-auto relative z-2 flex flex-col px-4.5 pt-0 pb-4.5', className)}>
      <div
        className="rounded-[17px] border-[0.5px] border-gray-200 p-2.5 shadow-[0_1px_5px_rgba(15,23,42,0.05)] backdrop-blur"
        style={{ backgroundColor: 'color-mix(in srgb, var(--background) 88%, transparent)' }}>
        <div className="flex items-center justify-between gap-3 px-1">
          <div className="min-w-0 flex-1">
            <h2 className="line-clamp-1 flex min-w-0 items-center gap-2 font-semibold text-sm leading-5">
              <span className="inline-flex shrink-0 text-gray-400">
                <ToolIcon aria-hidden={true} className="size-4" />
              </span>
              <span className="truncate">{toolName}</span>
            </h2>
            {subtitle ? (
              <div className="mt-0.5 line-clamp-1 text-gray-400 text-xs leading-4">{subtitle}</div>
            ) : null}
          </div>
          <div className="rounded-full border border-yellow-400 bg-yellow-50 px-2 py-1 font-medium text-[11px] text-yellow-700">
            {t('agent.toolPermission.pending')}
          </div>
        </div>

        <div className="mt-2 flex flex-col gap-1.5">
          <PermissionOption
            index={1}
            label={t('agent.toolPermission.button.allow')}
            ariaLabel={t('agent.toolPermission.button.allow')}
            disabled={isSubmitting}
            onSelect={() => void approve()}
          />
          <PermissionOption
            index={2}
            label={t('agent.toolPermission.button.deny')}
            ariaLabel={t('agent.toolPermission.button.deny')}
            destructive
            disabled={isSubmitting}
            onSelect={() => void deny()}
          />
        </div>
      </div>
    </div>
  );
}