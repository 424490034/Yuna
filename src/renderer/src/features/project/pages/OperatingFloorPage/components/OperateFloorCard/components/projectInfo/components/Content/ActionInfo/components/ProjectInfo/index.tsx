import React, { useCallback, useMemo } from 'react';
import { useDebouncedCallback } from 'use-debounce';
import { ProjectDetail } from '../../../../../../../../../../../../../../../main/utils/nodeServer/server/project/newBasicsInfo/detail';
import { Descriptions, DescriptionsProps } from 'antd';
import { DescItems, WebDescItems } from './consts/descInfo';
import { DescValue } from './DescValue';
import styled from 'styled-components';
import { ProjectTypeKeys } from '../../../../../../../../../../../../../consts/projectType/projectType';
import { OrderCard } from './OrderCard';
import { DescriptionsItemType } from 'antd/es/descriptions';
import { useOpenProjectOrder } from '../../../../../../../../../../../../../apis/contextMenu/project';

type DescProjectInfoProps = {
  projectModel: ProjectDetail;
};

type SelectType = {
  label: string;
  value: string;
};

export const DescProjectInfo = ({ projectModel }: DescProjectInfoProps) => {
  const [, openOrder] = useOpenProjectOrder();

  const handleCustomClick = useCallback(
    (data: SelectType) => {
      if (projectModel.id) {
        openOrder({
          data: {
            projectId: projectModel.id,
            order: data.value,
            title: data.label,
          },
        });
      }
    },
    [openOrder, projectModel.id]
  );

  const handleOrderClick = useDebouncedCallback(
    (data: SelectType) => {
      if (projectModel.id) {
        openOrder({
          data: {
            projectId: projectModel.id,
            order: `${projectModel.installType} run ${data.value}`,
            title: data.value,
          },
        });
      }
    },
    300,
    {
      leading: true,
      trailing: false,
    }
  );

  const descList = useMemo((): DescriptionsProps['items'] => {
    return DescItems.map((item) => {
      const isDate = item.key === 'createTime' || item.key === 'updateTime';

      const isBoolean = item.key === 'isTray';

      if (item.key === 'customOrders') {
        const list = projectModel.customOrders;

        if (!list) {
          return false;
        }
        const options = list.map((item) => ({
          label: item.name,
          value: item.value as string,
        }));
        return {
          ...item,
          children: (
            <OrderCard<string, SelectType>
              options={options}
              onClick={handleCustomClick}
            />
          ),
        };
      }

      if (item.key === 'packageScripts-scripts') {
        const list = projectModel?.packageScripts?.scripts;

        if (!list) {
          return false;
        }

        const options = Object.keys(list).map((item) => {
          const text = `${list?.[item]}`;

          const content = text.length >= 20 ? text.slice(0, 20) + '...' : text;

          return {
            label: item,
            value: item,
            tooltip: `${item} | ${content}`,
          };
        });

        return {
          ...item,
          children: (
            <OrderCard<string, SelectType>
              options={options}
              onClick={handleOrderClick}
            />
          ),
        };
      }

      return {
        ...item,
        children: (
          <>
            <DescValue
              value={
                projectModel[item.key as keyof typeof projectModel] as string
              }
              isDate={isDate}
              isBoolean={isBoolean}
              isCopy
            />
          </>
        ),
      };
    }).filter((item) => !!item) as DescriptionsItemType[];
  }, [handleCustomClick, handleOrderClick, projectModel]);

  const WebDescList = useMemo(() => {
    if (!projectModel || projectModel.projectType !== ProjectTypeKeys.Web) {
      return false;
    }

    return WebDescItems.map((item) => {
      return {
        ...item,
        children: (
          <>
            <DescValue
              value={
                projectModel[item.key as keyof typeof projectModel] as string
              }
            />
          </>
        ),
      };
    }, []);
  }, [projectModel]);

  return (
    <Wrapper>
      <Descriptions
        title="项目基础配置"
        layout="vertical"
        bordered
        items={descList || []}
      />
      {WebDescList && (
        <Descriptions
          title="web项目配置"
          layout="vertical"
          bordered
          items={WebDescList}
        />
      )}
    </Wrapper>
  );
};

const Wrapper = styled.div``;
