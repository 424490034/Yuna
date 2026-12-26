# Design Overview

[Back to Yuna README](../../README.en.md) · [Documentation index](README.md) · [简体中文](../zh/design.md)

## Yuna's core thesis

Yuna is not building a chat tool that can answer anything; it wants to turn AI into a work environment you can use over the long term. To do that, it has to solve three groups of problems at once:

- **Capability**: Can the model get the right context? Can it use tools to complete actions?
- **Control**: Who authorizes? Can the process be seen? After a failure, can it stop, revert, and retry?
- **Continuity**: Can work continue across a conversation turn, a close, or even multiple projects?

Yuna therefore splits into different entry points by the nature of the work, rather than cramming every feature into one input box.

![Yuna desktop main screen: several entry points share one desktop](../assets/软件主界面演示图.png)

*Entry points are divided by the work object, but share one desktop, local data, and the same model and tool capabilities.*

## A conceptual diagram

```mermaid
flowchart TB
    U["User"] --> A["AI Assistant<br/>Everyday Q&A and tool calls"]
    U --> C["coding agent<br/>Engineering tasks in the workspace"]
    U --> S["Super Agent<br/>Ongoing affairs and assistant collaboration"]
    U --> L["Local Models<br/>Local and optional remote model workbench"]

    A --> SH["Shared capabilities<br/>Models · Tools · Skills · Memory · Permissions"]
    C --> SH
    S --> SH
    L --> SH

    SH --> DATA["Local data and workspaces<br/>Projects · Files · Sessions · Configuration"]
    L --> ENG["Pluggable inference engines<br/>Local / Cloud / Rented compute"]
```

This diagram is a tool for understanding the product's division of labor, not a module inventory. It makes two points:

1. **Different entry points.** Different work objects need different interfaces and interaction rhythms.
2. **Shared capabilities.** Models, tools, Skills, permissions, and local data should be shared by more entry points instead of rebuilt for each one.

## Why not one universal chat box

A chat box can answer almost any question, but it struggles to express "this item is waiting for my approval," "which three files did this change touch," or "how much has this assistant done in the past week."

Forcing all states back into the message stream has three consequences:

- People have to search a long conversation for what they should do now.
- Execution results cannot be reliably tied to a trackable object.
- Scheduled tasks and events running automatically have nowhere to live.

So Yuna lets **the work object determine the interface**:

| Work object | Entry point | Main interaction |
| --- | --- | --- |
| A question and discussion | AI Assistant | Conversation, tool calls, results |
| A local code project | coding agent | Workspace, editor, agent, terminal, and diffs |
| A matter that needs ongoing follow-up | Super Agent | Requirement cards, tasks, projects, memory, and waiting for a person |
| A model and its experiments | Local Models | Model library, presets, applications, datasets, benchmarks, and API |

The same model capabilities can appear in these entry points without forcing them to share the same pages and ways of operating.

## Six principles throughout

### 1. Center on real work objects

Context is not a few paragraphs pasted into a chat box; it is the file, project, requirement, or model that is actually being worked on. Real objects let answers be verified and give edits, reruns, version records, and permission control somewhere to attach.

**The pain it addresses**: previously every task needed the background explained again, and it was hard to confirm what the model had changed.

### 2. People decide permissions and pace

The more capable AI becomes, the less it should chase "fewer clicks" alone. Yuna treats confirmation, pause, stop, retry, and human takeover as normal operations, not exception handling.

The higher the risk and the greater the external impact of a step, the more it should be confirmed first; only repetitive, low-risk, reversible steps are suited to automatic completion. Automation can be adjusted per project and tightened at any time; what matters is that users understand what they have opened up and how the default policy affects them.

### 3. Work can continue

A session can end; the work does not have to. Terminal sessions keep running after their windows close; Super Agent's tasks, requirements, and memory do not depend on a single chat; creative projects in Local Models have history and recovery; a restart does not wipe out work already completed.

The point of persistence is not to save everything, but to let effective work that has already happened be used further.

### 4. Local first, external on demand

Yuna treats local files, local sessions, local models, and local tools as the baseline experience. Cloud models and external services are optional capabilities: when users enable them, the data and capability boundaries should be clear.

This principle does not oppose the cloud; it opposes **implicit dependence**: users should know what is on the machine, what is remote, and what leaves the computer.

### 5. Capabilities should be reusable and composable

Skills, rules, project memory, creative settings, model presets, and benchmark tasks are all reusable assets. They can be exported, shared, or moved, and shared across entry points.

This lets users accumulate value as they use the product: not just one result, but their own methods, material, and evaluation systems.

### 6. Treat observability as essential

When AI is executing behind the scenes, what users fear most is not "it says it will take a long time" but "not knowing what is happening." So terminals keep history, tasks record steps, Local Models show load and request state, Super Agent provides an observability page, and coding agent shows diffs and tool activity.

Observability is not decoration for engineers; it is the precondition for users to dare to delegate.

## Key trade-offs

### Do not turn "local" into a moral judgment

Yuna supports local models but does not imply that cloud models are necessarily untrustworthy. The real goal is to give different needs different choices: local for sensitive material, cloud for complex reasoning, rented compute for the occasional heavy job. What matters is that users know what they chose.

### Do not treat "automatic" as the only direction of progress

More automation does not necessarily mean less to worry about. If people do not know when it will act, how to stop it, or how to recover from errors, automation adds anxiety. Yuna's automation must come with state, permissions, and rollback mechanisms.

### Do not sacrifice understandability for extensibility

Skills, MCP, plugins, and modules let capabilities grow, but users still need to know what capabilities they bring and what they will access. The number of extensions is not the goal; being explainable, controllable, and removable is what matters.

### Do not pretend models never make mistakes

Model output is not fact. coding agent needs tests and review, Local Models need evaluation, and Super Agent's external actions need confirmation. Yuna does not dress up "generation" as "completion" through copywriting.

## Three typical workflows

### Fix a problem in a project

1. Describe the problem on a requirement card in Super Agent or in a new coding agent conversation.
2. coding agent reads the workspace, locates the relevant code, and proposes a change.
3. The diff goes into review and the change is visible in the interface; tests and builds run in the terminal.
4. If tests fail, iterate; once they pass, the user decides whether to commit.
5. Super Agent's task and board retain the full history and outcome of this requirement.

Throughout the chain, **responsibility is clear**: the model proposes and executes steps, tools return real results, and a person decides whether to accept and deliver.

### Write a long-form story

1. In the Local Models workbench, choose a model suited to creative writing and set up hardware and context first.
2. Create a project and organize setting collections, style, and chapter structure.
3. Move forward through planning and scene-by-scene writing; review, edit, rewrite, or stop at any time.
4. Use continuity checks to locate conflicts and benchmarks to compare model performance.
5. For further creative exploration, switch to Adventure mode; for rigorous reference, use document Q&A to cite local material.

Creative output and intermediate state stay in the local project, not scattered across multiple chat windows.

### Collect and process information every day

1. Create a Bot for that responsibility and configure the sources it can access and the model.
2. Set schedule or event triggers, and which cases are worth keeping.
3. After a run, inspect the results; when a decision is needed, it moves to "Waiting for you."
4. Check run counts, failures, and costs on the observability page; distill effective methods into Skills.

Automation does not erase the human role: it collects and prepares for you and leaves the decisions to you.

## How reliability is built

Reliability is not the sentence "we handle errors"; it is a set of experience guarantees:

- **Visible intermediate states**: loading, in progress, waiting for confirmation, error, complete — never dressed up as already successful.
- **Recoverable failures**: tasks, terminals, model instances, and wallpaper each have their own recovery or retry entry points.
- **Cancellable and stoppable**: a long task should not be impossible to reclaim once started.
- **Idempotency and duplicate prevention**: important actions avoid repeated execution from repeated clicks.
- **Permission and data isolation**: different projects, assistants, models, and presets do not contaminate one another.
- **Traceability**: when something goes wrong, it is possible to identify which request, model, command, or task.

These principles are implemented differently in different entry points, but the goal is the same: **let users feel confident handing over real work.**

## Who Yuna is for

- People who develop often and want an agent that does more than give advice: one that can act inside the project and be verified.
- People advancing multiple projects who need an assistant to remember context over the long term and follow up for them.
- People with a local GPU, or who value data control and do not want to depend entirely on online services.
- People who want to turn how they use AI into Skills, rules, and evaluations rather than scattered chats.
- People who want files, a terminal, a browser, content, and AI in one desktop.

Yuna does not try to replace every tool for everyone. If you only need a quick question, without project context, permission control, or long-term records, an ordinary chat tool may be lighter. Yuna is for scenarios where **AI is to be used as a sustainable way of working**.

Continue reading: [coding agent](coding-agent.md) · [Super Agent](super-agent.md) · [Local Models](local-models.md) · [AI Assistant and Desktop](desktop-and-assistant.md)
