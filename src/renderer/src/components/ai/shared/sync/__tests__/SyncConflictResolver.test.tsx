// info 同步冲突解决器组件单元测试
// info 测试 SyncConflictResolver 组件和 useConflictResolver Hook

import React from 'react';
import { render, fireEvent, screen } from '@testing-library/react';
import { SyncConflictResolver, ConflictResolveStrategy, useConflictResolver, SyncConflict } from '../SyncConflictResolver';
import { SyncEventType } from '../syncEventBus';

// info 测试组件：使用冲突解决器
function TestConflictComponent({
  onResolve,
}: {
  onResolve: (strategy: ConflictResolveStrategy) => void;
}) {
  const { conflict, showResolver, resolveConflict, dismissConflict } =
    useConflictResolver<string>();

  return (
    <div>
      <button
        data-testid="trigger"
        onClick={() =>
          resolveConflict({
            key: 'test-key',
            localValue: '本地草稿内容',
            remoteValue: '远程草稿内容',
            detectedAt: Date.now(),
            conflictType: SyncEventType.DRAFT_SYNCED,
          })
        }
      >
        触发冲突
      </button>

      {conflict && (
        <SyncConflictResolver<string>
          conflict={conflict}
          visible={showResolver}
          onResolve={(strategy) => {
            onResolve(strategy);
            dismissConflict();
          }}
          onCancel={dismissConflict}
          containerId="test-container"
        />
      )}
    </div>
  );
}

describe('SyncConflictResolver', () => {
  // info 创建测试容器
  beforeEach(() => {
    const container = document.createElement('div');
    container.id = 'test-container';
    document.body.appendChild(container);
  });

  afterEach(() => {
    const container = document.getElementById('test-container');
    if (container) {
      container.remove();
    }
  });

  describe('组件渲染', () => {
    // info 测试冲突数据展示
    it('应该显示冲突详情', () => {
      const conflict: SyncConflict<string> = {
        key: 'test',
        localValue: '本地版本',
        remoteValue: '远程版本',
        detectedAt: Date.now(),
        conflictType: SyncEventType.DRAFT_SYNCED,
      };

      render(
        <SyncConflictResolver
          conflict={conflict}
          visible={true}
          onResolve={jest.fn()}
          onCancel={jest.fn()}
          containerId="test-container"
        />,
      );

      expect(screen.getAllByText('本地版本').length).toBeGreaterThan(0);
      expect(screen.getAllByText('远程版本').length).toBeGreaterThan(0);
      expect(screen.getByText('同步冲突 - 草稿')).toBeInTheDocument();
    });

    // info 测试不显示时不渲染
    it('visible=false 时不应显示', () => {
      const conflict: SyncConflict<string> = {
        key: 'test',
        localValue: '本地',
        remoteValue: '远程',
        detectedAt: Date.now(),
        conflictType: SyncEventType.DRAFT_SYNCED,
      };

      render(
        <SyncConflictResolver
          conflict={conflict}
          visible={false}
          onResolve={jest.fn()}
          onCancel={jest.fn()}
          containerId="test-container"
        />,
      );

      expect(screen.queryByText('同步冲突 - 草稿')).not.toBeInTheDocument();
    });
  });

  describe('冲突解决策略', () => {
    // info 测试默认选择保留本地
    it('默认应选择保留本地', () => {
      const conflict: SyncConflict<string> = {
        key: 'test',
        localValue: '本地',
        remoteValue: '远程',
        detectedAt: Date.now(),
        conflictType: SyncEventType.DRAFT_SYNCED,
      };

      const onResolve = jest.fn();

      render(
        <SyncConflictResolver
          conflict={conflict}
          visible={true}
          onResolve={onResolve}
          onCancel={jest.fn()}
          containerId="test-container"
        />,
      );

      // info 点击确认按钮
      const okButton = screen.getByText('确认解决');
      fireEvent.click(okButton);

      expect(onResolve).toHaveBeenCalledWith(ConflictResolveStrategy.KEEP_LOCAL);
    });

    // info 测试取消回调
    it('取消时应调用 onCancel', () => {
      const conflict: SyncConflict<string> = {
        key: 'test',
        localValue: '本地',
        remoteValue: '远程',
        detectedAt: Date.now(),
        conflictType: SyncEventType.DRAFT_SYNCED,
      };

      const onCancel = jest.fn();

      render(
        <SyncConflictResolver
          conflict={conflict}
          visible={true}
          onResolve={jest.fn()}
          onCancel={onCancel}
          containerId="test-container"
        />,
      );

      const cancelButton = screen.getByText('取 消');
      fireEvent.click(cancelButton);

      expect(onCancel).toHaveBeenCalledTimes(1);
    });
  });

  describe('useConflictResolver Hook', () => {
    // info 测试触发冲突
    it('应该能触发冲突并显示', async () => {
      const onResolve = jest.fn();

      render(<TestConflictComponent onResolve={onResolve} />);

      // info 尚未触发
      expect(screen.queryByText('同步冲突')).not.toBeInTheDocument();

      // info 触发冲突
      fireEvent.click(screen.getByTestId('trigger'));

      // info 应该显示冲突
      expect(screen.getByText('同步冲突 - 草稿')).toBeInTheDocument();
    });

    // info 测试解决冲突后关闭
    it('解决冲突后应该关闭', async () => {
      const onResolve = jest.fn();

      render(<TestConflictComponent onResolve={onResolve} />);

      // info 触发冲突
      fireEvent.click(screen.getByTestId('trigger'));

      // info 确认解决
      const okButton = screen.getByText('确认解决');
      fireEvent.click(okButton);

      expect(onResolve).toHaveBeenCalledWith(ConflictResolveStrategy.KEEP_LOCAL);
      expect(screen.queryByText('同步冲突')).not.toBeInTheDocument();
    });
  });

  describe('格式化函数', () => {
    // info 测试自定义格式化函数
    it('应该使用自定义格式化函数', () => {
      const conflict: SyncConflict<{ name: string; age: number }> = {
        key: 'test',
        localValue: { name: 'Alice', age: 30 },
        remoteValue: { name: 'Bob', age: 25 },
        detectedAt: Date.now(),
        conflictType: SyncEventType.QUICK_PHRASE_SYNCED,
      };

      const formatValue = (value: { name: string; age: number }) =>
        `姓名: ${value.name}, 年龄: ${value.age}`;

      render(
        <SyncConflictResolver
          conflict={conflict}
          visible={true}
          onResolve={jest.fn()}
          onCancel={jest.fn()}
          formatValue={formatValue}
          containerId="test-container"
        />,
      );

      expect(screen.getAllByText('姓名: Alice, 年龄: 30').length).toBeGreaterThan(0);
      expect(screen.getAllByText('姓名: Bob, 年龄: 25').length).toBeGreaterThan(0);
    });
  });
});