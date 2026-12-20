# Helper 🧩

A problem-solving workbench for everyday life, hard decisions, and stubborn bugs.

Describe one problem, work a guided framework, and walk away with a concrete
action plan. Everything runs in your browser — **nothing is uploaded, no
accounts, no dependencies to install.**

An optional **built-in AI assistant** (powered by a local [Ollama](https://ollama.com)
model) sees what you are working on and explains, fixes, and challenges it.

## Quick start

```bash
npm start          # serves http://localhost:5173
npm test           # runs the test suite (node --test, zero deps)
```

Requires Node 18+. There is no build step and no `npm install`.

### Optional: enable the AI assistant

The ✨ button (bottom-left) works without setup — it will show install
instructions if the AI is not available. To turn it on:

```bash
# 1. Install Ollama — https://ollama.com (macOS/Windows/Linux)
# 2. Pull a model:
ollama pull llama3.2
# 3. Start Helper as usual:
npm start
```

The browser never talks to Ollama directly — `server.js` proxies
`/api/ai` (streaming) and `/api/ai/models`, so there is no CORS setup.
Use a different Ollama instance with `OLLAMA_HOST=http://host:11434 npm start`.

What the assistant gets: your current screen, the open problem's title and
answers, live insights, knowledge-base matches for your pasted error, and the
decision-matrix ranking — so its advice builds on your work instead of
starting over. Replies stream in and render as Markdown.

## What's inside

### 1. Everyday life framework 🌿
Five steps — what's going on, what you've tried, what it costs you, what you
control, and the smallest next step — with live insights while you type
(“no controllable items listed — a plan with zero levers is just a complaint”).

### 2. Decision lab ⚖️
Frame the choice, set a deadline, name your regrets, note your gut pick — then
score options against weighted criteria in an interactive matrix:

- weighted ranking with percentages
- **sensitivity analysis**: which criteria the winner actually depends on
- gut-vs-matrix comparison (a mismatch is information, not failure)

### 3. Debug desk 🐛
A methodical debugging flow: expectation → exact error → minimal repro → what
changed last. Paste a real error message and it is matched against a knowledge
base of common causes, with the fix for each.

### 4. Knowledge base 📚
56 searchable entries across three domains:

| Domain | Contents |
| --- | --- |
| Everyday | 5 Whys, two-minute rule, 10/10/10, premortem, timeboxing, 80/20, … |
| Decision | weighted matrix, one-way vs two-way doors, minimax regret, satisficing, … |
| Coding | 31 real errors (JS, Python, React, Git, HTTP, env) with cause + fix |

### 5. Library
Every problem is saved automatically: resume it, filter open/solved, search by
title, or export any session as a Markdown document (breakdown, insights,
action plan, and the decision matrix as a table).

## Architecture

Zero dependencies, ES modules, plain DOM.

```
server.js                 static file server + Ollama AI proxy (/api/ai)
src/
  store.js                persistence: localStorage + memory fallback
  markdown.js             session -> Markdown export
  mdhtml.js               Markdown + $…$ LaTeX equations -> safe HTML
  ai.js                   Ollama client: listModels(), streamChat()
  prompt.js               builds the AI system prompt from app state
  frameworks/
    index.js              framework registry
    everyday.js           steps + rule-based insights + action plan
    decision.js           steps + rankMatrix() + sensitivity()
    debugging.js          steps + change-driven insights
  knowledge/
    index.js              tokenizer + scored search + diagnose()
    everyday.js|decision.js|coding.js|hardware.js   the entries themselves
  ui/
    dom.js                el/mount/toast/download helpers
    app.js                hash router + shared context
    assistant.js          floating AI panel (bottom-left)
    home|new|session|library|knowledge.js   views
test/                     80 tests (node:test)
```

Design rules the code follows:

- **Engines are pure.** `rankMatrix`, `sensitivity`, `diagnose`, `search`,
  `insights()`, `plan()`, `buildSystemPrompt()` and `mdToHtml()` are plain
  functions — that is what the tests cover.
- **The UI is a thin shell.** Views read the store, call an engine, and render.
  Live typing only re-renders the panels that depend on what changed.
- **Corrupt data never bricks the app.** The store treats unreadable storage as
  empty and keeps working.
- **Model output is untrusted.** Chat HTML goes through `escapeHtml` before any
  Markdown rendering, so the model can never inject markup.

## Privacy

Sessions live in `localStorage` under `helper.sessions.v1`. Clearing your
browser data clears them; the Export button is the backup.
