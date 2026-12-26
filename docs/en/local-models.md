# Local Models: Your Own Models, on Your Own Terms

[Back to Yuna README](../../README.en.md) · [Documentation index](README.md) · [简体中文](../zh/local-models.md)

## In one sentence

**Local Models is a complete model workbench in Yuna for managing, running, evaluating, and using models.** From discovery and download, hardware fitting, and load configuration to coding conversations, writing, adventure, reverse-engineering exercises, document Q&A, datasets, benchmarks, and serving a compatible API to other programs, it covers both ends of the model lifecycle.

"Local" does not mean local only: the same entry point also lets you select cloud models and rent compute. But it starts from local inference: the models, sessions, creative content, and logs are in your hands first.

![Local Models workbench: model launch, hardware overview, unified API, and next steps](../assets/local-models-workbench.png)

*The Local Models workbench brings model selection, resource estimates, hardware overview, the unified API address, and first-use steps into one place.*

## Before you start

### A separate engine module

Yuna's installer does not carry an inference engine or multi-gigabyte model weights. Before using local inference, you need to:

1. Obtain and install the Local Models engine module for your platform. The module contains the engine and its runtime dependencies and is distributed separately from model weights.
2. Select that module directory when the Local Models window opens for the first time.
3. After the module passes source and integrity verification, go to the model library to download, import, or load models.

This is not meant to set a barrier; it separates two things that would otherwise grow together: the app can update lightly, and engines and models are chosen separately according to hardware and needs. Trusted signing also prevents loading executable modules of unknown origin.

If no module is installed yet, the interface still shows the explanation and selection entry normally rather than crashing or sitting on a blank page.

### Matching hardware and models

Local inference speed and capability depend on the CPU, memory, GPU VRAM, drivers, and the model itself. More parameters usually mean more VRAM is needed; quantization reduces usage but comes with different quality trade-offs. Learn your VRAM and available memory first, then start with a size that fits.

Yuna tries to make this explicit: before loading, it gives resource estimates, lets you adjust context length, GPU offload layers, KV cache, and sampling settings, and saves them as reusable presets.

## The model lifecycle

### 1. Get models

In the **model library** you can:

- Discover and download models such as GGUF files suited to the current engine, and vision projector files;
- View download progress and pause, resume, or cancel;
- Import models already on disk;
- Convert, quantize, merge LoRA adapters, and perform other offline processing on supported models;
- Choose the model directory and check local disk usage.

Download mirrors and local import offer different paths for restricted networks or environments without public internet access. Users are responsible for confirming download sources and model licenses.

### 2. Fit and load

A model is not "pick it and run." The same model can use very different resources and behave very differently under different context lengths, offload settings, and caching strategies. The model details page therefore puts parameters, resources, presets, and load state together:

- Save different load presets for different tasks.
- Check whether the current resources can fit a model before loading it.
- Choose default parameters to reduce repeated setup.
- View loaded models, runtime status, and logs, and unload or reload when needed.

### 3. Use models

A loaded model can be used by the different applications the workbench provides. The model library is the shared foundation; the applications only decide the prompt, task, and interaction style.

### 4. Evaluate and improve

It is hard to pick the right model or settings on "it feels good" alone. The workbench provides datasets, writing benchmarks, and observability, comparing different models, quantization levels, or sampling settings on the same set of tasks. Results should be recorded so the next choice has a basis.

## Feature map

### Workbench and model library

- **Workbench**: an overview of current runtime status, loaded models, and common entry points.
- **Model library**: model download, import, conversion, quantization, presets, resource estimates, and load control.
- **Monitoring**: view instances, resources, and runtime status to help answer "why hasn't generation started?"
- **Settings**: global preferences such as default load parameters, mode sampling, and model and data directories.

The product principle here is "check state before acting": whether a model can load, whether it works after loading, and where it is stuck should be visible in the interface without reading logs and guessing.

### Coding

The Coding page is a local-model conversation for code Q&A and generation:

- Choose a loaded local model, an enabled cloud model, or a remote instance model.
- Send code, algorithm, debugging, and design questions, with context added automatically.
- Attach documents or enable web reference to support answers with additional material.
- Use the prompt library and adjust temperature, context, and response length.

It is worth stressing: **a coding conversation is not coding agent.** It is good at Q&A, explanation, and generating snippets; editing multiple files, running tests, and reviewing Git diffs are coding agent's job. The two can complement each other and should not be conflated.

### Writing

Writing is one of the most complete vertical applications in the Local Models workbench. It is not "enter a prompt, get an article" but writing around long projects:

- Projects, chapters, scenes, and body text are managed separately, with history snapshots and a recycle bin.
- Setting collections, character/world information, style guides, and state facts are brought into the prompt under conditions.
- You can plan acts, chapters, and scenes first, then generate scene by scene, with the ability to stop or rewrite along the way.
- Continuity checks, suggestions, and state changes help keep long-form content consistent.
- Export is supported, and supporting actions during writing are recorded as reusable data.

These designs target the core difficulties of long-form text: context does not fit, earlier and later settings conflict, and output cannot be finely controlled after generation. **Writers should always be able to decide which part to use, rather than handing the whole book to the model in one go.**

### Adventure

This is a model-driven interactive narrative space with characters, a world setting, turn progression, branches, and records; you can keep choosing and exploring around a story. Unlike writing, it emphasizes real-time interaction, multiple possible directions, and user participation.

### Reverse-engineering exercises

A practice workspace for reverse-engineering analysis. It brings sessions, exercises, batch tasks, model rotation, and trajectory records together, suited to learning, comparing model performance, and reviewing approaches. Specific tools and availability depend on configuration and model capability; it does not change the premise of "only analyze targets you have the right to analyze."

### Document Q&A (RAG)

Convert documents in local folders into searchable knowledge to enhance conversations:

- Choose a document directory and build an index or embeddings;
- Use retrieval tests to see which passages a question retrieves;
- Cite retrieval results in a conversation so answers include sources.

This keeps material on the machine while reducing the cost of stuffing entire files into the context. Index coverage depends on supported document formats, extraction quality, and settings; check retrieval results before relying on them in real use.

### Vision understanding

You can give a model images or extract frames from a video and have it describe, analyze, or answer questions. You can also start a local vision gateway so external tools can call it through a compatible interface. Vision models and text models may be different, so load the appropriate model and vision projector for each.

### Datasets and benchmarks

- **Datasets**: organize a set of inputs, templates, system prompts, models, and sampling settings into a repeatable run whose results can be viewed and compared.
- **Benchmarks**: provide comparison and review for tasks such as writing, with blind voting, judge models, rankings, and historical results.

Their purpose is to turn "try another model" into a recorded experiment. Without fixed tasks and evaluation criteria, it is hard to tell whether a difference comes from the model, the parameters, or chance.

### Developer and compatible API

The **Developer** page is for people connecting local models to other programs:

- Start a local API service offering OpenAI-compatible chat and completion endpoints plus an Anthropic Messages-compatible endpoint.
- Configure access authentication, cross-origin access, startup behavior, and logging.
- View request records to locate which client, model, or request went wrong.
- Use local, cloud, and rented instance models together through the compatible API.

This lets Yuna be not only a consumer of models but also a model backend for other editors and applications. A compatible interface means existing tools do not need special changes to use local models.

### Cloud

"Cloud" here is not another vendor plan center; it **reuses coding agent's model configuration**:

- Lists coding agent's model entries; only enabled models with a fully resolvable provider configuration can be selected;
- Entries are grouped by provider; disabled or incompletely configured entries remain visible with the reason explained;
- Selections affect only the Local Models workbench and do not write back to coding agent's settings;
- If a selected model is later disabled or deleted, the call fails explicitly instead of quietly switching to another model.

This "one configuration, many entry points" reduces re-entering keys and model names. Exact model references also prevent models with the same name from being called across the wrong providers.

### GPU rental

When local hardware is not enough, you can rent cloud GPUs to run models. The GPU rental page manages your account, lists and filters available instances, and lets you rent, start, and connect to remote instances.

Connected remote instance models can join the model pool for Coding, Writing, Adventure, reverse-engineering exercises, and other scenarios, and can also be used through the compatible API. It suits cases where you temporarily need strong compute and cannot upgrade your graphics card; the benefit is that it does not use local VRAM, while the cost is fees, network latency, and sending data to the rented instance.

## Design approach

### 1. Treat models as infrastructure, not a one-off chat box

If every page downloaded models, filled in parameters, and kept its own sessions, configuration would quickly be duplicated and results would diverge. Local Models unifies "where models come from, how they run, what state they are in, and who is calling them" in a foundation, while other pages handle only their own tasks.

This explains why Writing, Adventure, Datasets, and the API live in the same window: they share the model library, runtime status, and records, rather than being four disconnected demo programs.

### 2. Local first, but with bounded external capabilities

Full offline use brings a sense of control, but not every task is suited to running locally. The design is therefore not "local only" but:

1. Do locally what can be done locally;
2. When a stronger model is needed, explicitly choose the cloud;
3. When more compute is needed, explicitly rent a remote instance;
4. For every choice, it must be possible to explain "which model is in use and where the data goes."

One point is especially important: **no fallback**. When the model the user selected becomes unavailable, the system should report an error and explain why, not automatically call a different provider to "make the answer succeed." Once model boundaries change silently, any discussion of cost, privacy, and confidence in results is moot.

### 3. Use estimates and presets to lower the hardware barrier

The most discouraging part of local models is often not after installation but before it: how large a model should I download? Is VRAM enough? How long a context can I open? The workbench puts resource estimates, load presets, and parameter explanations next to the model, turning choices from trial and error into understandable decisions.

### 4. Generation and evaluation in the same place

The model ecosystem changes quickly, and parameters, quantization, and prompts all affect results. Only with built-in evaluation and records can users know whether "switching to this really is better." Datasets and benchmarks are therefore not add-on toys but part of the model workbench.

### 5. Engine and models are independent, with a clear trust boundary

Separating the inference engine from the application, and models from the engine, means:

- App updates do not require re-downloading every model;
- The engine can be upgraded separately for hardware and backends;
- Users know which files belong to the engine and which to data;
- Only trusted modules that pass integrity checks can run.

This makes "running locally" more than installing a few files; it also has a clear boundary of responsibility.

### 6. Vertical applications follow real workflows, not single-turn templates

Writing a novel needs settings, chapters, state, and history; benchmarking needs tasks, scoring, and comparison; document Q&A needs indexing, retrieval, and citations. Design them as real projects, and users get a workspace they can use repeatedly instead of starting over each time.

## Limits and tips

- **First use requires installing an engine module separately.** The app installer does not include an inference engine or model weights.
- **Hardware determines the experience.** When memory or VRAM is insufficient, lowering quantization, context, or offload layers may work better than forcing a load.
- **Local is not automatically private.** When web search, cloud models, or rented compute are enabled, relevant input is sent to external services; choose according to how sensitive the content is.
- **Models can hallucinate.** Document Q&A, writing, and code answers all need checking, especially citations, facts, and commands.
- **Interface capabilities vary by platform and version.** The current experience focuses on Windows; different engine backends support different hardware and features.
- **A model's license comes from its source.** Before downloading and using a model, confirm the licensing terms of the weights and bundled files.

Continue reading: [Using coding agent for engineering tasks](coding-agent.md) · [Using Super Agent to organize long-running work](super-agent.md) · [Design Overview](design.md)
