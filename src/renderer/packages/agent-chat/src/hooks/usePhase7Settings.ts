/**
 * 七期设置表单 Hook：面板内独立请求实现，避免引入宿主 axios 单例副作用。
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { NodeIPCServerUrl } from '../vendor/renderer/packages/ide/src/consts/request';
import { useRequest } from '../vendor/renderer/packages/ide/src/hooks/useRequest';
import {
  PHASE7_SETTINGS_DEFAULT_VALUES,
  PHASE7_SETTINGS_FIELDS,
  PHASE7_SETTINGS_SECTIONS,
  buildPhase7SettingsFromForm,
  createPhase7SettingsFormValues,
  isPhase7SettingsFormEqual,
  mergePhase7SettingsFormValues,
  validatePhase7SettingsForm,
} from '../vendor/renderer/src/services/phase7SettingsModel';
import type {
  Phase7SettingValue,
  Phase7SettingsFormValues,
} from '../vendor/renderer/src/services/phase7SettingsModel';
import {
  isPlainRecord,
  readPhase7Section,
  readResponseError,
  toErrorMessage,
} from '../vendor/renderer/src/hooks/phase7SettingsRpc';
import type {
  Phase7SettingsRpcRequest,
  Phase7SettingsRpcResponse,
} from '../vendor/renderer/src/hooks/phase7SettingsRpc';
import type {
  Phase7SettingsLoadResult,
  Phase7SettingsSaveResult,
  UsePhase7SettingsOptions,
  UsePhase7SettingsState,
} from '../vendor/renderer/src/hooks/phase7SettingsHookTypes';

export type {
  Phase7SettingsLoadResult,
  Phase7SettingsSaveResult,
  UsePhase7SettingsOptions,
  UsePhase7SettingsState,
} from '../vendor/renderer/src/hooks/phase7SettingsHookTypes';

/** 七期设置表单 Hook */
export function usePhase7Settings(
  options: UsePhase7SettingsOptions = {},
): UsePhase7SettingsState {
  // 是否自动加载
  const { auto = false } = options;
  // 设置 RPC 请求器（手动触发）
  const [, execute] = useRequest<
    Phase7SettingsRpcResponse,
    Phase7SettingsRpcRequest
  >(
    { url: NodeIPCServerUrl.IdeSettingsRpc, method: 'post' },
    { manual: true },
  );
  // 当前扁平值
  const [values, setValuesState] = useState<Phase7SettingsFormValues>(() => ({
    ...PHASE7_SETTINGS_DEFAULT_VALUES,
  }));
  // 最近一次加载或保存基线
  const [baseline, setBaseline] = useState<Phase7SettingsFormValues>(() => ({
    ...PHASE7_SETTINGS_DEFAULT_VALUES,
  }));
  // 是否正在加载
  const [loading, setLoading] = useState(false);
  // 是否正在保存
  const [saving, setSaving] = useState(false);
  // 加载失败说明
  const [loadError, setLoadError] = useState<string | null>(null);
  // 保存失败说明
  const [saveError, setSaveError] = useState<string | null>(null);
  // 最近一次保存是否成功
  const [lastSaveSucceeded, setLastSaveSucceeded] = useState(false);
  // 最新扁平值镜像
  const valuesRef = useRef(values);
  valuesRef.current = values;
  // 最新基线镜像
  const baselineRef = useRef(baseline);
  baselineRef.current = baseline;

  /** 加载设置并刷新基线与扁平值 */
  const load = useCallback(async (): Promise<Phase7SettingsLoadResult> => {
    setLoading(true);
    setLoadError(null);
    try {
      // 读取设置快照
      const response = await execute({ data: { action: 'get' } });
      // 服务端响应体
      const payload = response.data;
      if (!isPlainRecord(payload) || payload.ok !== true) {
        // 服务端失败说明
        const message = readResponseError(payload, '读取七期设置失败');
        setLoadError(message);
        return { ok: false, values: valuesRef.current, error: message };
      }
      // 缺失 phase7 分区时回落安全默认
      const next = createPhase7SettingsFormValues(
        readPhase7Section(payload.settings),
      );
      setValuesState(next);
      setBaseline(next);
      setLastSaveSucceeded(false);
      setSaveError(null);
      return { ok: true, values: next, error: null };
    } catch (error) {
      // 传输异常说明
      const message = toErrorMessage(error, '读取七期设置失败');
      setLoadError(message);
      return { ok: false, values: valuesRef.current, error: message };
    } finally {
      setLoading(false);
    }
  }, [execute]);

  /** 保存设置：校验通过后写入 capabilities.phase7 */
  const save = useCallback(
    async (
      nextValues?: Phase7SettingsFormValues,
    ): Promise<Phase7SettingsSaveResult> => {
      // 本次保存目标值
      const target = nextValues ?? valuesRef.current;
      // 校验错误映射
      const errors = validatePhase7SettingsForm(target);
      if (Object.keys(errors).length > 0) {
        setSaveError('存在未通过校验的设置');
        setLastSaveSucceeded(false);
        return { ok: false, error: '存在未通过校验的设置', errors };
      }
      // 归一化设置
      const normalized = buildPhase7SettingsFromForm(target);
      // 归一化扁平值
      const normalizedValues = createPhase7SettingsFormValues(normalized);
      setSaving(true);
      setSaveError(null);
      setLastSaveSucceeded(false);
      try {
        // 写入设置补丁
        const response = await execute({
          data: {
            action: 'set',
            settings: { capabilities: { phase7: normalized } },
          },
        });
        // 服务端响应体
        const payload = response.data;
        if (!isPlainRecord(payload) || payload.ok !== true) {
          // 服务端失败说明
          const message = readResponseError(payload, '保存七期设置失败');
          setSaveError(message);
          return { ok: false, error: message, errors: {}, values: normalizedValues };
        }
        setValuesState(normalizedValues);
        setBaseline(normalizedValues);
        setLastSaveSucceeded(true);
        return { ok: true, error: null, values: normalizedValues };
      } catch (error) {
        // 传输异常说明
        const message = toErrorMessage(error, '保存七期设置失败');
        setSaveError(message);
        return { ok: false, error: message, errors: {}, values: normalizedValues };
      } finally {
        setSaving(false);
      }
    },
    [execute],
  );

  /** 更新单个字段值 */
  const setValue = useCallback((path: string, value: Phase7SettingValue) => {
    setValuesState((prev) => ({ ...prev, [path]: value }));
    setSaveError(null);
    setLastSaveSucceeded(false);
  }, []);

  /** 批量更新字段值 */
  const setValues = useCallback((patch: Phase7SettingsFormValues) => {
    setValuesState((prev) => mergePhase7SettingsFormValues(prev, patch));
    setSaveError(null);
    setLastSaveSucceeded(false);
  }, []);

  /** 重置到最近一次加载或保存基线 */
  const reset = useCallback(() => {
    setValuesState({ ...baselineRef.current });
    setSaveError(null);
    setLastSaveSucceeded(false);
  }, []);

  /** 重置为安全默认值 */
  const resetToDefaults = useCallback(() => {
    setValuesState({ ...PHASE7_SETTINGS_DEFAULT_VALUES });
    setSaveError(null);
    setLastSaveSucceeded(false);
  }, []);

  /** 主动校验当前表单 */
  const validate = useCallback(() => validatePhase7SettingsForm(valuesRef.current), []);

  // 加载函数镜像，供自动加载 effect 调用
  const loadRef = useRef(load);
  loadRef.current = load;

  useEffect(() => {
    if (!auto) {
      return;
    }
    void loadRef.current();
  }, [auto]);

  // 当前校验错误
  const errors = useMemo(() => validatePhase7SettingsForm(values), [values]);
  // 归一化设置
  const normalized = useMemo(() => buildPhase7SettingsFromForm(values), [values]);
  // 是否存在未保存修改
  const dirty = useMemo(() => !isPhase7SettingsFormEqual(values, baseline), [values, baseline]);

  return useMemo(
    () => ({
      sections: PHASE7_SETTINGS_SECTIONS,
      fields: PHASE7_SETTINGS_FIELDS,
      values,
      normalized,
      errors,
      dirty,
      loading,
      saving,
      loadError,
      saveError,
      lastSaveSucceeded,
      load,
      save,
      reset,
      resetToDefaults,
      setValue,
      setValues,
      validate,
    }),
    [
      values, normalized, errors, dirty, loading, saving, loadError, saveError,
      lastSaveSucceeded, load, save, reset, resetToDefaults, setValue, setValues,
      validate,
    ],
  );
}
