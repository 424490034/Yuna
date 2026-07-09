import { CommitList } from '../../../../../main/utils/git/gitCommit';

export type Commit = CommitList;

export function groupCommitsByDate(commits: Commit[]): Commit[][] {
  // Helper function to format the date to YYYY-MM-DD
  function formatDate(dateStr: string): string {
    const date = new Date(dateStr);
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  const groupedCommits: Commit[][] = [];
  let currentGroup: Commit[] = [];
  let lastDate: string | null = null;

  for (const commit of commits) {
    const commitDate = formatDate(commit.date);

    if (lastDate === null || commitDate !== lastDate) {
      // If it's a new date, push the current group to the array and start a new group
      if (currentGroup.length > 0) {
        groupedCommits.push(currentGroup);
      }
      currentGroup = [commit];
      lastDate = commitDate;
    } else {
      // If it's the same date, add the commit to the current group
      currentGroup.push(commit);
    }
  }

  // Push the last group if it's not empty
  if (currentGroup.length > 0) {
    groupedCommits.push(currentGroup);
  }

  return groupedCommits;
}
