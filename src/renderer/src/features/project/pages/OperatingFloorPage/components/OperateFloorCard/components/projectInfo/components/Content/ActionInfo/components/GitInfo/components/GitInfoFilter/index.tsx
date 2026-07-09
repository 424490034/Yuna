import React, { useMemo } from 'react';
import { GitMenuTabKeys } from '../../consts/gitMenuTab';
import { GitCommitFilter, GitCommitFilterProps } from './CommitFilter';
import { FileFilter, FileFilterProps } from './FileFilter';

type GitInfoFilterProps = FileFilterProps &
  GitCommitFilterProps & {
    gitMenuTabKey: GitMenuTabKeys;
  };

export const GitInfoFilter = ({
  gitMenuTabKey,
  commitFilterKey,
  onGitCommitFilter,
  gitOptions,
  fileFilterKey,
  onFileFilterChange,
}: GitInfoFilterProps) => {
  const comp = useMemo(() => {
    return {
      [GitMenuTabKeys.Commits]: (
        <GitCommitFilter
          commitFilterKey={commitFilterKey}
          onGitCommitFilter={onGitCommitFilter}
          gitOptions={gitOptions}
        />
      ),
      [GitMenuTabKeys.File]: (
        <FileFilter
          fileFilterKey={fileFilterKey}
          onFileFilterChange={onFileFilterChange}
        />
      ),
      [GitMenuTabKeys.Stat]: (
        <GitCommitFilter
          commitFilterKey={commitFilterKey}
          onGitCommitFilter={onGitCommitFilter}
          gitOptions={gitOptions}
        />
      ),
    };
  }, [
    commitFilterKey,
    fileFilterKey,
    gitOptions,
    onFileFilterChange,
    onGitCommitFilter,
  ]);

  if (comp) {
    return <>{comp[gitMenuTabKey]}</>;
  }
  return <></>;
};
