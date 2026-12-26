# coding agent: teams, subtasks, and background tasks

[Back to Yuna README](../../README.en.md) · [Documentation index](README.md) · [简体中文](../zh/coding-agent-collaboration.md) · [coding agent overview](coding-agent.md)

## One-sentence positioning

**coding agent can let one agent work independently, divide unrelated work among subtasks or specialist roles, and run long commands in the background.**

Not every task needs a team. Most small changes are faster and use less context with one agent; division of labor pays off when work truly includes independent investigation, parallel implementation, independent verification, or different specialties.

## Three ways to collaborate

| Form | What it solves | When to use |
| --- | --- | --- |
| **Single agent** | One executor reads the project, edits files, and verifies | Routine work with a clear goal and limited scope |
| **Subagents and background tasks** | Moves parallel investigation or long commands out of the current conversation so the main flow continues | Several independent exploration directions, or builds and tests that need waiting |
| **Agent team** | Gives implementation, testing, review, and other duties to different roles and tracks tasks and delivery | Multi-stage or cross-domain engineering work needing independent review |

All three share the same workspace, tools, and permissions; they are not separate products. Which one to choose depends on whether the task splits into clear units of responsibility and how often you need to step in.

## Subagents and background tasks

![Agents / Tasks panel](../assets/coding-agent-agents-tasks.png)

*When there are no subtasks yet, the Agents / Tasks panel shows guidance; after subagents start, ongoing subtasks appear here.*

- **Subagents handle independent subproblems.** Unrelated searches, analysis, or checks can go to subagents; each subtask has a clear goal and result, then reports back to the main conversation.
- **Background tasks carry long-running work.** Builds, tests, dev servers, or long commands can run in the background while the foreground continues elsewhere; check the result after completion or failure.
- **Task state stays visible.** The Agents / Tasks and background task panels show what is running, what has finished, and what needs attention, without repeatedly asking "is it done?"
- **Command output can be reviewed.** Background tasks keep the command, state, duration, and output summary; expand the log or tail to see which step failed instead of relying only on an exit code.
- **Tasks can be stopped and continued.** Running work can be aborted, and a failed or interrupted task can be retried from its result; records left after stopping still help diagnose why.
- **Results return to the main flow.** When a subtask finishes or a background command returns, the agent can use the result in its next decision; you can also inspect it and decide whether to continue.

Subagents suit **work that can be completed independently with a clear deliverable**. If two steps depend heavily on each other or need to share temporary context, splitting adds handoff cost. Background tasks also need clear completion conditions and a place for logs; otherwise "running in the background" merely hides the problem.

## Agent teams

![Team and role model settings](../assets/coding-agent-team.png)

*Role model overrides in team settings: models can follow the current conversation or be set per role; the role library provides responsibility summaries.*

Agent teams are for tasks needing multiple professional perspectives. A team has explicit leads, members, and review roles instead of simply broadcast-sending the same sentence to several agents.

- **Built-in and custom teams.** Use the built-in specialist role library, where the team lead chooses which members are actually needed; or maintain a custom team across projects.
- **Custom team.** Maintain roles, responsibility briefs, tool scopes, and default models yourself, shaping a way of working that fits your project.
- **Plan and delivery review.** Configure reviewer roles separately for planning and delivery; implementer and checker need not share one perspective, reducing "I wrote it and I say it is fine."
- **Task ownership and progress.** When team tasks exist, the board lists pending, in-progress, and completed work with owners; members own their tasks, and the coordinator breaks work down and integrates it.
- **Models can vary by role.** Planning, implementation, and review can use different models; when not set, they follow team or current-conversation settings instead of requiring duplicate configuration.
- **Teams do not bypass permissions.** Team and subagent usage counts toward budgets, and file, command, and tool actions remain subject to workspace and permission rules.

Team mode adds coordination, handoff, and verification overhead. For one copy change, one test, or one concrete question, a single agent is more direct; a team pays off only when work genuinely needs multiple perspectives or parallel independent work.

## Keeping tasks and delivery aligned

- **Create tasks before assigning them.** Break goals into work that can be claimed, executed, and accepted, rather than saying "everyone take a look."
- **An owner answers for the result.** Every task has an explicit owner and completion criteria; the coordinator does not hide incomplete parts for members.
- **Review stays independent from implementation.** Plan review checks scope and dependencies before action; delivery review checks results, risks, and missing verification afterward.
- **A person can step in at any node.** Pause, stop, question a member, change task scope, or take the conclusion back to a single agent to finish.
- **Final results return to files.** Team output is not a paragraph saying "we are done"; it is workspace changes, command results, and reviewable diffs.

## Recommendations

- **Start with one agent.** Consider division only when independent subproblems or independent review truly appear.
- **Give each member clear input and acceptance.** More specific responsibility briefs make handoff and checking easier.
- **Leave waiting to the background.** Continue with other work after moving a long command there, but keep logs and state that let you locate the result.
- **Read review comments critically.** Review roles offer perspectives, not guarantees; key conclusions still need tests and your review.
- **Control team size.** More members mean more context handoff and coordination; enable only roles you really need.

## Boundaries

- **Division does not make complex work automatically correct.** If goals are vague and acceptance is missing, multiple agents simply go in different directions faster.
- **What a subagent sees depends on handoff and permissions.** A role does not automatically receive the whole conversation or the whole computer; missing information still has to be supplied or authorized.
- **Background does not mean permanent.** Tasks may fail, time out, or be stopped; closing windows, restarting, and resource reclamation can affect running work. Important results should land in files or durable records.
- **Teams face the same budgets and rules.** More calls mean higher cost, and the risk of mistakes does not disappear because several people took part.

Continue reading: [Conversations, branches, and context](coding-agent-conversation.md) · [Permissions, rules, and execution boundaries](coding-agent-security.md) · [coding agent overview](coding-agent.md)
