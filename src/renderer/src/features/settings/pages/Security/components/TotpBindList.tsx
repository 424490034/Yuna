import { useCallback, useState } from 'react';
import { Button, Tooltip, Popconfirm } from 'antd';
import {
  SafetyCertificateOutlined,
  DeleteOutlined,
  ClockCircleOutlined,
  LoadingOutlined,
  SafetyOutlined,
} from '@ant-design/icons';
import { useMessage } from '../../../../../hooks/useMessage';
import { useTotpDeleteBind } from '../../../../../apis/totp';
import { useWindowWrapperConfigContext } from '../../../../../providers/windowWrapperConfig';
import {
  BindRow,
  BindIcon,
  BindInfo,
  BindTitleRow,
  BindName,
  BindMeta,
  BindDate,
  CardActions,
  StatusTag,
  EmptyState,
  EmptyIcon,
  EmptyTitle,
  EmptyDescription,
  Panel,
  PanelHeader,
  PanelTitle,
  PanelCount,
  RowList,
} from '../styles';
import type { TotpBind } from './types';

/** 绑定列表属性 */
type TotpBindListProps = {
  binds: TotpBind[];
  loading?: boolean;
  onVerify: (bind: TotpBind) => void;
  onChanged: () => void;
};

/** 格式化创建时间为日期 */
const formatCreatedAt = (createdAt: string): string => {
  const date = new Date(createdAt);
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};

/** 绑定列表 — 以清晰列表展示已绑定项，提供核验/销毁操作 */
export const TotpBindList = ({
  binds,
  loading,
  onVerify,
  onChanged,
}: TotpBindListProps) => {
  const { success, error } = useMessage();

  /** 当前窗口容器 id，用于 Popconfirm 挂载 */
  const { containerId } = useWindowWrapperConfigContext();

  const [, deleteFetch] = useTotpDeleteBind();

  /** 正在销毁的档案 id，用于按钮 loading */
  const [deletingId, setDeletingId] = useState<string | null>(null);

  /** Popconfirm 挂载节点 — 当前窗口容器（antd v6 使用 getPopupContainer） */
  const popContainer = useCallback(
    () => document.getElementById(containerId) ?? document.body,
    [containerId],
  );

  /** 销毁档案 — 调用删除接口，期间锁定对应按钮 */
  const handleDelete = useCallback(
    async (bind: TotpBind) => {
      setDeletingId(bind.id);
      try {
        await deleteFetch({ data: { bindId: bind.id } });
        success('销毁成功');
        onChanged();
      } catch {
        error('销毁失败');
      } finally {
        setDeletingId(null);
      }
    },
    [deleteFetch, error, onChanged, success],
  );

  return (
    <Panel aria-busy={loading}>
      <PanelHeader>
        <PanelTitle>TOTP 档案</PanelTitle>
        <PanelCount>共 {binds.length} 份</PanelCount>
      </PanelHeader>
      {binds.length === 0 ? (
        loading ? (
          <EmptyState>
            <EmptyIcon aria-hidden="true">
              <LoadingOutlined spin />
            </EmptyIcon>
            <EmptyTitle>正在加载档案...</EmptyTitle>
          </EmptyState>
        ) : (
          <EmptyState>
            <EmptyIcon aria-hidden="true">
              <SafetyOutlined />
            </EmptyIcon>
            <EmptyTitle>暂无 TOTP 档案</EmptyTitle>
            <EmptyDescription>
              点击右上角“签发新档案”，使用认证器保护远程访问。
            </EmptyDescription>
          </EmptyState>
        )
      ) : (
        <RowList>
          {binds.map((bind) => {
            /** 档案激活状态 */
            const isActive = bind.status === 'active';
            /** 当前档案销毁中 */
            const isDeleting = deletingId === bind.id;
            /** 归档日期文本 */
            const createdAt = formatCreatedAt(bind.createdAt);
            return (
              <BindRow key={bind.id}>
                <BindIcon $active={isActive} aria-hidden="true">
                  {isActive ? (
                    <SafetyCertificateOutlined />
                  ) : (
                    <ClockCircleOutlined />
                  )}
                </BindIcon>
                <BindInfo>
                  <BindTitleRow>
                    <BindName>{bind.label}</BindName>
                    <StatusTag $active={isActive}>
                      {isActive ? '已签发' : '待签发'}
                    </StatusTag>
                  </BindTitleRow>
                  <BindMeta>
                    {createdAt && <BindDate>创建于 {createdAt}</BindDate>}
                  </BindMeta>
                </BindInfo>
                <CardActions>
                  <Tooltip title="核验工具">
                    <span>
                      <Button
                        type="text"
                        shape="circle"
                        icon={<SafetyCertificateOutlined />}
                        title="核验工具"
                        aria-label="核验工具"
                        disabled={!isActive}
                        onClick={() => onVerify(bind)}
                      />
                    </span>
                  </Tooltip>
                  <Popconfirm
                    title="确认销毁该档案？"
                    description={`销毁后 ${bind.label} 将无法通过验证访问`}
                    okText="销毁"
                    cancelText="取消"
                    okButtonProps={{ danger: true }}
                    getPopupContainer={popContainer}
                    onConfirm={() => void handleDelete(bind)}
                  >
                    <Tooltip title="销毁档案">
                      <Button
                        type="text"
                        shape="circle"
                        danger
                        icon={<DeleteOutlined />}
                        title="销毁档案"
                        aria-label="销毁档案"
                        loading={isDeleting}
                        disabled={isDeleting}
                      />
                    </Tooltip>
                  </Popconfirm>
                </CardActions>
              </BindRow>
            );
          })}
        </RowList>
      )}
    </Panel>
  );
};
