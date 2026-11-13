import { t } from '../../../i18n';
import React, { useCallback, useMemo, useState } from 'react';
import { Checkbox } from 'antd';
import { ChevronDown, ChevronRight } from 'lucide-react';
import type { LegacyImportItem, LegacyItemType } from '../types';
import {
  isBlockingReason,
  REASON_LABELS,
  TYPE_LABELS,
  TYPE_ORDER,
} from '../utils';
import {
  EmptyText,
  GroupName,
  GroupRow,
  GroupToggle,
  ItemBody,
  ItemName,
  ItemRow,
  MetaRow,
  MetaText,
  ReasonTag,
  TaskList,
} from './styles';

/** 任务分组 */
interface TaskGroup {
  /** 任务类型 */
  type: LegacyItemType;
  /** 条目 */
  items: LegacyImportItem[];
}

/** 任务表格属性 */
export interface TaskTableProps {
  /** 全部条目 */
  items: LegacyImportItem[];
  /** 选中条目 */
  selected: Set<string>;
  /** 是否禁用交互 */
  disabled: boolean;
  /** 切换单个条目 */
  onToggleItem: (itemId: string) => void;
  /** 切换分组 */
  onToggleGroup: (items: LegacyImportItem[], checked: boolean) => void;
}

/**
 * 旧版任务分组选择列表
 * @param props 列表属性
 * @returns 任务列表
 */
export const TaskTable: React.FC<TaskTableProps> = ({
  items,
  selected,
  disabled,
  onToggleItem,
  onToggleGroup,
}: TaskTableProps) => {
  const [collapsed, setCollapsed] = useState<Set<LegacyItemType>>(
    () => new Set(),
  );
  const groups = useMemo<TaskGroup[]>(
    () =>
      TYPE_ORDER.map((type) => ({
        type,
        items: items.filter((item) => item.type === type),
      })).filter((group) => group.items.length > 0),
    [items],
  );

  // 切换分组折叠
  const toggleCollapsed = useCallback((type: LegacyItemType) => {
    setCollapsed((previous) => {
      const next = new Set(previous);
      if (next.has(type)) {
        next.delete(type);
      } else {
        next.add(type);
      }
      return next;
    });
  }, []);

  if (!items.length) {
    return <EmptyText>{t("No legacy tasks can be migrated")}</EmptyText>;
  }

  return (
    <TaskList>
      {groups.map((group) => {
        const eligible = group.items.filter((item) => item.selectable);
        const selectedCount = eligible.filter((item) =>
          selected.has(item.itemId),
        ).length;
        const open = !collapsed.has(group.type);
        return (
          <React.Fragment key={group.type}>
            <GroupRow>
              <GroupToggle
                type="button"
                aria-label={open ? t("Collapse group") : t("Expand group")}
                onClick={() => toggleCollapsed(group.type)}
              >
                {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
              </GroupToggle>
              <Checkbox
                checked={eligible.length > 0 && selectedCount === eligible.length}
                indeterminate={
                  selectedCount > 0 && selectedCount < eligible.length
                }
                disabled={disabled || eligible.length === 0}
                onChange={(event) =>
                  onToggleGroup(group.items, event.target.checked)
                }
              />
              <GroupName>{TYPE_LABELS[group.type]}</GroupName>
              <MetaText>
                {t("Selected")} {selectedCount} {t(" / Importable")} {eligible.length} {t(" / Total")}{' '}
                {group.items.length}
              </MetaText>
            </GroupRow>
            {open
              ? group.items.map((item) => {
                  const blocking =
                    !item.selectable || isBlockingReason(item.reason);
                  return (
                    <ItemRow
                      key={item.itemId}
                      as="div"
                      $blocked={blocking}
                    >
                      <Checkbox
                        checked={item.selectable && selected.has(item.itemId)}
                        disabled={disabled || !item.selectable}
                        onChange={() => onToggleItem(item.itemId)}
                      />
                      <ItemBody>
                        <ItemName title={item.name}>{item.name}</ItemName>
                        <MetaRow>
                          <MetaText title={item.saveDir ?? ''}>
                            {t("Directory:")}{' '}{item.saveDir ?? '—'}
                          </MetaText>
                          {item.outputPath ? (
                            <MetaText title={item.outputPath}>
                              {t("Output:")}{' '}{item.outputPath}
                            </MetaText>
                          ) : null}
                          {item.trackers?.length ? (
                            <MetaText>Tracker: {item.trackers.length}</MetaText>
                          ) : null}
                          {item.selectedFiles?.length ? (
                            <MetaText>
                              {t("Selected files:")}{' '}{item.selectedFiles.length}
                            </MetaText>
                          ) : null}
                          {item.requestOptions?.length ? (
                            <MetaText>
                              {t("Request options:")}{' '}{item.requestOptions.join(', ')}
                            </MetaText>
                          ) : null}
                        </MetaRow>
                      </ItemBody>
                      <ReasonTag $blocking={blocking}>
                        {REASON_LABELS[item.reason]}
                      </ReasonTag>
                    </ItemRow>
                  );
                })
              : null}
          </React.Fragment>
        );
      })}
    </TaskList>
  );
};
