import { useCallback, useState } from 'react';
import type { FormInstance } from 'antd';
import type { AddTaskFormValues } from '../types';

/** 需要保留草稿的表单字段 */
const DRAFT_FIELDS: Array<keyof AddTaskFormValues> = [
  'urls',
  'magnet',
  'extraUris',
  'filename',
  'userAgent',
  'referer',
  'allProxy',
  'cookie',
  'authorization',
  'headers',
];

/** 草稿保护表单能力 */
export type DraftForm = Pick<
  FormInstance<AddTaskFormValues>,
  'getFieldsValue' | 'isFieldsTouched'
>;

/** 草稿保护参数 */
export interface UseDraftGuardParams {
  /** 表单实例 */
  form: DraftForm;
  /** 已选种子数量 */
  torrentCount: number;
  /** 是否提交中 */
  submitting: boolean;
  /** 确认关闭回调 */
  onClose: () => void;
}

/** 草稿保护结果 */
export interface UseDraftGuardResult {
  /** 是否显示放弃确认 */
  discardOpen: boolean;
  /** 请求关闭对话框 */
  requestClose: () => void;
  /** 确认放弃并关闭 */
  confirmDiscard: () => void;
  /** 取消放弃 */
  cancelDiscard: () => void;
}

/**
 * 判断表单是否包含未提交内容
 * 忽略默认目录、连接数等自动填充字段
 * @param values 表单值
 * @param torrentCount 已选种子数量
 * @returns 是否包含草稿
 */
export const hasDraftContent = (
  values: Partial<AddTaskFormValues>,
  torrentCount: number,
): boolean => {
  if (torrentCount > 0) {
    return true;
  }
  return DRAFT_FIELDS.some((field) => {
    const value = values[field];
    return typeof value === 'string' && value.trim().length > 0;
  });
};

/**
 * 关闭前的草稿保护
 * 提交中禁止关闭，存在草稿时先确认
 * @param params 草稿保护参数
 * @returns 关闭控制
 */
export const useDraftGuard = ({
  form,
  torrentCount,
  submitting,
  onClose,
}: UseDraftGuardParams): UseDraftGuardResult => {
  const [discardOpen, setDiscardOpen] = useState(false);

  /** 请求关闭 */
  const requestClose = useCallback(() => {
    if (submitting) {
      return;
    }
    const values = form.getFieldsValue(true);
    if (form.isFieldsTouched() || hasDraftContent(values, torrentCount)) {
      setDiscardOpen(true);
      return;
    }
    onClose();
  }, [form, onClose, submitting, torrentCount]);

  /** 确认放弃 */
  const confirmDiscard = useCallback(() => {
    setDiscardOpen(false);
    onClose();
  }, [onClose]);

  /** 取消放弃 */
  const cancelDiscard = useCallback(() => {
    setDiscardOpen(false);
  }, []);

  return { discardOpen, requestClose, confirmDiscard, cancelDiscard };
};
