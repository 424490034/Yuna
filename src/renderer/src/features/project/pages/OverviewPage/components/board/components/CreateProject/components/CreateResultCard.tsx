import { Button, Result } from 'antd';
import React, { useCallback } from 'react';
import styled from 'styled-components';
import { Color } from '../../../../../../../../../styles/Color';
import { useProjectTabConfigContext } from '../../../../../../../providers/useTabConfig';
import { ProjectTabKeys } from '../../../../../../../consts/tab';
import { OperateFloorTabKeys } from '../../../../../../OperatingFloorPage/components/OperateFloorCard/consts/tab';

type CreateResultCardProps = {
  goBack: () => void;
  onReset: () => void;
};

export const CreateResultCard = ({
  goBack,
  onReset,
}: CreateResultCardProps) => {
  const { updateProjectTabKey } = useProjectTabConfigContext();

  const handleToProjectList = useCallback(() => {
    updateProjectTabKey(ProjectTabKeys.OperatingFloor, {
      operateFloorTabKey: OperateFloorTabKeys.ProjectList,
    });
  }, [updateProjectTabKey]);

  return (
    <ResultWrapper
      status="success"
      title="项目创建成功"
      extra={[
        <Button type="primary" key="console" onClick={goBack}>
          返回首页
        </Button>,
        <Button key="buy" type="primary" onClick={handleToProjectList}>
          项目列表
        </Button>,
        <Button key="buy" type="primary" onClick={onReset}>
          继续创建
        </Button>,
      ]}
    />
  );
};

const ResultWrapper = styled(Result)`
  & .ant-result-title {
    color: ${Color.White};
  }
`;
