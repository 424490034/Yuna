// info 同步冲突解决器组件
// info 当检测到本地与远程数据冲突时，展示冲突详情并让用户选择保留版本

import React, { useCallback, useState } from 'react';
import { Modal, Radio, Space, Typography } from 'antd';
import styled from 'styled-components';
import { SyncEventType } from './syncEventBus';
// info 局部主题上下文（获取主题类名，供弹层 Portal 携带以解析 CSS 变量）
import { useAiSharedThemeContext } from '../providers/AiSharedThemeProvider';

const { Text, Paragraph } = Typography;

// info 冲突解决策略
export enum ConflictResolveStrategy {
  // info 保留本地版本
  KEEP_LOCAL = 'keep-local',
  // info 使用远程版本
  USE_REMOTE = 'use-remote',
  // info 手动合并
  MANUAL_MERGE = 'manual-merge',
}

// info 冲突数据
export interface SyncConflict<T = unknown> {
  // info 冲突键
  key: string;
  // info 本地数据
  localValue: T;
  // info 远程数据
  remoteValue: T;
  // info 冲突时间戳
  detectedAt: number;
  // info 冲突类型
  conflictType: SyncEventType;
}

// info 冲突解决器 Props
export interface SyncConflictResolverProps<T = unknown> {
  // info 冲突数据
  conflict: SyncConflict<T>;
  // info 是否可见
  visible: boolean;
  // info 解决回调
  onResolve: (strategy: ConflictResolveStrategy, mergedValue?: T) => void;
  // info 取消回调
  onCancel: () => void;
  // info 数据格式化函数
  formatValue?: (value: T) => string;
  // info 容器 ID（用于 Modal getContainer）
  containerId?: string;
}

// info 样式：冲突内容容器
const ConflictContent = styled.div`
  display: flex;
  flex-direction: column;
  gap: 16px;
`;

// info 样式：版本对比区
const VersionPanel = styled.div<{ $selected: boolean }>`
  padding: 12px;
  border: 2px solid ${({ $selected }) => ($selected ? 'var(--primary)' : 'var(--border-color)')};
  border-radius: 8px;
  background-color: ${({ $selected }) => ($selected ? 'var(--primary-light)' : 'var(--muted)')};
  cursor: pointer;
  transition: border-color 0.2s, background-color 0.2s;

  &:hover {
    border-color: var(--primary);
  }
`;

// info 样式：版本标签
const VersionLabel = styled.div`
  font-size: 12px;
  color: var(--text-tertiary);
  margin-bottom: 8px;
`;

// info 样式：版本内容
const VersionContent = styled.pre`
  margin: 0;
  font-size: 13px;
  color: var(--text-primary);
  white-space: pre-wrap;
  word-break: break-word;
  max-height: 200px;
  overflow-y: auto;
  background-color: var(--card);
  padding: 8px;
  border-radius: 4px;
  border: 1px solid var(--border-subtle);
`;

// info 样式：差异高亮
const DiffHighlight = styled.span<{ $type: 'added' | 'removed' | 'unchanged' }>`
  background-color: ${({ $type }) =>
    $type === 'added'
      ? 'var(--success-bg)'
      : $type === 'removed'
        ? 'var(--error-bg)'
        : 'transparent'};
  text-decoration: ${({ $type }) =>
    $type === 'removed' ? 'line-through' : 'none'};
`;

// info 冲突类型标签
const CONFLICT_TYPE_LABELS: Record<string, string> = {
  [SyncEventType.DRAFT_SYNCED]: '草稿',
  [SyncEventType.MESSAGE_EDIT_SYNCED]: '消息编辑',
  [SyncEventType.TOOLBAR_CONFIG_SYNCED]: '工具栏配置',
  [SyncEventType.QUICK_PHRASE_SYNCED]: '快捷短语',
  [SyncEventType.INPUT_HISTORY_SYNCED]: '输入历史',
};

// info 同步冲突解决器组件
export function SyncConflictResolver<T = unknown>({
  conflict,
  visible,
  onResolve,
  onCancel,
  formatValue,
  containerId,
}: SyncConflictResolverProps<T>): React.ReactElement {
  // info 主题类名（供弹层 Portal 携带，使 CSS 变量在挂载到 body 时仍可解析）
  const { themeClassName } = useAiSharedThemeContext();
  // info 冲突解决策略
  const [strategy, setStrategy] = useState<ConflictResolveStrategy>(
    ConflictResolveStrategy.KEEP_LOCAL,
  );

  // info 格式化值
  const format = useCallback(
    (value: T): string => {
      if (formatValue) {
        return formatValue(value);
      }
      if (typeof value === 'string') {
        return value;
      }
      return JSON.stringify(value, null, 2);
    },
    [formatValue],
  );

  // info 确认解决
  const handleResolve = useCallback(() => {
    onResolve(strategy);
  }, [strategy, onResolve]);

  const conflictTypeLabel =
    CONFLICT_TYPE_LABELS[conflict.conflictType] ?? '数据';

  return (
    <Modal
      title={`同步冲突 - ${conflictTypeLabel}`}
      open={visible}
      onOk={handleResolve}
      onCancel={onCancel}
      rootClassName={themeClassName}
      getContainer={
        containerId
          ? () => document.getElementById(containerId) ?? document.body
          : undefined
      }
      width={600}
      okText="确认解决"
      cancelText="取消"
    >
      <ConflictContent>
        <Paragraph type="secondary">
          检测到 {conflictTypeLabel}数据存在本地与远程版本不一致，请选择保留哪个版本：
        </Paragraph>

        <Radio.Group
          value={strategy}
          onChange={(e) => setStrategy(e.target.value)}
        >
          <Space direction="vertical" style={{ width: '100%' }}>
            <Radio value={ConflictResolveStrategy.KEEP_LOCAL}>
              <VersionPanel
                $selected={strategy === ConflictResolveStrategy.KEEP_LOCAL}
                onClick={() => setStrategy(ConflictResolveStrategy.KEEP_LOCAL)}
              >
                <VersionLabel>
                  <Text strong>本地版本</Text>
                  <Text type="secondary">（当前编辑器中的内容）</Text>
                </VersionLabel>
                <VersionContent>{format(conflict.localValue)}</VersionContent>
              </VersionPanel>
            </Radio>

            <Radio value={ConflictResolveStrategy.USE_REMOTE}>
              <VersionPanel
                $selected={strategy === ConflictResolveStrategy.USE_REMOTE}
                onClick={() => setStrategy(ConflictResolveStrategy.USE_REMOTE)}
              >
                <VersionLabel>
                  <Text strong>远程版本</Text>
                  <Text type="secondary">
                    （服务器上的最新版本）
                  </Text>
                </VersionLabel>
                <VersionContent>{format(conflict.remoteValue)}</VersionContent>
              </VersionPanel>
            </Radio>

            <Radio value={ConflictResolveStrategy.MANUAL_MERGE}>
              <VersionPanel
                $selected={strategy === ConflictResolveStrategy.MANUAL_MERGE}
                onClick={() => setStrategy(ConflictResolveStrategy.MANUAL_MERGE)}
              >
                <VersionLabel>
                  <Text strong>手动合并</Text>
                  <Text type="secondary">
                    （保留两个版本，在编辑器中手动合并）
                  </Text>
                </VersionLabel>
                <VersionContent>
                  <DiffHighlight $type="removed">
                    {format(conflict.localValue)}
                  </DiffHighlight>
                  {'\n---\n'}
                  <DiffHighlight $type="added">
                    {format(conflict.remoteValue)}
                  </DiffHighlight>
                </VersionContent>
              </VersionPanel>
            </Radio>
          </Space>
        </Radio.Group>
      </ConflictContent>
    </Modal>
  );
}

// info 冲突解决 Hook
export function useConflictResolver<T = unknown>(): {
  // info 当前冲突
  conflict: SyncConflict<T> | null;
  // info 是否显示冲突解决器
  showResolver: boolean;
  // info 触发冲突解决
  resolveConflict: (conflict: SyncConflict<T>) => void;
  // info 关闭冲突解决器
  dismissConflict: () => void;
} {
  const [conflict, setConflict] = useState<SyncConflict<T> | null>(null);
  const [showResolver, setShowResolver] = useState(false);

  // info 触发冲突解决
  const resolveConflict = useCallback(
    (newConflict: SyncConflict<T>) => {
      setConflict(newConflict);
      setShowResolver(true);
    },
    [],
  );

  // info 关闭冲突解决器
  const dismissConflict = useCallback(() => {
    setShowResolver(false);
    setConflict(null);
  }, []);

  return {
    conflict,
    showResolver,
    resolveConflict,
    dismissConflict,
  };
}