import React from 'react';
import { FormatTitle } from './FormatTitle';
import { FormContent } from './FormContent';
import { CreateAssembleFormItem } from '../CreateAssembleModal';
import { ComposeTask } from '../../../../../../../../../main/utils/nodeServer/types/video/compose';

type Props = {
  onOpenModal: (list?: Partial<CreateAssembleFormItem>[]) => void;
  list: ComposeTask[];
  loading: boolean;
  onRefresh: () => void;
};

export const FormatBodyList = ({
  onOpenModal,
  list,
  loading,
  onRefresh,
}: Props) => {
  return (
    <>
      <FormatTitle />
      <FormContent
        onOpenModal={onOpenModal}
        list={list}
        loading={loading}
        onRefresh={onRefresh}
      />
    </>
  );
};
