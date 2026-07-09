import { Tooltip } from 'antd';
import React, { useCallback } from 'react';
import styled from 'styled-components';
import { OpenOrderProps } from '..';
import { useOpenProjectOrder } from '../../../../../../../../../../../../../apis/contextMenu/project';

export const OpenProjectOrder = ({
  order,
  title,
  svg,
  isShowTooltip = true,
  projectModel,
  onRefresh,
}: OpenOrderProps) => {
  const [, openOrder] = useOpenProjectOrder();

  const handleRunOrder = useCallback(async () => {
    if (!projectModel) {
      return;
    }

    // info 调用系统窗口执行 默认cmd 后台已兼容
    await openOrder({
      data: {
        projectId: projectModel.id,
        order,
        title,
      },
    });

    onRefresh?.();
  }, [onRefresh, openOrder, order, projectModel, title]);

  if (!isShowTooltip) {
    return (
      <SvgWrapper onClick={handleRunOrder} title={title}>
        {svg}
      </SvgWrapper>
    );
  }
  return (
    <Tooltip title={title}>
      <SvgWrapper onClick={handleRunOrder}>{svg}</SvgWrapper>
    </Tooltip>
  );
};

const SvgWrapper = styled.div`
  display: inline-block;
  height: 49px;
  width: 49px;
`;
