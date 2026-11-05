import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Spin } from 'antd';
import { Form } from '../../../../components/Form';
import { useWallpaperAttachConfigContext } from '../../providers/useWallpaperAttachConfig';
import {
  WallpaperAttachConfigType,
  DefaultWallpaperAttachConfig,
} from '../../../../../../main/utils/nodeServer/types/desktopWallpaper/wallpaperAttachConfig';
import {
  computeVisibility,
  computeDisabledState,
  computeForcedValues,
} from './utils/configConstraints';
import {
  buildSavePayload,
  omitShortcutScope,
} from './utils/formSync';
import { useFormSyncGuard } from './hooks/useFormSyncGuard';
import { useMessage } from '../../../../hooks/useMessage';
import { Wrapper, LoadingWrapper } from './components/Styles';
import { WallpaperSettingsFields } from './components/WallpaperSettingsFields';
import { DiagnosticPanel } from './components/DiagnosticPanel';
import { SettingsActionFooter } from './components/SettingsActionFooter';

export const WallpaperSettingsPage = () => {
  const {
    attachConfig,
    loading,
    rebuilding,
    winVersion,
    handleSaveConfig,
    handleApplyConfig,
    handleDiagnostic,
  } = useWallpaperAttachConfigContext();

  const { success, error } = useMessage();

  // info 保存/应用请求进行中（期间底部按钮展示 loading 并禁用）
  const [saving, setSaving] = useState(false);

  // info 壁纸设置表单实例
  const [form] = Form.useForm<WallpaperAttachConfigType>();

  // info 表单回灌守卫：保存动作后的首次远端快照不覆盖表单未提交修改
  const { markSkip, resetSkip, consumeSkip, startFallback } =
    useFormSyncGuard();

  // info 快捷键草稿统一提交函数引用
  const draftSubmitAllRef = useRef<(() => Promise<void>) | null>(null);

  // info 接收快捷键组件注册的草稿统一提交函数
  const handleDraftSubmitReady = useCallback(
    (submitAll: () => Promise<void>) => {
      draftSubmitAllRef.current = submitAll;
    },
    [],
  );

  // info 当前性能模式监听值
  const performanceMode = Form.useWatch('performanceMode', {
    form,
    preserve: true,
  });

  // info 当前表单配置监听值
  const watchedConfig = Form.useWatch([], {
    form,
    preserve: true,
  }) as WallpaperAttachConfigType | undefined;

  // info 应用强制配置后的远端配置
  const normalizedAttachConfig = useMemo(() => {
    const forced = computeForcedValues(attachConfig, winVersion);
    return { ...attachConfig, ...forced };
  }, [attachConfig, winVersion]);

  // info 当前编辑配置
  const editConfig = useMemo(() => {
    return { ...normalizedAttachConfig, ...watchedConfig };
  }, [normalizedAttachConfig, watchedConfig]);

  // info 当前性能模式
  const currentPerformanceMode = performanceMode ?? editConfig.performanceMode;

  // info 同步远端配置到表单
  // info 保存动作触发的快照回流被跳过；仅首次挂载与外部真变更同步
  useEffect(() => {
    if (consumeSkip()) {
      return;
    }

    form.setFieldsValue(omitShortcutScope(normalizedAttachConfig));
  }, [consumeSkip, form, normalizedAttachConfig]);

  // info 同步表单强制配置值
  useEffect(() => {
    if (!watchedConfig) {
      return;
    }
    const forced = computeForcedValues(editConfig, winVersion);
    const shouldUpdate = Object.entries(forced).some(([key, value]) => {
      const configKey = key as keyof WallpaperAttachConfigType;
      return editConfig[configKey] !== value;
    });
    if (!shouldUpdate) {
      return;
    }
    form.setFieldsValue(forced);
  }, [editConfig, form, watchedConfig, winVersion]);

  // info 计算可见性
  const visibility = useMemo(() => computeVisibility(winVersion), [winVersion]);

  // info 计算禁用状态
  const disabledState = useMemo(
    () => computeDisabledState(editConfig, winVersion),
    [editConfig, winVersion],
  );

  // info 获取应用强制值后的表单配置（已剔除生效窗口字段）
  const getForcedFormConfig = useCallback(() => {
    const formConfig = form.getFieldsValue(true) as WallpaperAttachConfigType;
    return buildSavePayload(formConfig, winVersion);
  }, [form, winVersion]);

  // info 顺带提交未保存的快捷键草稿，失败不阻断主流程
  const submitShortcutDrafts = useCallback(async () => {
    try {
      await draftSubmitAllRef.current?.();
    } catch {
      error('快捷键草稿保存失败');
    }
  }, [error]);

  // info 保存配置
  const onSave = useCallback(async () => {
    setSaving(true);

    try {
      await submitShortcutDrafts();

      const config = getForcedFormConfig();
      // info 请求前同步置位：远端快照可能在请求过程中回流并触发回灌
      markSkip();
      await handleSaveConfig(config);
      // info 请求结算后才启动兜底，避免长请求期间提前解除守卫
      startFallback();
      success('配置已保存');
    } catch {
      // info 保存失败保留回灌机会
      resetSkip();
      error('保存失败');
    } finally {
      setSaving(false);
    }
  }, [
    getForcedFormConfig,
    handleSaveConfig,
    success,
    error,
    submitShortcutDrafts,
    markSkip,
    resetSkip,
    startFallback,
  ]);

  // info 应用配置
  const onApply = useCallback(async () => {
    setSaving(true);

    try {
      await submitShortcutDrafts();

      const config = getForcedFormConfig();
      // info 请求前同步置位：重建窗口的等待期间远端快照可能回流并触发回灌
      markSkip();
      await handleApplyConfig(config);
      // info 请求结算后才启动兜底，避免重建等待期间提前解除守卫
      startFallback();
      success('配置已应用，窗口正在重建...');
    } catch {
      // info 应用失败保留回灌机会
      resetSkip();
      error('应用失败');
    } finally {
      setSaving(false);
    }
  }, [
    getForcedFormConfig,
    handleApplyConfig,
    success,
    error,
    submitShortcutDrafts,
    markSkip,
    resetSkip,
    startFallback,
  ]);

  // info 恢复默认配置
  const onReset = useCallback(async () => {
    try {
      const forced = computeForcedValues(
        DefaultWallpaperAttachConfig,
        winVersion,
      );
      const defaults = { ...DefaultWallpaperAttachConfig, ...forced };
      await handleSaveConfig(defaults);
      form.setFieldsValue(omitShortcutScope(defaults));
      success('已恢复默认配置');
    } catch {
      error('恢复默认失败');
    }
  }, [form, handleSaveConfig, success, error, winVersion]);

  if (loading) {
    return (
      <Wrapper>
        <LoadingWrapper>
          <Spin />
        </LoadingWrapper>
      </Wrapper>
    );
  }

  return (
    <Wrapper>
      <Form
        form={form}
        component={false}
        initialValues={normalizedAttachConfig}
        shouldShowFooter={false}
      >
        <WallpaperSettingsFields
          config={editConfig}
          visibility={visibility}
          disabledState={disabledState}
          onDraftSubmitReady={handleDraftSubmitReady}
        />
        <DiagnosticPanel
          onDiagnostic={handleDiagnostic}
          onReset={onReset}
          resetDisabled={currentPerformanceMode === 'powerSaving'}
          onSuccess={success}
          onError={error}
        />
        <SettingsActionFooter
          rebuilding={rebuilding}
          saving={saving}
          onSave={onSave}
          onApply={onApply}
        />
      </Form>
    </Wrapper>
  );
};
