import React, { useCallback, useState } from 'react';
import styled from 'styled-components';
import { Color } from '../../../../styles/Color';
import { WinContentWrapper } from '../../../../components/winContentWrapper';
import { HeaderAction } from './Content/components/HeaderAction';
import { FormatBodyList } from './Content/components/FormatBodyList';
import {
  CreateAssembleModal,
  CreateAssembleFormItem,
} from './Content/components/CreateAssembleModal';
import { useComposeTaskAdd, useComposeTaskQuery } from '../../apis/compose';

type Props = { action: string };

export const AssembleContent: React.FC<Props> = ({ action }) => {
  const [{ data, loading: listLoading }, query] = useComposeTaskQuery();

  const [{ loading }, add] = useComposeTaskAdd();

  const [open, setOpen] = useState(false);

  const [initValues, setInitValues] =
    useState<Partial<CreateAssembleFormItem>[]>();

  const handleOpenModal = useCallback(
    (list?: Partial<CreateAssembleFormItem>[]) => {
      if (list && list.length > 0) setInitValues(list);
      setOpen(true);
    },
    [],
  );

  const handleCancel = useCallback(() => setOpen(false), []);

  const handleConfirm = useCallback(
    async (values: (CreateAssembleFormItem & { exportPath: string })[]) => {
      await add({
        data: values.map((v) => ({
          name: v.rename,
          videoPath: v.videoPath,
          audioPath: v.audioPath,
          subtitlePath: v.subtitlePath,
          exportPath: v.exportPath,
          rename: v.rename,
          mode: v.mode,
          audioStart: v.audioStart,
          audioEnd: v.audioEnd,
          subtitleStyle: v.subtitleStyle,
          fontSizeMode: v.fontSizeMode,
          customFontSize: v.customFontSize,
        })),
      });
      await query({ data: {} });
      setOpen(false);
    },
    [add, query],
  );

  const refresh = useCallback(() => {
    query({ data: {} });
  }, [query]);

  return (
    <Wrapper action={action}>
      <HeaderAction onOpenModal={() => handleOpenModal()} onRefresh={refresh} />
      <FormatBodyList
        loading={listLoading}
        onOpenModal={handleOpenModal}
        list={data?.list || []}
        onRefresh={refresh}
      />
      <CreateAssembleModal
        open={open}
        onCancel={handleCancel}
        onConfirm={handleConfirm}
        loading={loading}
        initValues={initValues}
      />
    </Wrapper>
  );
};

const Wrapper = styled(WinContentWrapper)`
  padding: 0 20px;
  background-color: ${Color.White};
  position: relative;
  flex: 1;
  display: flex;
  flex-direction: column;
  overflow: hidden;
`;

export default AssembleContent;
