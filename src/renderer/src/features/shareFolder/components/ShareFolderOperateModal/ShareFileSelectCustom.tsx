import { Col, FormInstance, Row } from 'antd';
import React from 'react';
import { ShareFolderOperateFormKeys } from '../../consts/operateForm/operateForm';
import { OperateFolderType } from '../../consts/operateForm/operateFolderType';
import {
  FileSelectInput,
  FolderSelectInput,
  Form,
} from '../../../../components/Form';
import { useShareFolderStoreContext } from '../../providers/useShareFolderStore';
import styled from 'styled-components';
import { Icon } from '../../../../components/General';
import {
  SystemPathIcons,
  SystemPathIconsRoutePrefixDict,
  SystemPathKeys,
} from '../../../../consts/systemFolder';
import { IconPack } from '../../../../components/Icon';
import { CheckOne } from '@icon-park/react';

type ShareFileSelectCustomProps = {
  form: FormInstance;
  value?: string;
  onChange?: (value?: string) => void;
};
export const ShareFileSelectCustom = (props: ShareFileSelectCustomProps) => {
  const { form, ...rest } = props;
  const { systemPaths } = useShareFolderStoreContext();

  const type = Form.useWatch(ShareFolderOperateFormKeys.Type, form);

  if (type === OperateFolderType.File) {
    return <FileSelectInput {...rest} accept="*" />;
  }

  if (type === OperateFolderType.Folder) {
    return <FolderSelectInput {...rest} />;
  }

  const handleAssignChange = (path: string, key: SystemPathKeys) => {
    props.onChange?.(path);
    form.setFieldValue(
      ShareFolderOperateFormKeys.RoutePrefix,
      SystemPathIconsRoutePrefixDict[key],
    );
  };
  return (
    <Row gutter={16}>
      {systemPaths?.map((item) => {
        if (!item.path) {
          return null;
        }
        return (
          <Col className="gutter-row" key={item.value} span={4}>
            <FolderItem
              onClick={() =>
                handleAssignChange(item.path as string, item.value)
              }
            >
              <Icon src={SystemPathIcons[item.value]} width={32} height={32} />
              <Name>{item.label}</Name>
              <SelectIcon
                className={`${props.value === item.path ? 'show' : ''}`}
              >
                <IconPack theme="filled" Comp={CheckOne} color="#2c68ff" />
              </SelectIcon>
            </FolderItem>
          </Col>
        );
      })}
    </Row>
  );
};

const FolderItem = styled.div<{ active?: boolean }>`
  min-width: 40px;
  min-height: 40px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  margin-bottom: 15px;
  border-radius: 4px;
  cursor: pointer;
  transition: all 1s ease;
  position: relative;
  &:hover {
    background-color: #44444434;
  }
`;

const Name = styled.div`
  font-size: 12px;
  color: #333;
`;

const SelectIcon = styled.div<{ active?: boolean }>`
  width: 20px;
  height: 20px;
  position: absolute;
  right: -10px;
  top: 0;
  opacity: 0;
  transition: all 0.5 ease;
  &.show {
    opacity: 1;
  }
`;
