import { t } from '../../i18n';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Input } from 'antd';
import { Plus, Trash2 } from 'lucide-react';
import {
  StructuredAddButton,
  StructuredEmptyHint,
  StructuredErrorText,
  StructuredRemoveButton,
  StructuredRoot,
  StructuredRow,
} from './StructuredLineEditor.styles';
import {
  joinStructuredLines,
  splitStructuredLines,
  validateHeaderLine,
  validateStructuredLines,
  validateUrlLine,
} from './structuredLines';
import type {
  StructuredLineErrorCode,
  StructuredLineValidation,
} from './structuredLines';

/** 结构化行编辑器模式 */
export type StructuredLineMode = 'headers' | 'urls';

/** 结构化行编辑器属性 */
export interface StructuredLineEditorProps {
  /** 原始文本值 */
  value?: string;
  /** 文本变化回调 */
  onChange?: (value: string) => void;
  /** 编辑模式 */
  mode: StructuredLineMode;
  /** 是否禁用 */
  disabled?: boolean;
  /** 输入占位文本 */
  placeholder?: string;
  /** 无障碍标签 */
  ariaLabel: string;
  /** 新增按钮文案 */
  addLabel: string;
  /** 空状态提示 */
  emptyHint: string;
}

/** 内部行数据 */
interface StructuredRow {
  /** 行标识 */
  id: string;
  /** 行文本 */
  value: string;
}

/** 校验错误文案 */
const ERROR_MESSAGES: Record<StructuredLineErrorCode, string> = {
  'header-required': 'Enter a header as Name: value',
  'header-format': 'Header name is invalid; use Name: value',
  'url-invalid': 'Invalid download link',
};

/** 行标识序号 */
let rowSeed = 0;

/**
 * 将文本转换为内部行
 * @param value 原始文本
 * @returns 行数组
 */
const toRows = (value: string): StructuredRow[] =>
  splitStructuredLines(value).map((line) => {
    rowSeed += 1;
    return { id: `structured-line-${rowSeed}`, value: line };
  });

/**
 * 读取行校验错误文案
 * @param validation 校验结果
 * @returns 展示文案
 */
const resolveErrorMessage = (
  validation: StructuredLineValidation,
): string =>
  validation.message ??
  t(ERROR_MESSAGES[validation.code]);

/**
 * 高级字段结构化行编辑器
 * 支持按行增删并在输入行下方就地标记错误
 * @param props 编辑器属性
 * @returns 编辑器元素
 */
export const StructuredLineEditor: React.FC<StructuredLineEditorProps> = ({
  value = '',
  onChange,
  mode,
  disabled,
  placeholder,
  ariaLabel,
  addLabel,
  emptyHint,
}: StructuredLineEditorProps) => {
  // 当前行数据
  const [rows, setRows] = useState<StructuredRow[]>(() => toRows(value));
  // 行数据同步引用，保证连续编辑使用最新值
  const rowsRef = useRef(rows);
  rowsRef.current = rows;
  // 最近一次向父级发出的文本，避免内部编辑被外部同步覆盖
  const emittedRef = useRef(value);

  // 外部值变化时重建行数据，保留内部输入焦点
  useEffect(() => {
    if (value === emittedRef.current) {
      return;
    }
    emittedRef.current = value;
    const nextRows = toRows(value);
    rowsRef.current = nextRows;
    setRows(nextRows);
  }, [value]);

  // 逐行校验错误
  const errors = useMemo(
    () =>
      validateStructuredLines(
        rows.map((row) => row.value),
        mode === 'headers' ? validateHeaderLine : validateUrlLine,
      ),
    [mode, rows],
  );

  // 更新行数据并同步表单值
  const updateRows = useCallback(
    (nextRows: StructuredRow[]): void => {
      const next = joinStructuredLines(nextRows.map((row) => row.value));
      rowsRef.current = nextRows;
      emittedRef.current = next;
      setRows(nextRows);
      onChange?.(next);
    },
    [onChange],
  );

  // 修改单行文本
  const handleChange = useCallback(
    (index: number, text: string): void => {
      updateRows(
        rowsRef.current.map((row, rowIndex) =>
          rowIndex === index ? { ...row, value: text } : row,
        ),
      );
    },
    [updateRows],
  );

  // 新增空行
  const handleAdd = useCallback((): void => {
    rowSeed += 1;
    updateRows([
      ...rowsRef.current,
      { id: `structured-line-${rowSeed}`, value: '' },
    ]);
  }, [updateRows]);

  // 删除指定行
  const handleRemove = useCallback(
    (index: number): void => {
      updateRows(rowsRef.current.filter((_, rowIndex) => rowIndex !== index));
    },
    [updateRows],
  );

  return (
    <StructuredRoot>
      {rows.length === 0 ? <StructuredEmptyHint>{emptyHint}</StructuredEmptyHint> : null}
      {rows.map((row, index) => {
        const error = errors.get(index);
        const errorId = `${mode}-${row.id}-error`;
        return (
          <StructuredRow key={row.id}>
            <Input
              value={row.value}
              disabled={disabled}
              placeholder={placeholder}
              status={error ? 'error' : undefined}
              aria-label={`${ariaLabel} ${index + 1}`}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? errorId : undefined}
              onChange={(event) => handleChange(index, event.target.value)}
            />
            <StructuredRemoveButton
              type="button"
              disabled={disabled}
              aria-label={t('Remove row')}
              onClick={() => handleRemove(index)}
            >
              <Trash2 />
            </StructuredRemoveButton>
            {error ? (
              <StructuredErrorText id={errorId}>{resolveErrorMessage(error)}</StructuredErrorText>
            ) : null}
          </StructuredRow>
        );
      })}
      <StructuredAddButton type="button" disabled={disabled} onClick={handleAdd}>
        <Plus />
        <span>{addLabel}</span>
      </StructuredAddButton>
    </StructuredRoot>
  );
};

