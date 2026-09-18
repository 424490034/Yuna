// info 自定义工具管理组件（列表 + 添加/编辑/删除对话框）
// info customTools 为全局数据，独立于当前选中工具；编辑 = remove + add 两调（复用后端 add 校验权威）
import { useCallback, useMemo, useState } from 'react';
import { Button, Form } from 'antd';
import { DeleteOutlined, EditOutlined, PlusOutlined } from '@ant-design/icons';
import { useI18n } from '../../../i18n';
import {
  useBinaryPreferenceQuery,
  useCustomToolAdd,
  useCustomToolRemove,
} from '../../../apis/binary';
import { useAntdStatic } from './useAntdStatic';
import { CustomToolDialog } from './dialogs/CustomToolDialog';
import { validateBinaryToolDefinition } from '../../../../../../../../../shared/data/presets/binaryTools';
import { CODE_CLI_TOOL_PRESETS } from '../../../../../../../../../shared/data/presets/codeCliTools';
import type { CustomToolDefinition } from '../../../../../../../../../shared/types/binary';
import {
  AddButton,
  CustomToolSection,
  EmptyHint,
  RowActions,
  SectionHeader,
  SectionTitle,
  ToolInfo,
  ToolKey,
  ToolList,
  ToolName,
  ToolRow,
} from './customToolManager.styles';

// info 自定义工具管理组件 props
interface CustomToolManagerProps {
  // info 自定义工具增删改完成后通知父级刷新（联动侧栏自定义工具行）
  onCustomToolsChanged?: () => void;
  // info 弹窗/确认框挂载容器（独立窗口内挂到窗口容器，未传时走 antd 默认）
  containerEl?: HTMLElement | null;
}

// info 自定义工具管理组件
export function CustomToolManager({ onCustomToolsChanged, containerEl }: CustomToolManagerProps) {
  // info i18n 翻译函数
  const { t } = useI18n();
  // info 上下文化 message/modal 句柄（确认框替代旧自定义 confirm 组件）
  const { message, modal } = useAntdStatic();
  // info 二进制偏好查询（customTools 数据源；manual:false 自动首查）
  const [{ data }, refresh] = useBinaryPreferenceQuery();
  // info 添加/删除自定义工具请求函数
  const [, addTool] = useCustomToolAdd();
  const [, removeTool] = useCustomToolRemove();
  // info 自定义工具列表（后端偏好数据，无数据时回退空数组）
  const customTools = useMemo(() => data?.data?.customTools ?? [], [data]);
  // info 对话框可见
  const [formOpen, setFormOpen] = useState(false);
  // info 正在编辑的工具（null = 添加模式）
  const [editing, setEditing] = useState<CustomToolDefinition | null>(null);
  // info 请求忙态（提交/删除期间禁用交互，防止重复请求）
  const [busy, setBusy] = useState(false);
  // info 表单实例
  const [form] = Form.useForm<CustomToolDefinition>();

  // info 打开添加对话框（清空表单）
  const openAdd = useCallback(() => {
    setEditing(null);
    form.resetFields();
    setFormOpen(true);
  }, [form]);

  // info 打开编辑对话框（回显旧值）
  const openEdit = useCallback((tool: CustomToolDefinition) => {
    setEditing(tool);
    form.setFieldsValue(tool);
    setFormOpen(true);
  }, [form]);

  // info 关闭对话框（忙态禁止关闭，避免请求中途退出）
  const closeDialog = useCallback(() => {
    if (busy) return;
    setFormOpen(false);
    setEditing(null);
  }, [busy]);

  // info 表单提交（添加或编辑；编辑 = remove + add 两调，顺序不可颠倒）
  const handleSubmit = useCallback(
    async (values: CustomToolDefinition) => {
      // info 语法预检（UX 前置，最终以后端 add 校验为准）
      try {
        validateBinaryToolDefinition(values);
      } catch {
        message.error(t('settings.codeCli.dialog.customTool.invalidDefinition'));
        return;
      }
      // info 与内置工具 id 冲突预检（前端自守）
      if (CODE_CLI_TOOL_PRESETS.some((preset) => preset.id === values.name)) {
        message.error(t('settings.codeCli.dialog.customTool.presetConflict'));
        return;
      }
      // info 重名预检（编辑且未改名时排除自身）
      if (
        customTools.some(
          (tool) => tool.name === values.name && tool.name !== editing?.name,
        )
      ) {
        message.error(t('settings.codeCli.dialog.customTool.duplicateName'));
        return;
      }
      setBusy(true);
      try {
        if (editing) {
          // info 编辑：先按旧名删除，再按新定义添加（后端 add 校验权威）
          const removeRes = await removeTool({ data: { name: editing.name } });
          if (!removeRes.data?.data?.ok) {
            message.error(removeRes.data?.data?.message ?? t('settings.codeCli.dialog.customTool.removeFailed'));
            return;
          }
          const addRes = await addTool({ data: values });
          if (!addRes.data?.data?.ok) {
            // info add 失败：旧定义已删除，对话框保持打开供用户重加
            message.error(addRes.data?.data?.message ?? t('settings.codeCli.dialog.customTool.saveFailedOldRemoved'));
            return;
          }
          message.success(t('settings.codeCli.dialog.customTool.saveSucceeded'));
        } else {
          // info 添加：直接调后端 add
          const res = await addTool({ data: values });
          if (!res.data?.data?.ok) {
            message.error(res.data?.data?.message ?? t('settings.codeCli.dialog.customTool.addFailed'));
            return;
          }
          message.success(t('settings.codeCli.dialog.customTool.addSucceeded'));
        }
        await refresh();
        // info 通知父级刷新（联动侧栏自定义工具行）
        onCustomToolsChanged?.();
        setFormOpen(false);
        setEditing(null);
      } catch {
        message.error(t('settings.codeCli.dialog.customTool.opFailed'));
      } finally {
        setBusy(false);
      }
    },
    [customTools, editing, addTool, removeTool, refresh, onCustomToolsChanged, message, t],
  );

  // info 删除自定义工具（确认后调用后端 remove 并刷新）
  const handleDelete = useCallback(
    (name: string) => {
      modal.confirm({
        title: t('settings.codeCli.dialog.customTool.deleteConfirmTitle', { name }),
        content: t('settings.codeCli.dialog.customTool.deleteConfirmDesc'),
        okText: t('settings.codeCli.dialog.customTool.delete'),
        okType: 'danger',
        cancelText: t('settings.codeCli.panel.cancelText'),
        // info 挂载到当前窗口容器内，避免被其他窗口遮挡；className 接入设置页主题配色
        getContainer: containerEl ?? undefined,
        className: 'codecli-confirm-theme',
        onOk: async () => {
          setBusy(true);
          try {
            const res = await removeTool({ data: { name } });
            if (!res.data?.data?.ok) {
              message.error(res.data?.data?.message ?? t('settings.codeCli.dialog.customTool.removeFailed'));
              return;
            }
            message.success(t('settings.codeCli.dialog.customTool.deleteSucceeded'));
            await refresh();
            // info 通知父级刷新（联动侧栏自定义工具行）
            onCustomToolsChanged?.();
          } catch {
            message.error(t('settings.codeCli.dialog.customTool.removeFailed'));
          } finally {
            setBusy(false);
          }
        },
      });
    },
    [modal, message, t, removeTool, refresh, containerEl, onCustomToolsChanged],
  );

  // info 对话框标题（编辑回显名称 / 添加）
  const dialogTitle = editing
    ? t('settings.codeCli.dialog.customTool.editTitle', { name: editing.name })
    : t('settings.codeCli.dialog.customTool.addTitle');

  return (
    <CustomToolSection>
      <SectionHeader>
        <SectionTitle>{t('settings.codeCli.dialog.customTool.title')}</SectionTitle>
      </SectionHeader>

      {customTools.length === 0 ? (
        // info 空态提示
        <EmptyHint>{t('settings.codeCli.dialog.customTool.empty')}</EmptyHint>
      ) : (
        // info 自定义工具列表
        <ToolList>
          {customTools.map((tool) => (
            <ToolRow key={tool.name}>
              <ToolInfo>
                <ToolName>{tool.name}</ToolName>
                <ToolKey>
                  {tool.tool}
                  {tool.requestedVersion ? ` @ ${tool.requestedVersion}` : ''}
                </ToolKey>
              </ToolInfo>
              <RowActions>
                {/* info 编辑按钮（打开编辑对话框回显旧值） */}
                <Button
                  size="small"
                  icon={<EditOutlined />}
                  disabled={busy}
                  onClick={() => openEdit(tool)}
                >
                  {t('settings.codeCli.dialog.customTool.edit')}
                </Button>
                {/* info 删除按钮（确认后调用后端 remove） */}
                <Button
                  size="small"
                  danger
                  icon={<DeleteOutlined />}
                  disabled={busy}
                  onClick={() => handleDelete(tool.name)}
                >
                  {t('settings.codeCli.dialog.customTool.delete')}
                </Button>
              </RowActions>
            </ToolRow>
          ))}
        </ToolList>
      )}

      {/* info 添加自定义工具入口（虚线通栏，对齐添加供应商先例） */}
      <AddButton size="small" icon={<PlusOutlined />} onClick={openAdd}>
        {t('settings.codeCli.dialog.customTool.add')}
      </AddButton>

      {/* info 添加/编辑自定义工具对话框（展示组件，表单实例与提交逻辑留在本组件） */}
      <CustomToolDialog
        open={formOpen}
        title={dialogTitle}
        busy={busy}
        form={form}
        submitText={editing ? t('settings.codeCli.dialog.customTool.save') : t('settings.codeCli.dialog.customTool.addSubmit')}
        onCancel={closeDialog}
        onFinish={handleSubmit}
        containerEl={containerEl}
      />
    </CustomToolSection>
  );
}
