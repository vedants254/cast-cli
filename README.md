# cast

An ML research assistant that autonomously investigates, writes, and ships ML code using the Hugging Face ecosystem — with deep access to docs, papers, datasets, and cloud compute via [Modal](https://modal.com).

> **cast** (v.) — to send something out and wait for what comes back.
> You describe the task; cast handles research, sandboxes, fine-tuning jobs, and delivers results.

## What it does

- **Researches** HF docs, papers, datasets, and model repos on your behalf
- **Writes and runs code** in isolated Modal sandboxes (no local execution required)
- **Trains models** by dispatching Modal GPU jobs (A10G, H100, etc.)
- **Pushes results** — trained models, datasets, Trackio dashboards — back to HF Hub
- **Streams everything** live via a React UI with tool call transparency and approval gates

## Quick start

### Local development

```bash
git clone https://github.com/yourusername/cast.git
cd cast

# Backend
cp .env.example .env   # fill in API keys
uv sync
cd app && uvicorn main:app --reload --port 8000

# Frontend (separate terminal)
cd ui && npm install && npm run dev
```

Open http://localhost:5173 — the Vite dev server proxies `/api` and `/auth` to the backend.

### Docker Compose

```bash
cp .env.example .env
docker compose up --build
```

- Frontend: http://localhost:3000
- Backend API: http://localhost:8000

### Environment variables

```bash
# Required
ANTHROPIC_API_KEY=sk-ant-...    # or another provider key
HF_TOKEN=hf_...

# Optional: HF OAuth (for multi-user deployments)
OAUTH_CLIENT_ID=...
OAUTH_CLIENT_SECRET=...
OPENID_PROVIDER_URL=https://huggingface.co
HF_OAUTH_ORG_ID=...             # restrict access to an org
```

## Model providers

Set `model_name` in `configs/main_agent_config.json`. Anything LiteLLM understands works.

| Provider | `model_name` example | Env var |
|---|---|---|
| Anthropic | `anthropic/claude-opus-4-6` | `ANTHROPIC_API_KEY` |
| OpenAI | `openai/gpt-4o` | `OPENAI_API_KEY` |
| Google Gemini | `gemini/gemini-2.0-flash` | `GEMINI_API_KEY` |
| HuggingFace Router | `huggingface/novita/moonshotai/kimi-k2.5` | `HF_TOKEN` |
| Ollama | `ollama/llama3.1` | — |

## Deploy to Modal

Modal handles both the app hosting and compute backend (sandboxes + GPU jobs).

### 1. Install and authenticate

```bash
pip install modal
modal setup
```

### 2. Create the secret bundle

```bash
modal secret create ml-intern-secrets \
    ANTHROPIC_API_KEY=sk-ant-... \
    HF_TOKEN=hf_... \
    OAUTH_CLIENT_ID=... \
    OAUTH_CLIENT_SECRET=... \
    OPENID_PROVIDER_URL=https://huggingface.co \
    HF_OAUTH_ORG_ID=...
```

### 3. Build the frontend

```bash
cd ui && npm install && npm run build
cd .. && rm -rf static && cp -r ui/dist static
```

### 4. Deploy

```bash
modal deploy deploy.py
```

Modal prints a public URL. Register `<url>/auth/callback` as the OAuth redirect URI in your HF OAuth app settings.

## Architecture

```
User (browser)
    │
    ├── React UI (ui/)           Vite + MUI + Zustand
    │   ├── SSEChatTransport     streams agent events → UI chunks
    │   └── useChat (Vercel AI)  message state management
    │
    │   HTTP / SSE
    │
    ├── FastAPI (app/)           session management + auth
    │   ├── /api/chat/:id        POST → SSE stream per turn
    │   ├── /api/session/*       session CRUD
    │   └── /auth/*              HF OAuth flow
    │
    ├── Agent core (agent/)      agentic loop + tools
    │   ├── agent_loop.py        submission → LLM → tool dispatch
    │   ├── tools/               HF docs, repos, search, planning
    │   └── tools/compute/       Modal sandboxes + GPU jobs
    │
    └── Modal (compute)
        ├── Sandboxes            ephemeral containers for code execution
        └── Jobs                 GPU training (A10G, H100, etc.)
```

### Event protocol

The backend emits SSE events; the frontend's `SSEChatTransport` maps them to Vercel AI SDK chunks:

| Event | Meaning |
|---|---|
| `processing` | Turn started |
| `assistant_chunk` | Streaming token |
| `tool_call` | Tool invoked (name + args) |
| `tool_output` | Tool result (success/error) |
| `approval_required` | User must approve before continuing |
| `turn_complete` | Agent finished |
| `error` / `interrupted` | Failure or user interrupt |

## Project structure

```
cast/
├── app/            FastAPI backend (main.py, session_manager.py, routes/)
├── agent/          Agent core (agent_loop.py, tools/, prompts/)
├── ui/             React frontend (src/, vite.config.ts)
├── configs/        Agent config (main_agent_config.json)
├── deploy.py       Modal deployment entry point
├── docker-compose.yml
├── Dockerfile.api
└── Dockerfile.ui
```

## Contributing

PRs welcome. Please open an issue first for non-trivial changes.

## License

MIT
