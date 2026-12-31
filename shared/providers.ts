// OpenAI-compatible APIs that Obsidian Clone writes with (see apps/obsidian-clone/FREE_AI_OPTIONS.md).
// `models` are the ids to pick from, the first being the default; checked 2026-10-25 against each
// provider's model docs. `local` ones (and the custom server) take an address and have whatever models
// the server has instead. `link` is where to get a key.
export type Provider = { id: string; name: string; baseUrl: string; link?: string; models?: Record<string, string>; local?: boolean }
export const PROVIDERS: Provider[] = [
  {
    id: 'gemini', name: 'Google Gemini', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', link: 'https://aistudio.google.com/apikey',
    models: {
      'gemini-3.8-flash': 'Gemini 3.8 Flash',
      'gemini-3.6-flash': 'Gemini 3.6 Flash',
      'gemini-3.5-flash-lite': 'Gemini 3.5 Flash-Lite',
      'gemini-3.1-flash-lite': 'Gemini 3.1 Flash-Lite',
      'gemini-4-argon': 'Gemini 4 Argon (paid)',
      'gemini-3.1-pro-preview': 'Gemini 3.1 Pro preview (paid)'
    }
  },
  {
    id: 'xai', name: 'xAI Grok', baseUrl: 'https://api.x.ai/v1', link: 'https://console.x.ai',
    models: {
      'grok-4.7': 'Grok 4.7',
      'grok-4.6': 'Grok 4.6',
      'grok-4.5': 'Grok 4.5',
      'grok-4.3': 'Grok 4.3',
      'grok-4.20-0309-reasoning': 'Grok 4.20 Reasoning',
      'grok-4.20-0309-non-reasoning': 'Grok 4.20 (no reasoning)'
    }
  },
  {
    id: 'groq', name: 'Groq', baseUrl: 'https://api.groq.com/openai/v1', link: 'https://console.groq.com/keys',
    models: {
      'openai/gpt-oss-120b': 'GPT-OSS 120B',
      'openai/gpt-oss-20b': 'GPT-OSS 20B',
      'llama-3.3-70b-versatile': 'Llama 3.3 70B',
      'llama-3.1-8b-instant': 'Llama 3.1 8B Instant',
      'qwen/qwen3.8-27b': 'Qwen 3.8 27B (preview)',
      'minimaxai/minimax-m2.7': 'MiniMax M2.7 (preview)',
      'meta-models/muse-spark-open': 'Muse Spark (preview)'
    }
  },
  {
    id: 'openrouter', name: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1', link: 'https://openrouter.ai/keys',
    models: {
      'openrouter/free': 'Any free model (router)',
      'google/gemma-4-31b-it:free': 'Gemma 4 31B (free)',
      'google/gemma-4-26b-a4b-it:free': 'Gemma 4 26B A4B (free)',
      'nvidia/nemotron-3-ultra-550b-a55b:free': 'Nemotron 3 Ultra (free)',
      'nvidia/nemotron-3-super-120b-a12b:free': 'Nemotron 3 Super (free)',
      'thinkingmachines/inkling:free': 'Inkling (free)',
      'thinkingmachines/inkling-small:free': 'Inkling Small (free)'
    }
  },
  {
    id: 'mistral', name: 'Mistral', baseUrl: 'https://api.mistral.ai/v1', link: 'https://console.mistral.ai',
    models: {
      'mistral-small-latest': 'Mistral Small',
      'mistral-medium-latest': 'Mistral Medium',
      'mistral-large-latest': 'Mistral Large',
      'ministral-14b-latest': 'Ministral 14B',
      'ministral-8b-latest': 'Ministral 8B',
      'ministral-3b-latest': 'Ministral 3B'
    }
  },
  {
    id: 'cerebras', name: 'Cerebras', baseUrl: 'https://api.cerebras.ai/v1', link: 'https://cloud.cerebras.ai',
    models: { 'gpt-oss-120b': 'GPT-OSS 120B', 'qwen-3.8-27b': 'Qwen 3.8 27B' }
  },
  { id: 'ollama', name: 'Ollama (local)', baseUrl: 'http://localhost:11434/v1', local: true },
  { id: 'lmstudio', name: 'LM Studio (local)', baseUrl: 'http://localhost:1234/v1', local: true },
  { id: 'openai', name: 'Other OpenAI-compatible server', baseUrl: 'http://localhost:8080/v1', local: true }
]

// What Obsidian Clone passes to `claude --model`: aliases, each the latest version; '' is Claude Code's default.
export const CLAUDE_MODELS = { '': 'Default model', fable: 'Fable', opus: 'Opus', sonnet: 'Sonnet', haiku: 'Haiku' }
