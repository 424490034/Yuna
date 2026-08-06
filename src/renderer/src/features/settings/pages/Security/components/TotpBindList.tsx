import { useCallback, useMemo, useState } from 'react';
import styled from 'styled-components';
import { Button, Tooltip, Popconfirm } from 'antd';
import { SafetyCertificateOutlined, DeleteOutlined } from '@ant-design/icons';
import { useMessage } from '../../../../../hooks/useMessage';
import { useTotpDeleteBind } from '../../../../../apis/totp';
import { useWindowWrapperConfigContext } from '../../../../../providers/windowWrapperConfig';
import {
  BindCard,
  BindIcon,
  BindInfo,
  BindName,
  BindMeta,
  BindDate,
  CardActions,
  StatusTag,
  EmptyText,
  ListArea,
} from '../styles';
import type { TotpBind } from './types';

/** 绑定列表属性 */
type TotpBindListProps = {
  binds: TotpBind[];
  loading?: boolean;
  onVerify: (bind: TotpBind) => void;
  onChanged: () => void;
};

/** 格式化创建时间为归档日期 */
const formatCreatedAt = (createdAt: string): string => {
  const date = new Date(createdAt);
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};

/** 由数组位置生成档案编号（TOTP-001） */
const formatDossierNo = (index: number): string =>
  `TOTP-${String(index + 1).padStart(3, '0')}`;

/** 绑定列表 — 以档案形式展示已绑定项，提供核验/销毁操作 */
export const TotpBindList = ({ binds, loading, onVerify, onChanged }: TotpBindListProps) => {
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

  /** 空状态与加载状态文案 */
  const emptyText = useMemo(
    () => (loading ? '加载中...' : '暂无档案，点击右上角"签发新档案"创建第一份 TOTP 档案'),
    [loading],
  );

  /** 空状态展示 */
  if (binds.length === 0) {
    return (
      <ListArea>
        <EmptyText>{emptyText}</EmptyText>
      </ListArea>
    );
  }

  return (
    <ListArea>
      <CardList>
        {binds.map((bind, index) => {
          /** 档案激活状态 */
          const isActive = bind.status === 'active';
          /** 当前档案销毁中 */
          const isDeleting = deletingId === bind.id;
          /** 归档日期文本 */
          const createdAt = formatCreatedAt(bind.createdAt);
          return (
            <BindCard key={bind.id} className="tile">
              <BindIcon>{formatDossierNo(index)}</BindIcon>
              <BindInfo>
                <BindName>{bind.label}</BindName>
                <BindMeta>
                  <StatusTag $active={isActive}>
                    {isActive ? '已批准' : '待签发'}
                  </StatusTag>
                  {createdAt && <BindDate>归档于 {createdAt}</BindDate>}
                </BindMeta>
              </BindInfo>
              <CardActions>
                <Tooltip title="核验工具">
                  <span>
                    <Button
                      size="small"
                      type="text"
                      icon={<SafetyCertificateOutlined />}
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
                      size="small"
                      type="text"
                      danger
                      icon={<DeleteOutlined />}
                      loading={isDeleting}
                      disabled={isDeleting}
                    />
                  </Tooltip>
                </Popconfirm>
              </CardActions>
            </BindCard>
          );
        })}
      </CardList>
    </ListArea>
  );
};

/** 卡片列表容器 */
const CardList = styled.div`
  width: 100%;
  display: flex;
  flex-direction: column;
  gap: 8px;
`;

