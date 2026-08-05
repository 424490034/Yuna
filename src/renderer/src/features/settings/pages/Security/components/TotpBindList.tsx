import { useCallback } from 'react';
import styled from 'styled-components';
import { Button, Tooltip, Popconfirm } from 'antd';
import { SafetyCertificateOutlined, DeleteOutlined } from '@ant-design/icons';
import { useMessage } from '../../../../../hooks/useMessage';
import { useTotpDeleteBind } from '../../../../../apis/totp';
import { IconPack } from '../../../../../components/Icon';
import { Workbench } from '@icon-park/react';
import { StatusDot, StatusTag, EmptyText } from '../styles';
import type { TotpBind } from './types';

/** 绑定列表属性 */
type TotpBindListProps = {
  binds: TotpBind[];
  loading?: boolean;
  onVerify: (bind: TotpBind) => void;
  onChanged: () => void;
};

/** 绑定列表 — 展示已绑定用户，提供验证/删除操作 */
export const TotpBindList = ({ binds, loading, onVerify, onChanged }: TotpBindListProps) => {
  const { success, error } = useMessage();

  const [, deleteFetch] = useTotpDeleteBind();

  /** 删除绑定 */
  const handleDelete = useCallback(
    async (bind: TotpBind) => {
      try {
        await deleteFetch({ data: { bindId: bind.id } });
        success('删除成功');
        onChanged();
      } catch {
        error('删除失败');
      }
    },
    [deleteFetch, error, onChanged, success],
  );

  return (
    <ListWrapper>
      {binds.length === 0 && !loading ? (
        <EmptyText>暂无绑定，点击&ldquo;新增绑定&rdquo;创建第一个 TOTP 绑定</EmptyText>
      ) : (
        binds.map((bind) => (
          <BindTile key={bind.id} className="tile">
            <span className="settingsIcon">
              <IconPack Comp={Workbench} size={20} />
            </span>
            <div className="flex-1 min-w-0">
              <p className="font-medium">{bind.label}</p>
              <p className="tile_desc">
                <StatusTag $active={bind.status === 'active'}>
                  <StatusDot $active={bind.status === 'active'} />
                  {bind.status === 'active' ? '已启用' : '待确认'}
                </StatusTag>
              </p>
            </div>
            <ActionsWrapper>
              <Tooltip title="验证工具">
                <Button
                  size="small"
                  type="text"
                  icon={<SafetyCertificateOutlined />}
                  disabled={bind.status !== 'active'}
                  onClick={() => onVerify(bind)}
                />
              </Tooltip>
              <Popconfirm
                title="确认删除该绑定？"
                description={`删除后 ${bind.label} 将无法通过验证访问`}
                okText="删除"
                cancelText="取消"
                okButtonProps={{ danger: true }}
                onConfirm={() => void handleDelete(bind)}
              >
                <Tooltip title="删除绑定">
                  <Button size="small" type="text" danger icon={<DeleteOutlined />} />
                </Tooltip>
              </Popconfirm>
            </ActionsWrapper>
          </BindTile>
        ))
      )}
    </ListWrapper>
  );
};

const ListWrapper = styled.div`
  width: 100%;
  display: flex;
  flex-direction: column;
  gap: 7px;
`;

const BindTile = styled.div`
  display: flex;
  align-items: center;
  padding-right: 16px;
  gap: 12px;
`;

const ActionsWrapper = styled.div`
  display: flex;
  align-items: center;
  gap: 4px;
`;
