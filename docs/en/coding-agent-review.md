# coding agent: Change review, rollback, and Git

[Back to Yuna README](../../README.en.md) · [Documentation index](README.md) · [简体中文](../zh/coding-agent-review.md) · [coding agent overview](coding-agent.md)

## One-sentence positioning

**A coding agent change is not "done" in a chat reply; it is a real file change you can inspect layer by layer, choose to keep or undo, and finally record with Git.** Review has three steps: see what changed, decide whether to accept it, then commit or push.

## Start from the diff

![Source control view: change list and commit graph on the left, changed lines marked in the editor](../assets/coding-agent-review.png)

*Source control view: the change list and commit graph on the left show workspace status, the editor marks added and modified lines with line backgrounds and gutter indicators, and the commit message input sits at the top.*

Open Source Control on the left of Editor layout to see:

- **What changed in the workspace.** The change list is organized by repository, staged/unstaged state, and file path; each file carries a modified, added, or other status marker.
- **The whole change and its details.** Expand the list or view files as a tree; click a file to open its diff, where added, removed, and modified lines are marked in the editor. A dedicated diff view lets you inspect changes chunk by chunk.
- **Commit history and branch relationships.** The Graph view shows commits and branch relationships for the current repository; repositories, branches, and remotes provide entry points for switching and organizing versions.
- **Problems do not hide in the status.** The left markers, editor diff, and Git output answer "which files changed", "which line changed", and "why did Git fail" separately; you do not have to infer them from model prose.

## Three layers of rollback

| Layer | What it keeps or undoes | Where |
| --- | --- | --- |
| **Conversation branch and rewind** | Conversation context and visible history, returning discussion to a node | [Conversations, branches, and context](coding-agent-conversation.md) |
| **AI changes and file review** | Keeping or undoing a file or a chunk of generated change so edits pass your inspection | Patch bar in a reply, AI changes view, file preview |
| **Git state and commits** | Staging, commits, branches, and remote history | Source Control view, Git output |

**They are not the same thing.** Returning to an older message does not automatically restore files; keeping or undoing an AI change block is not a Git commit; discarding workspace changes is usually irreversible and does not rewrite already-pushed history. Understanding each layer tells you what pressing a button really changes.

## Reviewing the agent's changes

The agent hands changes over for confirmation in several forms:

- **Pending patches.** When the model returns edits as patches waiting to be applied, a patch review bar appears below the reply with the number of patches and paths involved. Expand it to preview each patch and diff, then apply all, discard all, or apply one item. Patches that are not applied do not silently land in files.
- **AI changes grouped by turn.** The AI changes view organizes edits by turn and shows which paths changed in each round; for edits that can still be reverted, you can keep or revert them by file and return to the corresponding diff to check.
- **Keep and undo in file preview.** Opening a file's AI change preview shows the detailed diff and allows keeping or undoing individual change blocks; undoing a newly created file deletes it, and the interface asks for confirmation first.
- **Actual files and Git state.** Once an edit is written to the workspace, the real source control list, editor, and tests see it; nothing hides in an agent-private copy.

**Check whether the goal is actually met.** "Applied an edit" only means bytes reached the file, not that tests pass or behavior is correct; inspect the diff before applying, then run verification and read the result afterward.

## Staging, commits, and history

Source control and Git tools cover everyday work:

- **Stage and commit.** Stage or unstage files individually, stage by change block, stage all changes, fill in a commit message, and commit. Unstaged files do not leave the working tree just because you typed a message; the interface clearly shows what will be committed.
- **Generate a commit message.** With a commit-message helper model configured, a message can be generated from the changes; it is only a candidate, so check that it accurately describes the commit before using it.
- **Branches and sync.** Create or switch branches, pull and push, view branches/tags/remotes, merge or rebase, stash, and more; actions that rewrite history or affect remotes need confirmation and may be limited by remote protection rules.
- **Inspect Git output.** Command failures, conflicts, or remote rejections are visible in Git output; the status bar and panels indicate in-progress or failed operations.
- **A commit is a record you can revisit.** After committing, diffs, history, and branch relationships remain inspectable; check local commits against the remote before pushing, and do not rely on rewriting shared history after pushing to "fix" collaboration.

## Design trade-offs

### See the diff before changing state

Models generate edits quickly, but judging whether a plausible change missed an edge case is hard. Separating change review, file keep/undo, and Git commits lets a person step in before version history is affected.

### Fine control and a smooth default together

Block-by-block review, per-file keep/undo, and batch apply can coexist: small changes can be confirmed quickly, while large or high-risk work can be checked piece by piece. Users should not have to choose between permanent manual work and skipping review for automation.

### Evidence of change stays in real files

The agent's explanation may omit details or misjudge; diffs, test results, and Git status do not vanish when you switch conversations. Reviewers can always return to what is actually in the workspace.

## Recommendations

- **Read the full diff before committing.** Watch untracked new files, test edits, configuration, and dependencies—not only the files mentioned in the reply.
- **Keep separate from commit.** Apply the right changes and run tests first, then stage relevant files, then commit; when keeping only part of a change, check in particular that the file still compiles.
- **Verify generated commit messages.** They may summarize only part of the change or miss a risk; the message should describe what is actually being committed.
- **Handle irreversible operations with care.** Discarding changes, undoing commits, rebasing, and force-pushing can alter or lose work; inspect the diff before confirming and make sure a backup or commit exists.
- **Use the agent for review, not only implementation.** Ask it to explain diffs, check test coverage, or look for regressions, but whether to keep and commit remains your decision.

## Boundaries

- **Rollback is not a time machine.** It changes workspace files or Git state, but does not undo actions in external systems, messages already sent, or history remote systems have already received.
- **A clean diff does not guarantee correct behavior.** Tidy code, passing tests, or a confident model still do not replace judgment about business goals and edge cases.
- **Conflicts need human decisions.** When multiple agents, manual edits, and external changes meet, manual conflict resolution or discarding some work may be required.
- **Commit messages and branch operations depend on configuration.** Hooks, signing, remote permissions, and team rules can block or alter commits/pushes; read the error and Git output to resolve it.

Continue reading: [Workspace, editor, and project navigation](coding-agent-workbench.md) · [Permissions, rules, and execution boundaries](coding-agent-security.md) · [Conversations, branches, and context](coding-agent-conversation.md) · [coding agent overview](coding-agent.md)
