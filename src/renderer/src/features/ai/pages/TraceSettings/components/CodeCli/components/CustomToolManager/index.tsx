// info 自定义工具管理组件（列表 + 添加/编辑/删除对话框）
// info customTools 为全局数据，独立于当前选中工具；编辑 = remove + add 两调（复用后端 add 校验权威）
import { useCallback, useMemo, useState } from 'react';
import { Button, Form, message } from 'antd';
import { DeleteOutlined, EditOutlined, PlusOutlined } from '@ant-design/icons';
import { confirm } from '../../../../../../../../components/confirm';
import { useWindowWrapperConfigContext } from '../../../../../../../../providers/windowWrapperConfig';
import {
  useBinaryPreferenceQuery,
  useCustomToolAdd,
  useCustomToolRemove,
} from '../../../../../../../../apis/aiRuntime/binary';
import { validateBinaryToolDefinition } from '../../../../../../../../../../shared/data/presets/binaryTools';
import { CODE_CLI_TOOL_PRESETS } from '../../../../../../../../../../shared/data/presets/codeCliTools';
import type { CustomToolDefinition } from '../../../../../../../../../../shared/types/binary';
import { CustomToolDialog } from './CustomToolDialog';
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
} from './styles';

interface CustomToolManagerProps {
  /** info 自定义工具增删改完成后通知父级刷新（联动侧栏自定义工具行） */
  onCustomToolsChanged?: () => void;
}

/** 自定义工具管理组件 */
export function CustomToolManager({ onCustomToolsChanged }: CustomToolManagerProps) {
  // info 当前窗口容器 id（确认框挂载到窗口内，避免被其他窗口遮挡）
  const { containerId } = useWindowWrapperConfigContext();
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
        message.error('工具定义格式不正确，请检查工具名与工具标识');
        return;
      }
      // info 与内置工具 id 冲突预检（前端自守）
      if (CODE_CLI_TOOL_PRESETS.some((preset) => preset.id === values.name)) {
        message.error('工具名与内置工具冲突，请更换名称');
        return;
      }
      // info 重名预检（编辑且未改名时排除自身）
      if (
        customTools.some(
          (tool) => tool.name === values.name && tool.name !== editing?.name,
        )
      ) {
        message.error('已存在同名自定义工具，请更换名称');
        return;
      }
      setBusy(true);
      try {
        if (editing) {
          // info 编辑：先按旧名删除，再按新定义添加（后端 add 校验权威）
          const removeRes = await removeTool({ data: { name: editing.name } });
          if (!removeRes.data?.data?.ok) {
            message.error(removeRes.data?.data?.message ?? '删除失败');
            return;
          }
          const addRes = await addTool({ data: values });
          if (!addRes.data?.data?.ok) {
            // info add 失败：旧定义已删除，对话框保持打开供用户重加
            message.error(addRes.data?.data?.message ?? '保存失败，旧定义已删除，请重新添加');
            return;
          }
          message.success('保存成功');
        } else {
          // info 添加：直接调后端 add
          const res = await addTool({ data: values });
          if (!res.data?.data?.ok) {
            message.error(res.data?.data?.message ?? '添加失败');
            return;
          }
          message.success('添加成功');
        }
        await refresh();
        // info 通知父级刷新（联动侧栏自定义工具行）
        onCustomToolsChanged?.();
        setFormOpen(false);
        setEditing(null);
      } catch {
        message.error('操作失败');
      } finally {
        setBusy(false);
      }
    },
    [customTools, editing, addTool, removeTool, refresh, onCustomToolsChanged],
  );

  // info 删除自定义工具（确认后调用后端 remove 并刷新）
  const handleDelete = useCallback(
    (name: string) => {
      confirm({
        title: `删除自定义工具 ${name}`,
        content: '删除后该自定义工具将不可用，是否继续？',
        okText: '删除',
        okType: 'danger',
        cancelText: '取消',
        containerId,
        onOk: async () => {
          setBusy(true);
          try {
            const res = await removeTool({ data: { name } });
            if (!res.data?.data?.ok) {
              message.error(res.data?.data?.message ?? '删除失败');
              return;
            }
            message.success('删除成功');
            await refresh();
            // info 通知父级刷新（联动侧栏自定义工具行）
            onCustomToolsChanged?.();
          } catch {
            message.error('删除失败');
          } finally {
            setBusy(false);
          }
        },
      });
    },
    [removeTool, refresh, containerId, onCustomToolsChanged],
  );

  // info 对话框标题（编辑回显名称 / 添加）
  const dialogTitle = editing ? `编辑自定义工具 ${editing.name}` : '添加自定义工具';

  return (
    <CustomToolSection>
      <SectionHeader>
        <SectionTitle>自定义工具</SectionTitle>
      </SectionHeader>

      {customTools.length === 0 ? (
        // info 空态提示
        <EmptyHint>暂无自定义工具，点击「添加自定义工具」创建</EmptyHint>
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
                  编辑
                </Button>
                {/* info 删除按钮（确认后调用后端 remove） */}
                <Button
                  size="small"
                  danger
                  icon={<DeleteOutlined />}
                  disabled={busy}
                  onClick={() => handleDelete(tool.name)}
                >
                  删除
                </Button>
              </RowActions>
            </ToolRow>
          ))}
        </ToolList>
      )}

      {/* info 添加自定义工具入口（虚线通栏，对齐添加供应商先例） */}
      <AddButton size="small" icon={<PlusOutlined />} onClick={openAdd}>
        添加自定义工具
      </AddButton>

      {/* info 添加/编辑自定义工具对话框（展示组件，表单实例与提交逻辑留在本组件） */}
      <CustomToolDialog
        open={formOpen}
        title={dialogTitle}
        busy={busy}
        form={form}
        submitText={editing ? '保存' : '添加'}
        onCancel={closeDialog}
        onFinish={handleSubmit}
      />
    </CustomToolSection>
  );
}
