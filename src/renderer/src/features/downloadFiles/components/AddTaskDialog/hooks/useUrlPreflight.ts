import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Form } from 'antd';
import { t } from '../../../i18n';
import type { FormInstance } from 'antd';
import { analyzeDownloadInput } from '../../../../../../../shared/lib/download-source-input';
import { usePreflightUrlTask } from '../../../../../apis/aria2/task';
import {
  MAX_PREFLIGHT_TARGETS,
  PREFLIGHT_DEBOUNCE_MS,
  buildPreflightEntries,
  buildPreflightOverrides,
  isPreflightTarget,
} from '../preflightModel';
import type { PreflightState, UrlPreflightEntry } from '../preflightModel';
import type {
  LinkPreflightOverride,
  LocalConflictChoice,
} from '../submission';
import type { AddTaskFormValues } from '../types';

/** 直链预检参数 */
export interface UseUrlPreflightParams {
  /** 对话框是否打开 */
  open: boolean;
  /** 表单实例 */
  form: FormInstance<AddTaskFormValues>;
}

/** 直链预检返回值 */
export interface UseUrlPreflightResult {
  /** 逐条展示状态 */
  entries: UrlPreflightEntry[];
  /** 提交覆盖配置 */
  overrides: ReadonlyMap<string, LinkPreflightOverride>;
  /** 修改最终文件名 */
  setFilename: (url: string, value: string) => void;
  /** 选择冲突处理方式 */
  setConflictAction: (url: string, action: LocalConflictChoice) => void;
}

/**
 * 直链预检
 * 监听链接与目录变化，防抖获取元信息与同名冲突
 * @param params 预检参数
 * @returns 预检状态与覆盖配置
 */
export const useUrlPreflight = ({
  open,
  form,
}: UseUrlPreflightParams): UseUrlPreflightResult => {
  const urls = Form.useWatch('urls', form) ?? '';
  const dir = Form.useWatch('dir', form) ?? '';
  const lines = useMemo(() => analyzeDownloadInput(String(urls)), [urls]);
  const targets = useMemo(() => {
    const seen = new Set<string>();
    return lines
      .filter((line) => line.valid && isPreflightTarget(line.url))
      .filter((line) => {
        if (seen.has(line.url)) {
          return false;
        }
        seen.add(line.url);
        return true;
      })
      .slice(0, MAX_PREFLIGHT_TARGETS);
  }, [lines]);
  const [states, setStates] = useState<Record<string, PreflightState>>({});
  const [filenames, setFilenames] = useState<Record<string, string>>({});
  const [actions, setActions] = useState<
    Record<string, LocalConflictChoice>
  >({});
  const [, runPreflight, cancelPreflight] = usePreflightUrlTask({ url: '' });
  const requestRef = useRef(runPreflight);
  requestRef.current = runPreflight;
  const cancelRef = useRef(cancelPreflight);
  cancelRef.current = cancelPreflight;
  const cacheRef = useRef(new Map<string, PreflightState>());
  const seqRef = useRef(0);

  // 关闭对话框时中止在途预检并清理缓存，避免关闭后仍有请求与旧结果
  useEffect(() => {
    if (!open) {
      cancelRef.current();
      setStates({});
      setFilenames({});
      setActions({});
      cacheRef.current.clear();
    }
  }, [open]);

  // 目录变化时清空旧冲突结果，避免按旧目录覆盖
  useEffect(() => {
    if (!open) {
      return;
    }
    setStates({});
    setActions({});
  }, [dir, open]);

  // 地址或目录变化时重新预检，结果按地址缓存
  useEffect(() => {
    if (!open || targets.length === 0) {
      return;
    }
    const seq = seqRef.current + 1;
    seqRef.current = seq;
    const timer = setTimeout(() => {
      targets.forEach((target) => {
        const filename = filenames[target.url] ?? '';
        const key = `${target.url}\u0000${String(dir)}\u0000${filename}`;
        const cached = cacheRef.current.get(key);
        if (cached) {
          if (seqRef.current === seq) {
            setStates((previous) => ({
              ...previous,
              [target.url]: { ...cached, loading: false },
            }));
          }
          return;
        }
        setStates((previous) => ({
          ...previous,
          [target.url]: {
            result: previous[target.url]?.result ?? null,
            error: '',
            loading: true,
          },
        }));
        void (async () => {
          try {
            const response = await requestRef.current({
              data: {
                url: target.url,
                dir: String(dir) || undefined,
                filename: filename || undefined,
              },
            });
            const next: PreflightState = {
              result: response.data,
              error: '',
              loading: false,
            };
            cacheRef.current.set(key, next);
            if (seqRef.current === seq) {
              setStates((previous) => ({
                ...previous,
                [target.url]: next,
              }));
            }
          } catch (error) {
            const next: PreflightState = {
              result: null,
              error: (error as Error).message || t('Preflight failed'),
              loading: false,
            };
            cacheRef.current.set(key, next);
            if (seqRef.current === seq) {
              setStates((previous) => ({
                ...previous,
                [target.url]: next,
              }));
            }
          }
        })();
      });
    }, PREFLIGHT_DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      if (seqRef.current === seq) {
        seqRef.current += 1;
        // 地址或目录变化、对话框关闭时中止在途预检请求
        cancelRef.current();
      }
    };
  }, [dir, filenames, open, targets]);

  /** 修改最终文件名并清除旧选择 */
  const setFilename = useCallback((url: string, value: string) => {
    setFilenames((previous) => ({ ...previous, [url]: value }));
    setActions((previous) => {
      if (!(url in previous)) {
        return previous;
      }
      const next = { ...previous };
      delete next[url];
      return next;
    });
  }, []);

  /** 选择冲突处理方式 */
  const setConflictAction = useCallback(
    (url: string, action: LocalConflictChoice) => {
      setActions((previous) => ({ ...previous, [url]: action }));
    },
    [],
  );

  const entries = useMemo(
    () => buildPreflightEntries({ targets, states, filenames, actions }),
    [actions, filenames, states, targets],
  );
  const overrides = useMemo(
    () => buildPreflightOverrides({ targets, states, filenames, actions }),
    [actions, filenames, states, targets],
  );

  return { entries, overrides, setFilename, setConflictAction };
};
