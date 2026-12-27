# coding agent: Workspace, editor, and project navigation

[Back to Yuna README](../../README.en.md) · [Documentation index](README.md) · [简体中文](../zh/coding-agent-workbench.md) · [coding agent overview](coding-agent.md)

## One-sentence positioning

**The coding agent workspace is where code, rules, diffs, and verification all live together.** The editor is not an attachment that opens after AI produces output; it is the main surface where you read, edit by hand, jump between locations, and review results—and the agent works on the same real files.

## The workbench at a glance

![coding agent editor layout: explorer, code editor, and AI conversation rail on the right](../assets/coding-agent-workbench.png)

*Editor layout: the explorer shows the project tree on the left, the editor with tabs, path breadcrumbs, and code structure sits in the center, and the AI conversation rail stays on the right so you can work side by side in one workspace.*

## Workspace and explorer

- **Open a real directory.** The workspace comes from a local folder; the project is not copied into chat attachments, and files in the explorer are files on disk.
- **Multiple folders and projects.** A conversation can work across multiple directories, and you can switch between workspaces; each keeps its own file tree, conversations, and context.
- **Common file operations.** Create files or folders, rename, move, copy, paste, import, and delete directly in the explorer; deletion distinguishes moving to the recycle bin from permanent removal and confirms irreversible actions.
- **Go from a file to the next step.** Right-click a file to add it to the current or a new conversation, open it to the side, open it in the browser or terminal, or choose an external tool.
- **Files are referenceable context.** Adding a file or folder does not require copying paths by hand; the tree, current editing position, and explicit references together help the agent find relevant code.

## Editor and project navigation

The editor in the center is organized around reading and changing code in long tasks:

- **Tabs and split panes.** Open several files at once, switch tabs, or split the editor to the right so you can read one piece of code while editing another.
- **An editing surface with clear location.** Line numbers, file breadcrumbs, syntax highlighting, indentation guides, code folding, and a minimap help you find your way in a file; code font and size are adjustable in settings.
- **Quick open and command entry.** The box at the top searches files, symbols, and commands (also available by shortcut), so you can locate a file or run an action without clicking through every folder.
- **Language services follow configuration.** When a language service is available, the editor can provide completion, diagnostics, and definition navigation; the Problems panel gathers issues reported for the workspace.
- **A real editor, not a preview pane.** You can edit and save files outside the agent conversation and run checks again; what the agent reads next reflects the real state you left behind.

## Search, replace, and problems

- **Project search.** The Search view looks up file names and contents within the workspace and shows where matches occur; results jump back into the editor.
- **See the diff before replacing.** Batch replacement shows its scope and a preview first, avoiding silent changes outside the intended text or inconsistent formatting.
- **Problems in one place.** Syntax errors, type diagnostics, and language-service messages appear in the Problems panel; they come from real tools, not model guesses.
- **Output and debugging.** The bottom panel switches among Problems, Output, Terminal, and Debug; closing it does not delete files or undo edits.

## Working side by side with AI

- **Two layouts by task.** Agent layout centers the conversation for describing goals and following work; Editor layout puts code in the center for reading, editing, and checking details. Both open the same workspace and files.
- **Agent edits return to the editor.** The model does not merely show code in a reply; real edits land in files and appear in the editor and diff views.
- **People can take over at any point.** You can edit by hand, close a tab, stop the agent, and let it continue; the next read sees the latest files.
- **The terminal is still there.** The bottom terminal is a real command-line environment for tests, builds, or a dev server; session persistence after closing the window is covered in [Desktop, Terminal, and Ambient AI](desktop-and-assistant.md).

## Design trade-offs

### The workspace is the single source of truth

The editor, agent, terminal, and Git all work on the same directory. Changes can be verified and reverted, and the "version in the chat" does not gradually diverge from "the version on disk."

### Tools serve reading, not display

Quick open, breadcrumbs, language services, search, and Problems are not decoration. They let you understand the project before handing work to the agent and check results after edits, without leaving the workbench.

### People and agents share one interface

Files edited by the agent do not disappear into private storage, and files edited by hand are not ignored. Sharing one workbench makes takeover, review, and continuation natural.

## Recommendations

- **Open a project root, not an entire drive.** A clear workspace boundary reduces unrelated files, accidental operations, and context noise.
- **Read the code before handing over to the agent.** Understanding the structure, rules, and current changes leads to better goals and acceptance criteria.
- **Use quick open and Problems.** Locate first, then describe; it is far more efficient than saying only "it errors here."
- **Add key files to the conversation.** Adding files or folders through the context menu preserves real paths and context better than copying content by hand.
- **Review the agent's edits.** For reading and accepting changes, see [Change review, rollback, and Git](coding-agent-review.md).

## Boundaries

- **Language services are not infinite.** Completion, diagnostics, and navigation depend on the corresponding service, installed dependencies, and project configuration; without an index or language support, basic editing still works but semantic help decreases.
- **The editor shows what it can display.** Binary files, very large files, and unusual encodings may need a dedicated viewer or cannot be shown in full.
- **Workspace permissions are file permissions.** Manual edits in the editor also change real files; undoing agent or manual changes should be judged through diffs and version control.
- **Automation does not replace judgment.** Editors and tools can show errors and test results, but whether to commit, overwrite, or publish remains a human decision.

Continue reading: [Change review, rollback, and Git](coding-agent-review.md) · [Skills, plugins, MCP, and rules](coding-agent-extensions.md) · [Teams, subtasks, and background tasks](coding-agent-collaboration.md) · [coding agent overview](coding-agent.md)
