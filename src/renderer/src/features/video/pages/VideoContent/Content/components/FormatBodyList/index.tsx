import React from 'react';
import { FormatTitle } from './FormatTitle';
import { FormContent } from './FormContent';
import { FormatFormList } from '../CreateFormatModal/consts/form';

type FormatBodyListProps = {
  onOpenModal: (list?: FormatFormList[]) => void;
};

export const FormatBodyList = ({ onOpenModal }: FormatBodyListProps) => {
  return (
    <>
      <FormatTitle />
      <FormContent onOpenModal={onOpenModal} />
    </>
  );
};
