/**
 * 扫描结果预览列表
 * 按分类分组展示，支持勾选和点击预览详情
 */
import React, { useCallback, useMemo, useState } from 'react';
import { Checkbox } from 'antd';
import { useRepoImportStore } from '../stores/repoImportStore';
import { useRoleStore } from '../stores/roleStore';
import { MAX_ROLE_COUNT } from '../utils/repoImportUtils';
import { FormatTag } from './RepoImportPanelStyles';
import {
  CategoryGroupWrapper,
  CategoryHeader,
  CategoryContent,
  AgentItemWrapper,
  AgentName,
  AgentDesc,
  DuplicateTag,
  SelectionBarWrapper,
  SelectionCount,
  SelectionActions,
  SmallButton,
  ImportButton,
  EmptyAgentTip,
  QuotaTip,
} from './RepoScanResultStyles';

/* 带全局索引的Agent条目 */
interface IndexedAgent {
  /* Agent定义 */
  agent: import('../types/repoImport').ParsedAgentDefinition;
  /* 在总列表中的全局索引 */
  globalIndex: number;
}

/* 扫描结果组件Props */
interface RepoScanResultProps {
  /* 是否可以导入 */
  canImport: boolean;
  /* 导入回调 */
  onImport: () => void;
  /* 选中数量 */
  selectedCount: number;
  /* 总数 */
  totalCount: number;
}

/* 扫描结果组件 */
export const RepoScanResult: React.FC<RepoScanResultProps> = ({
  canImport,
  onImport,
  selectedCount,
  totalCount,
}) => {
  const scanResult = useRepoImportStore((s) => s.scanResult);
  const selectedIndices = useRepoImportStore((s) => s.selectedIndices);
  const editedAgents = useRepoImportStore((s) => s.editedAgents);
  const toggleSelect = useRepoImportStore((s) => s.toggleSelect);
  const selectAll = useRepoImportStore((s) => s.selectAll);
  const invertSelection = useRepoImportStore((s) => s.invertSelection);
  const setPreviewIndex = useRepoImportStore((s) => s.setPreviewIndex);

  /* 现有角色名称集合（用于重复检测，直接使用roles避免selector返回新数组） */
  const roles = useRoleStore((s) => s.roles);
  const existingNameSet = useMemo(
    () => new Set(roles.map((r) => r.name)),
    [roles],
  );

  /* 剩余可导入数量 */
  const remainingSlots = useMemo(
    () => Math.max(0, MAX_ROLE_COUNT - roles.length),
    [roles],
  );

  /* 选中数量是否超过剩余配额 */
  const isOverQuota = useMemo(
    () => selectedCount > remainingSlots,
    [selectedCount, remainingSlots],
  );

  /* 展开的分类组 */
  const [expandedCategories, setExpandedCategories] = useState<
    Record<string, boolean>
  >({});

  /* 按分类分组（同时保留全局索引，避免indexOf的O(n²)性能问题） */
  const groupedAgents = useMemo(() => {
    if (!scanResult) {
      return {};
    }
    const groups: Record<string, IndexedAgent[]> = {};
    scanResult.agents.forEach((agent, globalIndex) => {
      const category = agent.category || '未分类';
      if (!groups[category]) {
        groups[category] = [];
      }
      /* 优先使用编辑后的数据 */
      const editedAgent = editedAgents[String(globalIndex)];
      groups[category].push({
        agent: editedAgent ?? agent,
        globalIndex,
      });
    });
    return groups;
  }, [scanResult, editedAgents]);

  /* 切换分类组展开/收起 */
  const toggleCategory = useCallback((category: string) => {
    setExpandedCategories((prev) => ({
      ...prev,
      [category]: !prev[category],
    }));
  }, []);

  /* 点击Agent项预览详情 */
  const handlePreview = useCallback(
    (indexKey: string) => {
      setPreviewIndex(indexKey);
    },
    [setPreviewIndex],
  );

  if (!scanResult) {
    return null;
  }

  /* 空状态：扫描完成但无可用Agent */
  if (scanResult.agents.length === 0) {
    return (
      <div>
        <FormatTag>检测到格式: {scanResult.detectedAdapter}</FormatTag>
        <EmptyAgentTip>未发现可导入的Agent定义</EmptyAgentTip>
      </div>
    );
  }

  return (
    <div role="listbox" aria-label="扫描结果列表">
      {/* 格式检测标签 */}
      <FormatTag>检测到格式: {scanResult.detectedAdapter}</FormatTag>

      {/* 配额提示 */}
      <QuotaTip $warning={isOverQuota}>
        当前角色 {roles.length}/{MAX_ROLE_COUNT}，可导入 {remainingSlots} 个
        {isOverQuota && `（已选${selectedCount}个，超出部分将被跳过）`}
      </QuotaTip>

      {/* 分类组列表 */}
      {Object.entries(groupedAgents).map(([category, indexedAgents]) => (
        <CategoryGroupWrapper key={category}>
          <CategoryHeader
            onClick={() => toggleCategory(category)}
            tabIndex={0}
            role="button"
            aria-expanded={expandedCategories[category] !== false}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                toggleCategory(category);
              }
            }}
          >
            <span>📁</span>
            <span>{category}</span>
            <span>({indexedAgents.length})</span>
          </CategoryHeader>
          <CategoryContent $expanded={expandedCategories[category] !== false}>
            {indexedAgents.map(({ agent, globalIndex }) => {
              /* 直接使用分组时保留的全局索引 */
              const indexKey = String(globalIndex);
              const isChecked = !!selectedIndices[indexKey];
              const isDuplicate = existingNameSet.has(agent.name);
              /* 检查是否被编辑过 */
              const isEdited = !!editedAgents[indexKey];

              return (
                <AgentItemWrapper
                  key={indexKey}
                  $isChecked={isChecked}
                  $isDuplicate={isDuplicate}
                  $isOverLimit={false}
                  onClick={() => {
                    if (isDuplicate) {
                      return;
                    }
                    /* 点击时同时选中并打开预览 */
                    if (!isChecked) {
                      toggleSelect(indexKey);
                    }
                    handlePreview(indexKey);
                  }}
                  role="option"
                  aria-selected={isChecked}
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === ' ' && !isDuplicate) {
                      e.preventDefault();
                      toggleSelect(indexKey);
                    }
                    if (e.key === 'Enter') {
                      handlePreview(indexKey);
                    }
                  }}
                >
                  <Checkbox
                    checked={isChecked}
                    disabled={isDuplicate}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (!isDuplicate) {
                        toggleSelect(indexKey);
                      }
                    }}
                  />
                  <AgentName>
                    {agent.name}
                    {isEdited ? ' ✏️' : ''}
                  </AgentName>
                  <AgentDesc>{agent.description || agent.role}</AgentDesc>
                  {isDuplicate && <DuplicateTag>名称重复</DuplicateTag>}
                </AgentItemWrapper>
              );
            })}
          </CategoryContent>
        </CategoryGroupWrapper>
      ))}

      {/* 选择栏 */}
      <SelectionBarWrapper>
        <SelectionCount>
          已选 {selectedCount}/{totalCount}
        </SelectionCount>
        <SelectionActions>
          <SmallButton onClick={selectAll}>全选</SmallButton>
          <SmallButton onClick={invertSelection}>反选</SmallButton>
          <ImportButton
            $canImport={canImport}
            onClick={onImport}
            disabled={!canImport}
          >
            导入选中
          </ImportButton>
        </SelectionActions>
      </SelectionBarWrapper>
    </div>
  );
};
