import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import { Spin } from 'antd';
import { Form } from '../../../../components/Form';
import { useWallpaperAttachConfigContext } from '../../providers/useWallpaperAttachConfig';
import {
  WallpaperAttachConfigType,
  DefaultWallpaperAttachConfig,
} from '../../../../../../main/utils/nodeServer/types/desktopWallpaper/wallpaperAttachConfig';
import type { WindowsVersionInfo } from '../../../../../../main/types/native';
import {
  computeVisibility,
  computeDisabledState,
  computeForcedValues,
} from './utils/configConstraints';
import { useMessage } from '../../../../hooks/useMessage';
import { Wrapper, LoadingWrapper } from './components/Styles';
import { DesktopLayerConfig } from './components/DesktopLayerConfig';
import { WindowAppearanceConfig } from './components/WindowAppearanceConfig';
import { WallpaperPatternConfig } from './components/WallpaperPatternConfig';
import { SmartPerformanceConfig } from './components/SmartPerformanceConfig';
import { AutoPauseConfig } from './components/AutoPauseConfig';
import { WallpaperVolumeConfig } from './components/WallpaperVolumeConfig';
import { TaskbarAccentConfig } from './components/TaskbarAccentConfig';
import { TaskbarInsetsConfig } from './components/TaskbarInsetsConfig';
import { WallpaperShortcutConfig } from './components/WallpaperShortcutConfig';
import { DiagnosticPanel } from './components/DiagnosticPanel';
import { SettingsActionFooter } from './components/SettingsActionFooter';

// info 快捷键生效范围由独立组件即时保存, 不参与壁纸设置表单提交
// info 避免表单中的旧值覆盖刚刚保存的生效范围
const omitShortcutScope = (
  config: WallpaperAttachConfigType,
): Partial<WallpaperAttachConfigType> => {
  const {
    shortcutScopeAll: _shortcutScopeAll,
    shortcutScopeWindows: _shortcutScopeWindows,
    ...rest
  } = config;

  return rest;
};

// info 构建底部保存 payload：剔除生效窗口字段并补齐强制配置值
// info 生效窗口由独立下拉即时保存维护，表单中的旧快照混入 payload 会覆盖刚保存的新值
export const buildSavePayload = (
  formConfig: WallpaperAttachConfigType,
  winVersion: WindowsVersionInfo | null,
): Partial<WallpaperAttachConfigType> => {
  const {
    shortcutScopeAll: _shortcutScopeAll,
    shortcutScopeWindows: _shortcutScopeWindows,
    ...rest
  } = formConfig;
  const forced = computeForcedValues(
    rest as WallpaperAttachConfigType,
    winVersion,
  );

  return { ...rest, ...forced };
};

// info 计算远端配置回灌到表单的 payload：保存动作后的首次回流跳过
export const resolveFormSyncPayload = (
  skip: boolean,
  config: WallpaperAttachConfigType,
): Partial<WallpaperAttachConfigType> | null => {
  if (skip) {
    return null;
  }

  return omitShortcutScope(config);
};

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

  // info 壁纸设置表单实例
  const [form] = Form.useForm<WallpaperAttachConfigType>();

  // info 保存动作后的回灌跳过标记：保存返回的远端快照不覆盖表单未提交修改
  const skipFormSyncRef = useRef(false);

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
    const payload = resolveFormSyncPayload(
      skipFormSyncRef.current,
      normalizedAttachConfig,
    );
    skipFormSyncRef.current = false;

    if (payload) {
      form.setFieldsValue(payload);
    }
  }, [form, normalizedAttachConfig]);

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
    await submitShortcutDrafts();

    try {
      const config = getForcedFormConfig();
      await handleSaveConfig(config);
      // info 成功后的远端快照回流跳过，保留表单未提交修改
      skipFormSyncRef.current = true;
      success('配置已保存');
    } catch {
      // info 保存失败保留回灌机会
      skipFormSyncRef.current = false;
      error('保存失败');
    }
  }, [getForcedFormConfig, handleSaveConfig, success, error, submitShortcutDrafts]);

  // info 应用配置
  const onApply = useCallback(async () => {
    await submitShortcutDrafts();

    try {
      const config = getForcedFormConfig();
      await handleApplyConfig(config);
      // info 成功后的远端快照回流跳过，保留表单未提交修改
      skipFormSyncRef.current = true;
      success('配置已应用，窗口正在重建...');
    } catch {
      // info 应用失败保留回灌机会
      skipFormSyncRef.current = false;
      error('应用失败');
    }
  }, [getForcedFormConfig, handleApplyConfig, success, error, submitShortcutDrafts]);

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
        <WallpaperPatternConfig
          config={editConfig}
          visibility={visibility}
          disabledState={disabledState}
        />
        <DesktopLayerConfig config={editConfig} disabledState={disabledState} />
        <WindowAppearanceConfig
          config={editConfig}
          visibility={visibility}
          disabledState={disabledState}
        />
        <SmartPerformanceConfig
          config={editConfig}
          visibility={visibility}
          disabledState={disabledState}
        />
        <AutoPauseConfig
          config={editConfig}
          visibility={visibility}
          disabledState={disabledState}
        />
        <WallpaperVolumeConfig
          config={editConfig}
          visibility={visibility}
          disabledState={disabledState}
        />
        <TaskbarAccentConfig
          visibility={visibility}
          disabledState={disabledState}
        />
        <TaskbarInsetsConfig
          visibility={visibility}
          disabledState={disabledState}
        />
        <WallpaperShortcutConfig onDraftSubmitReady={handleDraftSubmitReady} />
        <DiagnosticPanel
          onDiagnostic={handleDiagnostic}
          onReset={onReset}
          resetDisabled={currentPerformanceMode === 'powerSaving'}
          onSuccess={success}
          onError={error}
        />
        <SettingsActionFooter
          rebuilding={rebuilding}
          onSave={onSave}
          onApply={onApply}
        />
      </Form>
    </Wrapper>
  );
};
