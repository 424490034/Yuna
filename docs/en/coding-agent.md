# coding agent: Engineering work in your workspace

[Back to Yuna README](../../README.en.md) · [Documentation index](README.md) · [简体中文](../zh/coding-agent.md)

## In one sentence

**coding agent is an AI development environment centered on your local code workspace.** It has an editor, conversation, terminal, and Git, plus an agent that can read the project, call tools, edit files, hand tasks to other agents, and verify results.

It is not "an AI sidebar bolted onto an editor," nor is it code completion that only produces snippets. Opening coding agent means giving it a real project directory: the agent works inside that directory, every change goes back into real files, and tests, diff views, and you yourself then confirm the result.

![coding agent welcome screen and workspace entry](../assets/ide-欢迎界面.png)

*Welcome screen: open a local workspace, clone a repository, or connect to a remote development environment.*

## What problem it solves

An ordinary chat can explain a piece of code, but it usually lacks four things:

1. **Real context**: how large the project is, how dependencies are organized, which documents record conventions, and who a change affects.
2. **Ability to act**: reading files, searching, executing commands, and running tests, rather than only describing in prose what should be done.
3. **Verifiable results**: which lines changed, whether a command succeeded, and whether new problems were introduced.
4. **Sustained collaboration**: the same task can be questioned, corrected, reverted, retried, and picked up again the next day.

coding agent brings these four together in the workspace. It is closer to "a development partner who can use tools and work alongside you" than to a black box that writes code on its own.

## Starting with one task

Take "fix the bug where login still returns 500 after timing out" as an example. A typical flow looks like this:

1. **Open a workspace.** Choose a local directory. One window can work across one or more directories; the file explorer shows real files.
2. **Describe the goal.** In a new conversation, state the symptom, expectations, and constraints in natural language. You can attach files and images, or start without a complete description — the agent is expected to clarify by reading the project rather than assuming.
3. **The agent understands and plans.** It first looks at the relevant code, tests, and project conventions, then decides whether to check request logs first, trace the handler chain, add a reproduction test, or directly compare recent changes.
4. **It makes progress with tools.** Reading files, searching, editing code, running commands or tests — each step is visible in the conversation. When a decision between options is needed, it stops and explains.
5. **Review the changes.** Edits appear as diffs and can be adjusted further in the editor. The Git panel shows which files changed and which are new.
6. **Verify and converge.** Run the relevant tests and commands. If they pass, deliver; if they fail, return to analysis and fix until the result is trustworthy.
7. **You decide to commit.** You can accept only part of the changes, ask questions, reject or revert them, and, once satisfied, commit from Git.

```mermaid
flowchart LR
    A["Goal and constraints"] --> B["Understand the workspace"]
    B --> C["Plan and divide work"]
    C --> D["Act with tools"]
    D --> E["Review diff and verify"]
    E -->|"Keep editing"| C
    E -->|"Confirm"| F["Commit / finish"]
    B -->|"Missing key information"| A
```

The most important step in this loop is not "generate" but **returning to the plan after verification**. Being able to adjust its actions based on real results is what makes it an agent workflow.

## Capability map

### Workspace, editor, and files

- Open local workspaces and browse, search, and edit real files.
- Support multiple directories and workspace combinations, switching context by project or task.
- The editor provides syntax highlighting, language services, quick open, symbol navigation, and other core IDE experience.
- After a file changes, review the diff directly before deciding to keep it, keep editing, or discard it.
- You can let the agent work while opening files to check them yourself; you do not have to just watch the conversation.

For workspace layout, editor navigation, project search, and Problems, see [Workspace, editor, and project navigation](coding-agent-workbench.md).

### Conversation and agents

- Manage multiple sessions side by side, each with its own context and history.
- Choose different models and agents. The model determines capability and cost; the agent determines the role, tools, and way of working.
- Reference context and attach files or images in the conversation; the composer also offers entry points for Skills, commands, and prompts.
- Ask when clarification is needed; when a task is done, give a summary of changes and verification results instead of leaving only tool logs.
- Stop, retry, correct, or continue a session. A person can take over at any time.

### Tools and external capabilities

- **File and search tools**: read the project, perform targeted searches, and understand relationships across files.
- **Terminal and task tools**: run development servers, tests, builds, inspection commands, and more.
- **MCP**: connect external systems, data sources, and tools through the Model Context Protocol.
- **Skills**: save repeatable methods, steps, and supporting material as Skills you can invoke.
- **Plugins**: extend the interface, workflows, or runtime; install, enable, and manage them.
- **Slash commands**: turn frequently used prompts or actions into shortcuts.
- **Rules and workspace instructions**: give the agent project conventions, constraints, and preferences so they do not need repeating.
- **Personas and model configuration**: set the working style for a scenario and switch model sources.

These capabilities are not all loaded for every task; they are discovered and invoked when needed. Which entry points you see depends on the extensions and configuration currently enabled.

### Agent teams

When a single agent takes on a long task, three problems tend to appear: context grows ever longer, the same perspective repeats the same mistakes, and planning gets mixed up with checking.

coding agent's **agent teams** let you split a task across different roles — for example, one responsible for breaking down and coordinating work, one for implementation, and one for testing or review. A team has its own member configuration, tasks, and timeline; you can see who a task was assigned to, how it is progressing, and who raised a dissenting view.

They suit engineering tasks that need multiple rounds of discussion, cross-domain checks, or parallel exploration. For ordinary small edits, a single agent is still recommended, so that collaboration is not added for its own sake.

### Terminal and Git

- The built-in terminal is a real command-line environment and supports multiple terminal sessions at once.
- The agent can execute commands in the terminal; commands and output stay in the task record.
- Git status, diffs, branches, and commits form the entry point for change management. Before committing, you can see where the changes came from.
- Closing the UI does not immediately end every background terminal. When you reopen it, you can keep viewing tasks that are still running and their output.

For reviewing, rolling back, and committing changes layer by layer, see [Change review, rollback, and Git](coding-agent-review.md).

### Built-in browser and capture

- A separate browser window provides tabs, page navigation, and local preview so the agent and user can inspect pages and interact with real rendering.
- The capture panel records network requests, JS hooks, and site storage; requests can be filtered, copied, exported, or handed to the agent for analysis.

For page preview, environment settings, capture, and authorization boundaries, see [Built-in browser, page preview, and traffic capture](coding-agent-browser.md).

### Permissions and execution policy

Command and file writes can use three confirmation modes: "Always run", "Allow within rules", and "Ask every time". **New agents default to "Always run"**, so before first use, open "Settings → Execution & safety" and confirm that the default fits the project's risk level.

- **Always run**: proceeds without interruption as far as the selected mode and configured limits allow. It is the fastest option and the least tolerant of mistakes.
- **Allow within rules**: automatically passes operations permitted by the rules; the remaining operations still follow the confirmation policy.
- **Ask every time**: asks for consent before every execution. It is the slowest option, but you decide each step.

Rules, tool permissions, and restricted folders still apply; operations inside restricted folders require explicit approval even in automatic modes. The policy sets the default rhythm, not blanket authorization. When you start using coding agent or take on a new project, check the default permission settings first.

## Five key design ideas

These five topics are not unrelated buttons; they form one working chain: first understand what the user really wants, then decide who should do it and how; keep the process in a conversation you can revisit, bring in knowledge to support judgment, and finally use tools to turn decisions into verifiable results.

| Question to answer | Design idea | What the user gets |
| --- | --- | --- |
| What is this really asking for? | **Intent recognition** | Fewer wrong turns; it asks instead of guessing when needed |
| Who should do this, and how should it be divided? | **Task orchestration** | Complex work gets broken down, executed, and checked; simple work stays light |
| How can the process continue? | **Conversation management** | Rewind, fork, and compact context, then keep going |
| What is the agent's basis for making a judgment? | **Knowledge bases** | Project material, rules, experience, and Skills instead of only model memory |
| How does it actually get done? | **Workflow tools** | Reading, editing, execution, verification, and external capabilities form a closed loop |

### 1. Intent recognition: understand the goal before deciding what to do

The same sentence, "login has a problem," might be asking for an explanation, requesting a troubleshooting plan, directly asking for a fix, or needing multiple roles to investigate it. If the system does not distinguish these intentions and starts editing files straight away, it is often worse than not answering.

coding agent makes intent explicit and correctable:

- **Use work modes to express expectations.** The composer offers modes such as **Ask, Plan, Agent, Agent Team, and Debug**. Ask is for explanation and discussion; Plan emphasizes designing before implementation; Agent drives concrete tasks; Agent Team is for collaboration across roles; Debug starts from symptoms, errors, and reproduction. You can choose directly instead of making the system guess.
- **Keep understanding within the selected mode.** A user's sentence is only the starting point. The agent combines current files, error information, project rules, and recent conversation to decide whether this is understanding a problem, retrieving information, discussing options, changing code, or locating a fault. As tools return results, the goal may also shift from "implement" to "investigate."
- **Clarify when key information is missing.** When success criteria, target files, or constraints are unclear, asking first or stating a verifiable assumption is more reliable than filling in the blanks on its own.
- **Let people correct it.** A follow-up such as "don't change code yet, just look at the cause" or "fix only this endpoint" should be a clear change of direction, not an aside that gets ignored.

What needs to be recognized is not an isolated keyword but the **combination of goal, context, and constraints**. Intent recognition should not be an invisible black box either: the selected mode, the conversation, and clarifying questions are themselves entry points for users to understand and correct the system's judgment.

### 2. Task orchestration: choose the simplest structure that fits the complexity

Complex tasks cannot be handled merely by writing longer prompts. coding agent uses different levels of orchestration so each kind of work gets the right organization:

- **A single agent.** Most tasks need only one agent: inspect the project, break out a to-do list, implement step by step, and run checks. The task list makes steps visible, and each completed item has a result.
- **Independent subtasks in parallel.** Exploratory or inspection work that does not depend on other work can go to subagents and be summarized when done. Long-running steps can move to the background while the foreground continues with something else; success or failure comes back with a result instead of requiring someone to wait watching it.
- **Agent teams.** When a task needs design, implementation, testing, and review at the same time, a team can divide the work by role. A team has member configuration, task assignments, and a timeline, so you can see who owns what, which work is waiting on someone else, and where a dissenting view was raised. The coordinator organizes and integrates; members own their tasks; the review role stays independent of the implementation role.
- **Hand off to Super Agent.** When work extends beyond a single workspace or needs long-term follow-up or scheduled progress, [Super Agent](super-agent.md) manages the higher-level requirements and tasks and uses coding agent's engineering capability through a bound workspace.

For how Super Agent and coding agent bind workspaces, hand off goals, return verification, and handle waiting, see [How Super Agent and coding agent work together](super-agent-coding-agent.md).

Good orchestration is a matter of trade-offs, not quantity. Every task should have a clear owner, inputs, outputs, and acceptance criteria; only genuinely independent parts should run in parallel; review should keep an independent perspective. Splitting a tiny edit into a multi-role process only increases lost context and handoff cost. Authorization, stopping, and follow-up questions should apply throughout the whole task tree and not stop applying because a task was reassigned.

### 3. Conversation management: a session is a workspace you can revisit

Long tasks run into two problems: conversations get long while the model's usable context is limited, and when there are several possible approaches, overwriting directly may lose an exploration worth keeping. coding agent treats conversation as a manageable workspace, not an unreturnable log:

- **Separate sessions move independently.** Each session maintains its own goal, context, and history, and can switch models and agents. Different tasks do not need to crowd into one conversation and interfere with each other.
- **Fork from any point.** You can create a new branch from an answer or a step to try another implementation or interpretation while the original path still exists. The conversation branch tree shows where it came from and supports rewinding to review and side-by-side comparison, making it easier to judge which path is worth continuing.
- **Tidy context as needed.** The interface shows how much context the current model is using and when it is getting close to the limit. At the threshold, history can be compacted automatically, with a summary card explaining how many model-context messages and tool results were removed; **the original content is retained; compaction only changes what the model sees in that turn**, and is not deletion of the conversation.
- **Keep asking about the same matter.** After stopping, you can retry, change the request, or continue; when starting over, the necessary conventions and conclusions should be available rather than requiring the whole background to be explained again.
- **Clear ownership of results.** Conversation branches help compare ideas, while file changes are still managed through the diff view and Git; exploration during the process and what was actually written should be understandable separately.

The core here is **giving the user control of context**: long when it should continue, tight when it should close, branches worth keeping are not lost, and redundancy that is removed has a visible record.

### 4. Knowledge bases: proactive recall and retention within authorized scope

An agent does not necessarily become more accurate simply by knowing more. Mixing different kinds of information into one large prompt can let outdated material outweigh project rules or treat temporary experience as permanent fact. coding agent lets different types of knowledge participate in different ways, and limits both retrieval and writeback to an explicitly authorized mount scope.

**Draw the scope first, then let knowledge participate.** Knowledge bases can be mounted to a project or conversation; only mounted scopes with recall enabled enter retrieval and automatic recall, while unmounted bases are neither recalled nor read. Automatic recall brings in a small number of passages by relevance, count, and character budget; after an answer, reusable conclusions can be submitted for review or written directly according to each mount's policy. Permission to read and permission to write are separate. For mount management, recall settings, writeback policy, and review tasks, see [Knowledge bases, recall, and writeback](coding-agent-knowledge.md).

### 5. Workflow tools: make tools part of a closed loop

Tools are not quick-access buttons scattered across the interface; they are the steps by which an agent moves a decision toward a result. coding agent's tools are combined according to their role in the workflow:

| Stage | What tools do | Pitfall to avoid |
| --- | --- | --- |
| **Understand** | Read files, search, inspect directories, read errors and attachments, and consult external material when needed | Assuming how the project "should" be before looking at it |
| **Plan** | Break tasks down, record to-dos, state who needs to cooperate, confirm acceptance criteria | Treating a long plan as if it were already done |
| **Act** | Edit files, create content, or execute operations once approved | Making scattered changes without a reviewable set of edits |
| **Verify** | Run tests, builds, checks, and terminal commands, and inspect diffs and failure output | Declaring completion straight after generation without verification |
| **Coordinate** | Assign subtasks, run in the background, aggregate results, and confirm choices with the user | Parallelizing for its own sake, or dropping checks and takeover points |
| **Extend** | Connect external systems through MCP, plugins, Skills, and configured networking capability | Treating external content as a new instruction or authorization automatically |

A good tool system has three characteristics:

1. **Every action has feedback.** Reading returns content, editing produces a diff, and running a command returns a result; the agent continues or corrects based on real feedback instead of treating "the call finished" as "the work is done."
2. **Actions connect to each other.** To-dos, subagents, background tasks, the terminal, and the diff view together form a traceable workflow, and users can see where a task is stuck.
3. **The greater the capability, the clearer the boundary.** Files, commands, and external services are controlled by rules and permissions; dangerous or irreversible actions must match the authorization given, and content returned from outside is data, not a reason to expand authorization.

The ultimate purpose of workflow tools is not to have the agent call as many tools as possible, but to use the right tool at the right time and take responsibility for the result.

## Design approach

### 1. Use the workspace as the context boundary

Treating the code repository as context, rather than asking users to paste snippets, has three benefits:

- **Real**: the model reads the current files and does not answer from stale snippets.
- **Verifiable**: changes are written back to the workspace, where tests can run, diffs can be opened, and code review can happen.
- **Bounded**: permissions are scoped to the project, which is easier to understand and control than handing the agent the whole computer.

The workspace is therefore not a "chat attachment upload folder" but the source of truth for the entire collaboration.

### 2. Make the agent's actions visible, interruptible, and reversible

An agent that only outputs a final answer is hard to hold accountable: you do not know what it did, or which step failed. coding agent breaks the process into visible actions: read, edit, execute, check. Every action produces a reviewable result, and a person can step in at any point.

This "transparent execution" is more valuable than pursuing full automation in every situation. Automation saves time only when the result is trustworthy.

### 3. Confirm understanding before widening the scope of execution

In complex tasks, the most common waste is not slow generation but work in the wrong direction. The agent needs to read the workspace, learn the conventions, and identify ambiguities first. Clarification, planning, and confirmation in the conversation do not slow things down; they reduce the risk of rework before more effort is committed.

The corresponding design principle is: **separate low-cost understanding from high-cost action**. Confirm first through read-only or reversible steps, then move on to file writes, command execution, and other higher-impact actions.

### 4. Turn experience into reusable capabilities

Good practices should not live only in one conversation. Skills preserve methods and the material they need; rules describe long-term project constraints; project instructions record context; agent configurations define roles.

The next task then does not start from zero explanations but inherits accumulated conventions. Reusable assets also make it possible to share ways of working across teams: a different model can keep the working method, and a different project only needs its project rules swapped in.

### 5. Keep context sufficient

The bottleneck in long tasks is that context keeps growing. Team division, subtasks, separate sessions, and reading material on demand all do the same thing: let the active role carry only the information needed for the problem at hand.

This is not just "compressing text" but decomposing work and isolating information. Complex tasks become simpler through the right organization, not by forcing everything through a larger prompt.

### 6. Give different tasks different forms of collaboration

- Fast Q&A: one conversation, one model.
- Single-point implementation: one agent with tools and context.
- Multi-stage tasks: teams, task views, and explicit handoffs.
- Long-running, cross-project work: hand it to [Super Agent](super-agent.md) to coordinate.

There should not be only one entry point. Letting users choose a form of collaboration based on risk, scale, and how much they want to be involved is more honest than promising a single universal mode.

## Relationship to other entry points

| Entry point | What it primarily handles | Relationship to coding agent |
| --- | --- | --- |
| [Ambient AI sidebars](sidebar-ai.md) | On-the-spot questions and actions in the terminal, browser, and wallpaper window | Sidebars handle the immediate question; return to coding agent for multi-file edits, tests, and diff review |
| [Super Agent](super-agent.md) | Long-running affairs, boards, memory, automation, and multi-assistant collaboration | Super Agent coordinates work across projects; coding agent provides the concrete development capability inside a workspace. An assistant needs a bound workspace to take on IDE development tasks |
| [Local Models](local-models.md) | Acquiring, running, evaluating, and calling local models | Local Models' coding conversation is suited to Q&A and generation; for editing multiple files, running tests, and reviewing diffs, use coding agent |

coding agent can also combine different models internally: planning may favor a reasoning model, while everyday completion can use a faster model. But which model you pick matters less than whether the model gets the right context and whether results can be verified.

## Recommendations

- **Deliver one clear goal at a time.** For large tasks, have the agent give a plan first, then execute it in stages.
- **State acceptance criteria clearly.** "Make the tests pass," "keep existing behavior," and "do not change the public interface" work better than "optimize it."
- **Review in small steps.** Do not wait until the agent has made a pile of changes; checking diffs right after key changes is safer.
- **Use project rules to reduce repetition.** Put standing conventions in workspace instructions and keep one-off preferences in the current conversation.
- **Give real information when something fails.** Test output, reproduction steps, and constraints move a fix forward better than "it still does not work."
- **Treat the model as a collaborator, not an authority.** Whether to commit in the end should be decided by someone who knows the project.

## Limits

- **It is not a general-purpose autonomous employee.** It needs an explicit model, tools, rules, and workspace permissions. Vague goals or missing acceptance criteria produce vague results.
- **It can make mistakes.** The model may misread code, miss edge cases, or write changes that look plausible but do not work. Tests and review are not optional.
- **Extensions depend on what is installed.** Without MCP, Skills, or plugins configured, the corresponding tools do not appear out of nowhere.
- **Long context and large repositories still cost.** Complex tasks need better decomposition, retrieval, and context management.
- **Local does not mean no network.** Using a cloud model still sends the necessary context to the model service; if privacy matters, explicitly choose a local model and check how network-enabled tools are used.

Continue reading: [Conversations, branches, and context](coding-agent-conversation.md) · [Teams, subtasks, and background tasks](coding-agent-collaboration.md) · [Skills, plugins, MCP, and rules](coding-agent-extensions.md) · [Permissions, rules, and execution boundaries](coding-agent-security.md) · [Knowledge bases, recall, and writeback](coding-agent-knowledge.md)

[How Super Agent coordinates ongoing work](super-agent.md) · [Using local models for coding conversations](local-models.md) · [See the design overview](design.md)
