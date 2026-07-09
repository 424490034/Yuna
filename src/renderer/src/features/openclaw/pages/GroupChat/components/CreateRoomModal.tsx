/**
 * 创建房间弹窗组件
 * 使用项目 Modal + Form 组件
 * 包含房间名称、关联公司字段
 */
import { useCallback, useEffect, useMemo } from 'react';
import { Modal } from '../../../../../components/Modal';
import { Form } from '../../../../../components/Form';
import { useRoomCreate, useCompanyList } from '../../../apis';
import { useRoomStore } from '../stores/roomStore';
import { useCompanyStore } from '../stores/companyStore';
import { useMessage } from '../../../../../hooks/useMessage';
import type { CreateRoomParams } from '../types/room';
import { Input, Select } from 'antd';

/* 组件属性 */
interface CreateRoomModalProps {
  /* 是否显示弹窗 */
  open: boolean;
  /* 关闭弹窗回调 */
  onClose: () => void;
}

/* 表单值类型 */
interface FormValues {
  /* 房间名称 */
  name: string;
  /* 房间描述 */
  description: string;
  /* 关联公司ID */
  companyId: string | undefined;
}

/* 创建房间弹窗组件 */
export function CreateRoomModal({ open, onClose }: CreateRoomModalProps) {
  /* 消息提示 */
  const { success, error: showError } = useMessage();

  /* 创建房间 API */
  const [, createRoomFetch] = useRoomCreate();

  /* Store 操作 */
  const addRoom = useRoomStore((s) => s.addRoom);

  /* 公司Store */
  const companies = useCompanyStore((s) => s.companies);
  const setCompanies = useCompanyStore((s) => s.setCompanies);
  const setTotal = useCompanyStore((s) => s.setTotal);

  /* 公司列表 API */
  const [, companyListFetch] = useCompanyList();

  /* 弹窗打开时加载公司列表 */
  useEffect(() => {
    if (open && companies.length === 0) {
      companyListFetch({
        data: { page: 1, pageSize: 100, keyword: null, status: null },
      }).then((res) => {
        const data = res?.data?.data;
        if (data) {
          setCompanies(data.companies ?? []);
          setTotal(data.total ?? 0);
        }
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, companies.length]);

  /* 公司选项列表 */
  const companyOptions = useMemo(
    () =>
      companies.map((c) => ({
        value: c.id,
        label: `${c.icon ?? '🏢'} ${c.name}`,
      })),
    [companies],
  );

  /* 表单实例 */
  const [form] = Form.useForm<FormValues>();

  /* 表单初始值 */
  const initialValues = useMemo<FormValues>(
    () => ({
      name: '',
      description: '',
      companyId: undefined,
    }),
    [],
  );

  /* 提交创建房间 */
  const handleFinish = useCallback(
    async (values: FormValues) => {
      try {
        const params: CreateRoomParams = {
          name: values.name,
          description: values.description,
          companyId: values.companyId ?? null,
          config: {},
        };
        const res = await createRoomFetch({ data: params });
        /* 检查API返回的业务状态码 */
        if (res?.data?.success && res?.data?.data) {
          addRoom(res.data.data);
          success('房间创建成功');
          form.resetFields();
          onClose();
        } else {
          /* API返回业务错误，展示错误信息 */
          const errMsg = res?.data?.error?.message ?? '服务器未返回有效数据';
          showError(`创建失败: ${errMsg}`);
        }
      } catch (err) {
        showError(`创建失败: ${String(err)}`);
      }
    },
    [createRoomFetch, addRoom, success, showError, form, onClose],
  );

  /* 取消关闭弹窗 */
  const handleCancel = useCallback(() => {
    form.resetFields();
    onClose();
  }, [form, onClose]);

  return (
    <Modal
      title="创建群聊房间"
      open={open}
      onCancel={handleCancel}
      footer={null}
      destroyOnHidden
    >
      <Form<FormValues>
        form={form}
        initialValues={initialValues}
        onFinish={handleFinish}
        shouldShowFooter
        cancelProps={{ onClick: handleCancel }}
      >
        {/* 房间名称 */}
        <Form.Item
          name="name"
          label="房间名称"
          rules={[
            { required: true, message: '请输入房间名称' },
            { max: 50, message: '房间名称不能超过50个字符' },
            { min: 1, message: '房间名称不能为空' },
          ]}
        >
          <Input placeholder="请输入房间名称" maxLength={50} showCount />
        </Form.Item>

        {/* 房间描述 */}
        <Form.Item name="description" label="房间描述">
          <Input placeholder="请输入房间描述（选填）" maxLength={200} />
        </Form.Item>

        {/* 关联公司 */}
        <Form.Item name="companyId" label="关联公司">
          <Select
            placeholder="选择关联公司（选填）"
            options={companyOptions}
            allowClear
          />
        </Form.Item>
      </Form>
    </Modal>
  );
}
