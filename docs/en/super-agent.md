# Super Agent: Assistants That Keep Working

[Back to Yuna README](../../README.en.md) · [Documentation index](README.md) · [简体中文](../zh/super-agent.md)

## In one sentence

**Super Agent is an assistant platform that turns one-off conversations into an ongoing work system.** It has Bots, group chats, a requirements board, projects, tasks, computer, knowledge base, Skills, schedules, events, memory, and observability, so work can keep moving without depending on any single conversation.

An ordinary assistant optimizes "the quality of this round's answer." Super Agent goes further and optimizes "whether a piece of work can continue from request to completion across conversations, days, and projects."

![Super Agent workbench: sidebar, current assistant, and suggested tasks](../assets/super-agent-home.png)

*The Super Agent workbench: requirements, knowledge base, apps, observability, and assistants on the left; the current assistant and example tasks in the main area.*

![Super Agent requirements board](../assets/super-agent-board.png)

*The requirements board: capture things to follow up as cards, filter by project and time, and create, archive, or search requirements.*

## What problem it solves

If AI is only used for instant Q&A, much work breaks off when the conversation ends:

- Something you said you would follow up on last week has no context today.
- Multiple assistants work separately, but nobody knows the overall progress.
- It stops when you are away, yet keeps going when it needs your decision.
- Project conventions stated many times are forgotten in a new conversation.
- Websites, email, or repositories that need periodic checks must be opened by hand every time.

Super Agent's answer is not "make the conversation longer" but to introduce a set of stable work objects: **assistants, requirements, projects, tasks, and memory**. Chat negotiates intent, the board gives work a place, tasks handle execution and records, and schedules and events keep work going when no new message arrives.

## Core objects

| Object | What it is | Why it is needed |
| --- | --- | --- |
| **Bot (assistant)** | An AI persona with a name, avatar, responsibilities, workspace, and long-term memory | Keeps collaborators stable; knows "who should do it" and "what is remembered" |
| **Group chat** | Multiple Bots collaborating in the same conversation; can have team settings and a task board | Complex work is not single-point Q&A; it needs division of labor and shared, visible context |
| **Requirement card** | A piece of work that can belong to a project and has a number, status, description, and activity log | Gives work a single entry point, so progress does not require digging through chat history |
| **Project** | A group of requirement cards with a description, directory, repository, and project memory | Keeps different goals separate; supplies background to that project's tasks rather than to every task |
| **Task** | A specific execution run and a record of its steps, which can be linked to an assistant, a requirement, and a session | Distinguishes "replied with a sentence" from "completed a piece of work" |
| **Workspace** | A local directory an assistant is allowed to bind to | Controls the scope of access; not every assistant can read all your projects |

### What the statuses mean

The board uses plain columns to answer "who is needed now":

- **To do / In progress**: not started yet, or underway.
- **Waiting for you**: the agent is waiting for your confirmation, more information, or a choice.
- **Done**: this requirement has a result you can inspect.
- **Cancelled / Archived**: no longer being worked on, or kept as history for future reference.

"Waiting for you" is an important signal: it surfaces things that need a human decision from amid countless messages instead of leaving you to watch for them yourself.

## Starting with your first requirement card

### 1. Prepare an assistant

Create a Bot from a template or from scratch. Give it a name, responsibilities, and a workspace. Templates come with common Skills and scheduled tasks, which suits quick trials; a Bot you create yourself can start with simple responsibilities and grow from there.

The workspace limits which development tasks it can take on. If you want a Bot to help develop a project, bind that local workspace to it first.

### 2. Make a request

You can say what needs to be done directly in a conversation, or create a new card on the board. Cards suit long-running items that need follow-up, assignment, or visibility for others; one-off Q&A does not have to become a card every time.

If a requirement belongs to a project, put it there: the project number makes it easy to reference, and the project description and memory supply context for related tasks.

### 3. Watch it make progress

Open the work panels on the assistant's right side to check what you need:

- **Computer**: what the Bot is doing; you can take over when needed.
- **Tasks**: how far this piece of work has got, what it called, and where it failed.
- **Details**: responsibilities, workspace, and current tasks.

You can see the current status on the card. When it moves to "Waiting for you," respond in the corresponding task or conversation.

### 4. Let experience stick

After a task is complete, summarize effective practices, write them into a Skill, or put confirmed facts into memory. Next time similar work comes up, you do not have to teach it all over again.

## Capabilities in detail

### Assistants and group chats

Each Bot is a long-lived collaborator with its own identity and responsibilities, conversation history, and right-side panels. You can pin frequently used conversations, create new ones, and delete them; deleting a Bot also deletes its conversation history, so do so carefully.

Group chats bring multiple Bots into the same conversation, which suits matters where different roles need to discuss or divide work. Beyond chatting, a group chat also offers team settings and a team task board, so division of labor does not rely only on @-mentions. As collaboration grows, making task boundaries and owners clear at the start is more effective than having every Bot answer at once.

Group chats are for "working together," while the right-side panels are for "tracking work"; the two can coexist.

### Requirements, projects, and the board

The requirements board organizes work around cards:

- Cards can be filtered by project, creation time, and keyword.
- A project can have a number prefix, description, local directory, repository address, and project memory.
- Cancelled and archived cards are collapsed and kept, so they are not mistaken for to-dos.
- A task can be started, cancelled, or marked complete when needed; the action tells you whether it will affect tasks that are still running.
- An assistant can view the requirements related to it and work around them.

Separating projects from cards answers two different questions: **"Where does this belong?" and "Where is this right now?"** The project supplies long-term background; the card records one specific delivery.

### Tasks and computer

Super Agent does more than chat. It can have assistants execute multi-step tasks and record the process in a task. The task panel answers "how much was done, what was used, how long it took, and whether anything failed." When work has to happen in a real code workspace, Super Agent hands it to a bound coding agent conversation: the board keeps requirement status, while coding agent owns edits and verification.

The computer panel shows the desktop the assistant is operating and what it is doing. It mainly serves tasks that need to look at an interface, click, or type, as well as operations in the browser. You can take over the computer when needed and have it hand a particular step to you.

Letting an agent operate a computer is not "unlimited control." It should obey your authorization and scenario rules: which operations need to ask first and which it may complete on its own should have clear signals in the interface.

### Knowledge base, Skills, and demos

- **Knowledge base** stores material that Bots reference, so answers do not rely only on the model's own knowledge.
- **Skills** are where methods get captured. You can create them, import them from a share link or file, install them from the Skills marketplace, or **demonstrate** a process on the computer and let the assistant turn the browser actions into a Skill.
- Demo recording only records operation information within the browser and does not actively record passwords; during recording, other background tasks queue for the computer to avoid interfering with one another.
- Skills can be exported and shared. Before sharing, check whether the workflow contains personal data or sensitive steps, and do not share account credentials.

What a demo produces is a "first draft"; before publishing, review it, remove unnecessary steps, and try it out on a real task.

### Schedules and events

**Schedules** let assistants work on a plan, for example organizing information once a day or checking project progress once a week; **events** let them respond when something changes at a source. The schedules and events in the right panel show recent runs, results, whether items were filtered out, and failures.

Not every event is worth interrupting someone for. Super Agent uses filtering and bundling to turn many small items into material that can be handled; configuration decides what to keep and what to ignore. For external accounts or channels, you need to authorize access yourself and accept the relevant service limits.

### Memory

Memory has different scopes:

- **Assistant memory**: a Bot's own long-term preferences and facts.
- **Project memory**: conventions that belong only to that project, read by assistants working on that project's requirements.
- **Conversations and material**: the current conversation context or referenceable material.

This layering prevents temporary information from spreading into global facts. Memory also needs maintenance: outdated preferences should be edited, incorrect conclusions deleted, and not every conversation should automatically be treated as truth.

### Observability

The observability page answers "how much was spent, how much was done, how fast it was, and where errors occurred" across time, Bot, model, and task. You can see cost, token usage, success rate, response speed, failed tasks, and trends over time.

The design idea here is **to make the cost and behavior of automation explainable**. As you hand more work to assistants, you should be able to answer which model, which task, or which retry caused a cost or a failure, rather than seeing only a total.

### Apps, knowledge base, and external capabilities

The "Apps" section of the sidebar manages external tools and services that can be connected; the "Knowledge base" stores content that can be referenced. Together with extensions such as Skills and MCP, they make up where Super Agent's capabilities come from.

Built-in capabilities cover basic conversation, tasks, and memory; more complex capabilities come in through extensions. This division keeps the core light and lets users decide which external systems assistants may access.

## Design approach

### 1. Work objects are more stable than chat history

Chat history grows with time but struggles to answer "how is this thing going right now." Requirement cards, projects, and tasks provide stable identifiers and states, making tracking, assignment, archiving, search, and cross-conversation references possible.

This is the most fundamental difference between Super Agent and ordinary chat: **chat is a way to interact, not the only carrier of work**.

### 2. Separate conversation from execution

In ordinary chat, one sentence may be "discussion," "decision," and "execution request" all at once, making it hard to tell whether it took effect or needs confirmation. Super Agent puts intent in the conversation, decisions awaiting confirmation in "Waiting for you," execution in tasks, and long-term tracking on the board.

With them separated, the same piece of work can keep running without interrupting the current discussion; after a restart or a change of session, its state is still there.

### 3. A person at the key moments, not clicking every step

Full automation is often untrustworthy, while full manual control loses the value. A more reasonable boundary is:

- Low-risk, reversible steps may proceed autonomously.
- Operations that decide direction, grant authorization, or may have external impact stop and wait for a person.
- Important results need an inspectable process and the ability to be undone.

"Waiting for you" is not a failure; it is a human confirmation step deliberately kept in the design. Trust comes from visibility and control, not from the assumption that "it never makes mistakes."

### 4. Permissions come from the bound scope

A Bot is not a super-process with access to everything. Workspace binding limits the projects it can touch; access to models, tools, and channels needs explicit configuration; external actions must fit within granted permissions.

So having many Bots side by side does not automatically widen each Bot's permissions. Least privilege makes the system easier to understand and audit.

### 5. Memory has boundaries; context stays useful

Remembering everything globally makes context increasingly noisy. Layering memory by assistant and project keeps temporary preferences from polluting every task, and lets every task in a project draw on that project's knowledge.

Good memory is not just "remembering a lot"; it also has to be editable, deletable, and explainable.

### 6. Automation must ultimately be observable

The more assistants there are and the longer they run, the more you need to know which tasks succeeded, which failed, which model consumed cost, and which scheduled tasks were often skipped. The observability page turns "I think it is working" into "I can see what it did."

## Division of labor with other entry points

| Scenario | Recommended entry point |
| --- | --- |
| Editing code in a project and running tests | coding agent |
| An assistant that remembers rules, follows up on multiple requirements, and checks things on a schedule | Super Agent |
| Running models on your own computer for private creative work or analysis | Local Models |

Super Agent is a **coordination layer**. It can organize assistants, call tools, and schedule time around a requirement, but actually editing a local project still requires a bound workspace and the engineering capabilities of coding agent; complex coding tasks are then split across agent teams inside coding agent.

This is not duplicated effort but different responsibilities: Super Agent cares about "why it should be done, how far along it is, and who we are waiting for"; coding agent cares about "how to get it right in real code."

For the handoff contract, workspace binding, status returns, and permission boundaries, see [How Super Agent and coding agent work together](super-agent-coding-agent.md).

## Recommendations

- **Start with one thing.** You do not need to create many Bots, projects, and scheduled tasks from day one.
- **Give each Bot clear responsibilities.** The more specific the responsibilities, the easier it is to know when to ask that Bot.
- **Use the board and conversation for the right things.** Create a card for what needs follow-up; chat directly about questions that can be answered on the spot.
- **Write project conventions into project memory.** That saves repeating them in every card.
- **Take "Waiting for you" seriously.** The system is waiting on you; it should not be brushed past like another message.
- **Check observability regularly.** Watch for failures, repeated retries, and changes in cost.

## Limits

- **It needs a separate runtime module.** Super Agent's capabilities come as an independent module; on first open, choose a trusted module you have downloaded. The installer does not include it automatically.
- **It depends on models and tools.** Without a configured model, workspace, or tools, the corresponding work cannot be done.
- **It is not mind reading.** Unclear requirements, missing project files, or an external account without permission will make tasks stop or fail.
- **External actions have real consequences.** Sending messages, writing files, and running commands can affect other people or data; these actions should start from authorization and confirmation boundaries.
- **The number of Bots is not output.** The more complex the collaboration, the more it needs clear responsibilities, tasks, and a person to accept the results.

Continue reading: [How coding agent works](coding-agent.md) · [How local models become shared infrastructure](local-models.md) · [Design Overview](design.md)
