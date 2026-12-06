import { ChatZipArtifact } from '@/utils/chat-zip';
export type { ChatZipArtifact };

export interface FileNode {
  id: string;
  name: string;
  type: 'file' | 'directory';
  content?: string;
  children?: FileNode[];
}

export interface Project {
  id: string;
  name: string;
  projectType: string;
  files: FileNode[];
  createdAt: number;
  updatedAt: number;
}

export interface DraftedPlanStep {
  id: string;
  title: string;
  description: string;
  role?: string;
  agentRole?: string;
}

export interface DraftedAgentPlan {
  id: string;
  title: string;
  summary: string;
  steps: DraftedPlanStep[];
  targetFiles?: string[];
  createdAt: number;
  status?: 'draft' | 'approved' | 'launched';
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'tool';
  content: string;
  toolCalls?: ToolCall[];
  toolCallId?: string;
  toolName?: string;
  timestamp: number;
  thinking?: string;
  isThinking?: boolean;
  todos?: InlineTodo[];
  zipArtifact?: ChatZipArtifact;
  draftPlan?: DraftedAgentPlan;
  loadedSkills?: string[];
}

export interface InlineTodo {
  id: string;
  text: string;
  completed: boolean;
}

export interface ToolCall {
  id: string;
  name: string;
  arguments: Record<string, any>;
  result?: string;
  status: 'pending' | 'running' | 'completed' | 'error';
  thoughtSignature?: string;
  extra_content?: Record<string, any>;
}

export interface ToolDefinition {
  name: string;
  description: string;
  parameters: {
    type: string;
    properties: Record<string, any>;
    required: string[];
  };
}

export type ToolPermission = 'always' | 'ask' | 'blocked' | 'removed';

export interface ToolPermissionEntry {
  name: string;
  permission: ToolPermission;
}

export interface SkillTriggerOverrideConfig {
  mode: 'always' | 'keywords' | 'manual';
  keywords: string[];
}

export type AIProtocolType =
  | 'auto'
  | 'openai-chat'
  | 'openai-responses'
  | 'anthropic'
  | 'gemini'
  | 'cohere'
  | 'ollama'
  | 'custom-format';

export type CustomAuthType =
  | 'bearer'
  | 'x-api-key'
  | 'x-goog-api-key'
  | 'custom-header'
  | 'none';

export type ReasoningMode = 'auto' | 'on' | 'off';

export type ReasoningEffort = 'auto' | 'low' | 'medium' | 'high';

export interface CustomProviderFormat {
  enabled: boolean;
  name: string;
  chatUrl: string;
  modelsUrl: string;
  method?: 'POST' | 'GET';
  authType: CustomAuthType;
  authHeaderName?: string;
  authPrefix?: string;
  extraHeaders?: Record<string, string>;
  requestBodyTemplate: string;
  responseTextPath: string;
  modelsResponsePath?: string;
  modelIdField?: string;
  modelNameField?: string;
}

export interface DynamicProviderProfile {
  id: string;
  name: string;
  protocol: AIProtocolType;
  baseUrl?: string;
  alternateBaseUrls?: string[];
  modelsUrl?: string;
  docsUrl?: string;
  pricing?: string;
  description?: string;
  keyPlaceholder?: string;
  preferProxyOnWeb?: boolean;
  supportsModelDiscovery?: boolean;
  models: { id: string; name: string }[];
  free?: boolean;
  keyHint?: string;
  authType?: CustomAuthType;
  authHeaderName?: string;
  authPrefix?: string;
  extraHeaders?: Record<string, string>;
  requestBodyTemplate?: string;
  responseTextPath?: string;
  modelsResponsePath?: string;
  modelIdField?: string;
  modelNameField?: string;
  storeResponses?: boolean;
  reasoningVariants?: string[];
  isCustom?: boolean;
  createdAt?: number;
  updatedAt?: number;
}

export interface AppSettings {
  openaiKey: string;
  anthropicKey: string;
  geminiKey: string;
  groqKey: string;
  openrouterKey: string;
  nvidiaKey: string;
  customEndpoint: string;
  customKey: string;
  customProtocol?: AIProtocolType;
  customFormat?: CustomProviderFormat | null;
  customProviders?: DynamicProviderProfile[];
  disabledBuiltInProviderIds?: string[];
  providerKeys?: Record<string, string>;
  localProviderUrls?: Record<string, string>;
  selectedProvider: string;
  selectedModel: string;
  fontSize: number;
  showLineNumbers: boolean;
  wordWrap: boolean;
  yoloMode: boolean;
  persona: string;
  autoRetry: boolean;
  autoFallback: boolean;
  reasoningMode?: ReasoningMode;
  reasoningEffort?: ReasoningEffort;
  betaHtmlPreview: boolean;
  betaWebSearch: boolean;
  betaWebFetch: boolean;
  betaAgentLearning: boolean;
  learningEnabled?: boolean;
  memoEnabled?: boolean;
  betaSuperAgent: boolean;
  agentMode: boolean;
  hideSponsor: boolean;
  customSystemPrompt?: string;
  customPlannerPrompt?: string;
  customChatModePrompt?: string;
  skillTriggerOverrides?: Record<string, SkillTriggerOverrideConfig>;
  remoteBrowserUrl?: string;
  remoteBrowserApiKey?: string;
  toolPermissions: Record<string, ToolPermission>;
}

export interface TodoItem {
  id: string;
  text: string;
  completed: boolean;
  createdAt: number;
}

export interface MemoEntry {
  id: string;
  content: string;
  createdAt: number;
  tags?: string[];
  relatedFiles?: string[];
}

export type AgentTaskStatus = 'draft' | 'pending' | 'running' | 'completed' | 'error' | 'cancelled';

export type AgentTaskType = 'task' | 'thinking' | 'brainstorm' | 'question' | 'web_search' | 'sub_agent';

export interface AgentTask {
  id: string;
  title: string;
  description: string;
  status: AgentTaskStatus;
  taskType: AgentTaskType;
  subAgentMessages: ChatMessage[];
  result?: string;
  thinkingContent?: string;
  filesCreated: string[];
  filesModified: string[];
  filesDeleted: string[];
  startedAt?: number;
  completedAt?: number;
  error?: string;
  isSubAgentTask?: boolean;
  parentTaskId?: string;
  agentRole?: 'analyst' | 'developer' | 'tester' | 'researcher' | 'localizer' | 'critic';
}

export interface AgentToolUsage {
  name: string;
  count: number;
  status: 'completed' | 'error' | 'mixed';
}

export interface PendingToolApproval {
  id: string;
  toolName: string;
  toolDisplayName: string;
  arguments: Record<string, any>;
  resolve: (approved: boolean) => void;
  timestamp: number;
}

export interface AgentPlan {
  id: string;
  userRequest: string;
  tasks: AgentTask[];
  status: 'planning' | 'clarifying' | 'review' | 'executing' | 'completed' | 'error';
  summary?: string;
  finalResponse?: string;
  totalToolsUsed?: AgentToolUsage[];
  createdAt: number;
  completedAt?: number;
  dismissed?: boolean;
}

export type AIProviderType =
  | 'rork'
  | 'openai'
  | 'anthropic'
  | 'gemini'
  | 'groq'
  | 'openrouter'
  | 'nvidia'
  | 'deepseek'
  | 'mistral'
  | 'xai'
  | 'cohere'
  | 'together'
  | 'fireworks'
  | 'cerebras'
  | 'perplexity'
  | 'huggingface'
  | 'zhipu'
  | 'moonshot'
  | 'siliconflow'
  | 'lmstudio'
  | 'ollama'
  | 'custom';

export interface AIProviderConfig {
  id: AIProviderType;
  name: string;
  protocol: AIProtocolType;
  baseUrl?: string;
  modelsUrl?: string;
  docsUrl?: string;
  pricing?: string;
  description?: string;
  keyPlaceholder?: string;
  preferProxyOnWeb?: boolean;
  supportsModelDiscovery?: boolean;
  models: { id: string; name: string }[];
  free?: boolean;
  keyHint?: string;
}

export const AI_PROVIDERS: AIProviderConfig[] = [
  {
    id: 'rork',
    name: 'EZdev Free AI',
    protocol: 'openai-chat',
    free: true,
    pricing: 'Free within shared usage limits',
    description: 'Built-in EZdev Free AI within shared usage limits. No API key required.',
    keyHint: 'No API key required — free within shared usage limits',
    supportsModelDiscovery: false,
    models: [
      { id: 'rork-default', name: 'EZdev Free AI' },
    ],
  },
  {
    id: 'groq',
    name: 'Groq ★ Free Tier',
    protocol: 'openai-chat',
    baseUrl: 'https://api.groq.com/openai/v1',
    modelsUrl: 'https://api.groq.com/openai/v1/models',
    docsUrl: 'https://console.groq.com/keys',
    pricing: 'Free (with limits)',
    description: 'Ultra-fast inference on Groq LPU hardware with generous free tier.',
    keyPlaceholder: 'gsk_...',
    preferProxyOnWeb: false,
    supportsModelDiscovery: true,
    free: true,
    keyHint: 'console.groq.com/keys',
    models: [
      { id: 'llama-3.3-70b-versatile', name: 'Llama 3.3 70B Versatile (llama-3.3-70b-versatile)' },
      { id: 'llama-3.1-8b-instant', name: 'Llama 3.1 8B Instant (llama-3.1-8b-instant)' },
      { id: 'qwen/qwen3-32b', name: 'Qwen 3 32B (qwen/qwen3-32b)' },
      { id: 'meta-llama/llama-4-scout-17b-16e-instruct', name: 'Llama 4 Scout 17B (meta-llama/llama-4-scout-17b-16e-instruct)' },
      { id: 'deepseek-r1-distill-llama-70b', name: 'DeepSeek R1 Distill Llama 70B (deepseek-r1-distill-llama-70b)' },
    ],
  },
  {
    id: 'gemini',
    name: 'Google Gemini ★ Free Tier',
    protocol: 'gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    modelsUrl: 'https://generativelanguage.googleapis.com/v1beta/models',
    docsUrl: 'https://aistudio.google.com/app/apikey',
    pricing: 'Free (with limits)',
    description: 'Google Gemini native protocol with free tier and live model discovery.',
    keyPlaceholder: 'AIza...',
    preferProxyOnWeb: false,
    supportsModelDiscovery: true,
    free: true,
    keyHint: 'aistudio.google.com/app/apikey',
    models: [
      { id: 'gemini-2.5-flash', name: 'Gemini 2.5 Flash (gemini-2.5-flash)' },
      { id: 'gemini-2.5-pro', name: 'Gemini 2.5 Pro Deep Reasoning (gemini-2.5-pro)' },
      { id: 'gemini-2.5-flash-lite', name: 'Gemini 2.5 Flash Lite (gemini-2.5-flash-lite)' },
      { id: 'gemini-2.0-flash', name: 'Gemini 2.0 Flash (gemini-2.0-flash)' },
    ],
  },
  {
    id: 'openrouter',
    name: 'OpenRouter ★ Free Tier',
    protocol: 'openai-chat',
    baseUrl: 'https://openrouter.ai/api/v1',
    modelsUrl: 'https://openrouter.ai/api/v1/models',
    docsUrl: 'https://openrouter.ai/keys',
    pricing: 'Free + Paid',
    description: 'Unified gateway to 300+ free and frontier models with one key.',
    keyPlaceholder: 'sk-or-...',
    preferProxyOnWeb: false,
    supportsModelDiscovery: true,
    free: true,
    keyHint: 'openrouter.ai/keys',
    models: [
      { id: 'meta-llama/llama-3.3-70b-instruct:free', name: 'Llama 3.3 70B Free (meta-llama/llama-3.3-70b-instruct:free)' },
      { id: 'qwen/qwen-2.5-coder-32b-instruct:free', name: 'Qwen 2.5 Coder 32B Free (qwen/qwen-2.5-coder-32b-instruct:free)' },
      { id: 'deepseek/deepseek-r1:free', name: 'DeepSeek R1 Reasoning Free (deepseek/deepseek-r1:free)' },
      { id: 'deepseek/deepseek-chat-v3-0324:free', name: 'DeepSeek V3 Chat Free (deepseek/deepseek-chat-v3-0324:free)' },
      { id: 'google/gemini-2.0-flash-exp:free', name: 'Gemini 2.0 Flash Exp Free (google/gemini-2.0-flash-exp:free)' },
    ],
  },
  {
    id: 'cerebras',
    name: 'Cerebras ★ Free Tier',
    protocol: 'openai-chat',
    baseUrl: 'https://api.cerebras.ai/v1',
    modelsUrl: 'https://api.cerebras.ai/v1/models',
    docsUrl: 'https://cloud.cerebras.ai/',
    pricing: 'Free + Paid',
    description: 'Wafer-scale ultra-fast inference (thousands of tokens/sec).',
    keyPlaceholder: 'csk-...',
    preferProxyOnWeb: true,
    supportsModelDiscovery: true,
    free: true,
    keyHint: 'cloud.cerebras.ai',
    models: [
      { id: 'llama-3.3-70b', name: 'Llama 3.3 70B (llama-3.3-70b)' },
      { id: 'qwen-3-32b', name: 'Qwen 3 32B (qwen-3-32b)' },
      { id: 'gpt-oss-120b', name: 'GPT-OSS 120B (gpt-oss-120b)' },
    ],
  },
  {
    id: 'huggingface',
    name: 'Hugging Face Router ★ Free Tier',
    protocol: 'openai-chat',
    baseUrl: 'https://router.huggingface.co/v1',
    modelsUrl: 'https://router.huggingface.co/v1/models',
    docsUrl: 'https://huggingface.co/settings/tokens',
    pricing: 'Free + Paid',
    description: 'Hugging Face serverless OpenAI-compatible inference router.',
    keyPlaceholder: 'hf_...',
    preferProxyOnWeb: true,
    supportsModelDiscovery: true,
    free: true,
    keyHint: 'huggingface.co/settings/tokens',
    models: [
      { id: 'Qwen/Qwen2.5-Coder-32B-Instruct', name: 'Qwen 2.5 Coder 32B (Qwen/Qwen2.5-Coder-32B-Instruct)' },
      { id: 'meta-llama/Llama-3.3-70B-Instruct', name: 'Llama 3.3 70B (meta-llama/Llama-3.3-70B-Instruct)' },
      { id: 'deepseek-ai/DeepSeek-R1', name: 'DeepSeek R1 (deepseek-ai/DeepSeek-R1)' },
    ],
  },
  {
    id: 'siliconflow',
    name: 'SiliconFlow ★ Free Tier',
    protocol: 'openai-chat',
    baseUrl: 'https://api.siliconflow.com/v1',
    modelsUrl: 'https://api.siliconflow.com/v1/models',
    docsUrl: 'https://cloud.siliconflow.com/account/ak',
    pricing: 'Free + Paid',
    description: 'Unified open-weight platform hosting DeepSeek, Qwen, GLM, and Llama.',
    keyPlaceholder: 'sk-...',
    preferProxyOnWeb: true,
    supportsModelDiscovery: true,
    free: true,
    keyHint: 'cloud.siliconflow.com',
    models: [
      { id: 'deepseek-ai/DeepSeek-V3', name: 'DeepSeek V3 (deepseek-ai/DeepSeek-V3)' },
      { id: 'deepseek-ai/DeepSeek-R1', name: 'DeepSeek R1 (deepseek-ai/DeepSeek-R1)' },
      { id: 'Qwen/Qwen2.5-Coder-32B-Instruct', name: 'Qwen 2.5 Coder 32B (Qwen/Qwen2.5-Coder-32B-Instruct)' },
    ],
  },
  {
    id: 'openai',
    name: 'OpenAI',
    protocol: 'openai-chat',
    baseUrl: 'https://api.openai.com/v1',
    modelsUrl: 'https://api.openai.com/v1/models',
    docsUrl: 'https://platform.openai.com/api-keys',
    pricing: 'Paid',
    description: 'GPT-4.1, GPT-4o, o3-mini, and o4-mini by OpenAI.',
    keyPlaceholder: 'sk-...',
    preferProxyOnWeb: false,
    supportsModelDiscovery: true,
    models: [
      { id: 'gpt-4o', name: 'GPT-4o Omni (gpt-4o)' },
      { id: 'gpt-4.1', name: 'GPT-4.1 Flagship (gpt-4.1)' },
      { id: 'gpt-4.1-mini', name: 'GPT-4.1 Mini (gpt-4.1-mini)' },
      { id: 'gpt-4.1-nano', name: 'GPT-4.1 Nano (gpt-4.1-nano)' },
      { id: 'gpt-4o-mini', name: 'GPT-4o Mini (gpt-4o-mini)' },
      { id: 'o3-mini', name: 'OpenAI o3-mini Reasoning (o3-mini)' },
      { id: 'o4-mini', name: 'OpenAI o4-mini Reasoning (o4-mini)' },
    ],
  },
  {
    id: 'anthropic',
    name: 'Anthropic Claude',
    protocol: 'anthropic',
    baseUrl: 'https://api.anthropic.com/v1',
    modelsUrl: 'https://api.anthropic.com/v1/models',
    docsUrl: 'https://console.anthropic.com/settings/keys',
    pricing: 'Paid',
    description: 'Native Anthropic Messages protocol (/v1/messages & /v1/models).',
    keyPlaceholder: 'sk-ant-...',
    preferProxyOnWeb: true,
    supportsModelDiscovery: true,
    models: [
      { id: 'claude-sonnet-4-20250514', name: 'Claude Sonnet 4 (claude-sonnet-4-20250514)' },
      { id: 'claude-3-7-sonnet-20250219', name: 'Claude 3.7 Sonnet (claude-3-7-sonnet-20250219)' },
      { id: 'claude-3-5-sonnet-20241022', name: 'Claude 3.5 Sonnet (claude-3-5-sonnet-20241022)' },
      { id: 'claude-3-5-haiku-20241022', name: 'Claude 3.5 Haiku (claude-3-5-haiku-20241022)' },
    ],
  },
  {
    id: 'deepseek',
    name: 'DeepSeek',
    protocol: 'openai-chat',
    baseUrl: 'https://api.deepseek.com/v1',
    modelsUrl: 'https://api.deepseek.com/v1/models',
    docsUrl: 'https://platform.deepseek.com/api_keys',
    pricing: 'Paid (Low Cost)',
    description: 'DeepSeek Chat & Reasoner via official OpenAI-compatible API.',
    keyPlaceholder: 'sk-...',
    preferProxyOnWeb: true,
    supportsModelDiscovery: true,
    models: [
      { id: 'deepseek-chat', name: 'DeepSeek Chat (deepseek-chat)' },
      { id: 'deepseek-reasoner', name: 'DeepSeek Reasoner R1 (deepseek-reasoner)' },
    ],
  },
  {
    id: 'mistral',
    name: 'Mistral AI',
    protocol: 'openai-chat',
    baseUrl: 'https://api.mistral.ai/v1',
    modelsUrl: 'https://api.mistral.ai/v1/models',
    docsUrl: 'https://console.mistral.ai/api-keys/',
    pricing: 'Free + Paid',
    description: 'Mistral Large, Small, and Codestral European frontier models.',
    keyPlaceholder: 'mistral-...',
    preferProxyOnWeb: true,
    supportsModelDiscovery: true,
    free: true,
    keyHint: 'console.mistral.ai',
    models: [
      { id: 'mistral-large-latest', name: 'Mistral Large Latest (mistral-large-latest)' },
      { id: 'codestral-latest', name: 'Codestral Latest (codestral-latest)' },
      { id: 'mistral-small-latest', name: 'Mistral Small Latest (mistral-small-latest)' },
    ],
  },
  {
    id: 'xai',
    name: 'xAI (Grok)',
    protocol: 'openai-chat',
    baseUrl: 'https://api.x.ai/v1',
    modelsUrl: 'https://api.x.ai/v1/models',
    docsUrl: 'https://console.x.ai/',
    pricing: 'Paid',
    description: 'Grok models from xAI via OpenAI-compatible API.',
    keyPlaceholder: 'xai-...',
    preferProxyOnWeb: true,
    supportsModelDiscovery: true,
    models: [
      { id: 'grok-3', name: 'Grok 3 (grok-3)' },
      { id: 'grok-3-mini', name: 'Grok 3 Mini (grok-3-mini)' },
      { id: 'grok-2-latest', name: 'Grok 2 Latest (grok-2-latest)' },
    ],
  },
  {
    id: 'nvidia',
    name: 'NVIDIA NIM',
    protocol: 'openai-chat',
    baseUrl: 'https://integrate.api.nvidia.com/v1',
    modelsUrl: 'https://integrate.api.nvidia.com/v1/models',
    docsUrl: 'https://build.nvidia.com/explore/discover',
    pricing: 'Free Credits + Paid',
    description: 'High-performance inference via NVIDIA NIM (CORS-proxied on Web).',
    keyPlaceholder: 'nvapi-...',
    preferProxyOnWeb: true,
    supportsModelDiscovery: true,
    keyHint: 'build.nvidia.com',
    models: [
      { id: 'meta/llama-3.3-70b-instruct', name: 'Llama 3.3 70B Instruct (meta/llama-3.3-70b-instruct)' },
      { id: 'meta/llama-3.1-405b-instruct', name: 'Llama 3.1 405B Instruct (meta/llama-3.1-405b-instruct)' },
      { id: 'deepseek-ai/deepseek-r1', name: 'DeepSeek R1 NIM (deepseek-ai/deepseek-r1)' },
      { id: 'qwen/qwen2.5-coder-32b-instruct', name: 'Qwen 2.5 Coder 32B (qwen/qwen2.5-coder-32b-instruct)' },
    ],
  },
  {
    id: 'cohere',
    name: 'Cohere',
    protocol: 'cohere',
    baseUrl: 'https://api.cohere.com',
    modelsUrl: 'https://api.cohere.com/v1/models',
    docsUrl: 'https://dashboard.cohere.com/api-keys',
    pricing: 'Free Trial + Paid',
    description: 'Native Cohere v2 Chat protocol (/v2/chat & /v1/models).',
    keyPlaceholder: 'cohere-key...',
    preferProxyOnWeb: true,
    supportsModelDiscovery: true,
    models: [
      { id: 'command-a-03-2025', name: 'Command A (command-a-03-2025)' },
      { id: 'command-r-plus-08-2024', name: 'Command R+ (command-r-plus-08-2024)' },
      { id: 'command-r-08-2024', name: 'Command R (command-r-08-2024)' },
    ],
  },
  {
    id: 'together',
    name: 'Together AI',
    protocol: 'openai-chat',
    baseUrl: 'https://api.together.xyz/v1',
    modelsUrl: 'https://api.together.xyz/v1/models',
    docsUrl: 'https://api.together.xyz/settings/api-keys',
    pricing: 'Paid',
    description: 'Fast serverless cloud inference for open-weight models.',
    keyPlaceholder: 'together-key...',
    preferProxyOnWeb: true,
    supportsModelDiscovery: true,
    models: [
      { id: 'meta-llama/Llama-3.3-70B-Instruct-Turbo', name: 'Llama 3.3 70B Turbo (meta-llama/Llama-3.3-70B-Instruct-Turbo)' },
      { id: 'Qwen/Qwen2.5-Coder-32B-Instruct', name: 'Qwen 2.5 Coder 32B (Qwen/Qwen2.5-Coder-32B-Instruct)' },
      { id: 'deepseek-ai/DeepSeek-R1', name: 'DeepSeek R1 (deepseek-ai/DeepSeek-R1)' },
    ],
  },
  {
    id: 'fireworks',
    name: 'Fireworks AI',
    protocol: 'openai-chat',
    baseUrl: 'https://api.fireworks.ai/inference/v1',
    modelsUrl: 'https://api.fireworks.ai/inference/v1/models',
    docsUrl: 'https://fireworks.ai/account/api-keys',
    pricing: 'Paid',
    description: 'Low-latency production inference for open-weight models.',
    keyPlaceholder: 'fw_...',
    preferProxyOnWeb: true,
    supportsModelDiscovery: true,
    models: [
      { id: 'accounts/fireworks/models/llama-v3p3-70b-instruct', name: 'Llama 3.3 70B (accounts/fireworks/models/llama-v3p3-70b-instruct)' },
      { id: 'accounts/fireworks/models/deepseek-r1', name: 'DeepSeek R1 (accounts/fireworks/models/deepseek-r1)' },
      { id: 'accounts/fireworks/models/qwen2p5-coder-32b-instruct', name: 'Qwen 2.5 Coder 32B (accounts/fireworks/models/qwen2p5-coder-32b-instruct)' },
    ],
  },
  {
    id: 'perplexity',
    name: 'Perplexity',
    protocol: 'openai-chat',
    baseUrl: 'https://api.perplexity.ai',
    docsUrl: 'https://www.perplexity.ai/settings/api',
    pricing: 'Paid',
    description: 'Real-time web-grounded Sonar search & reasoning models.',
    keyPlaceholder: 'pplx-...',
    preferProxyOnWeb: true,
    supportsModelDiscovery: false,
    models: [
      { id: 'sonar-pro', name: 'Sonar Pro (sonar-pro)' },
      { id: 'sonar', name: 'Sonar (sonar)' },
      { id: 'sonar-reasoning-pro', name: 'Sonar Reasoning Pro (sonar-reasoning-pro)' },
      { id: 'sonar-reasoning', name: 'Sonar Reasoning (sonar-reasoning)' },
    ],
  },
  {
    id: 'zhipu',
    name: 'Zhipu AI (GLM)',
    protocol: 'openai-chat',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    modelsUrl: 'https://open.bigmodel.cn/api/paas/v4/models',
    docsUrl: 'https://open.bigmodel.cn/usercenter/apikeys',
    pricing: 'Free Flash + Paid',
    description: 'GLM-4 / GLM-4-Flash bilingual models via Zhipu v4 API.',
    keyPlaceholder: 'zhipu-key...',
    preferProxyOnWeb: true,
    supportsModelDiscovery: true,
    models: [
      { id: 'glm-4-flash', name: 'GLM-4 Flash (glm-4-flash)' },
      { id: 'glm-4-plus', name: 'GLM-4 Plus (glm-4-plus)' },
      { id: 'glm-4-air', name: 'GLM-4 Air (glm-4-air)' },
    ],
  },
  {
    id: 'moonshot',
    name: 'Moonshot AI (Kimi)',
    protocol: 'openai-chat',
    baseUrl: 'https://api.moonshot.ai/v1',
    modelsUrl: 'https://api.moonshot.ai/v1/models',
    docsUrl: 'https://platform.moonshot.ai/console/api-keys',
    pricing: 'Paid',
    description: 'Long-context Kimi & Moonshot coding models.',
    keyPlaceholder: 'sk-...',
    preferProxyOnWeb: true,
    supportsModelDiscovery: true,
    models: [
      { id: 'kimi-k2-0711-preview', name: 'Kimi K2 Preview (kimi-k2-0711-preview)' },
      { id: 'moonshot-v1-128k', name: 'Moonshot V1 128K (moonshot-v1-128k)' },
      { id: 'moonshot-v1-32k', name: 'Moonshot V1 32K (moonshot-v1-32k)' },
    ],
  },
  {
    id: 'lmstudio',
    name: 'LM Studio (Local Provider)',
    protocol: 'openai-chat',
    baseUrl: 'http://localhost:1234/v1',
    modelsUrl: 'http://localhost:1234/v1/models',
    docsUrl: 'https://lmstudio.ai/docs/app/api',
    pricing: 'Local & Free',
    description: 'Local LM Studio OpenAI-compatible server (:1234). Supports direct localhost with CORS or an HTTPS tunnel (Cloudflare / Tailscale) on Netlify.',
    keyPlaceholder: 'Optional (blank for local LM Studio)',
    preferProxyOnWeb: false,
    supportsModelDiscovery: true,
    free: true,
    models: [
      { id: 'lmstudio-local', name: 'Active LM Studio Model (lmstudio-local)' },
      { id: 'qwen2.5-coder-7b-instruct', name: 'Qwen 2.5 Coder 7B (qwen2.5-coder-7b-instruct)' },
      { id: 'deepseek-r1-distill-qwen-7b', name: 'DeepSeek R1 Distill Qwen 7B (deepseek-r1-distill-qwen-7b)' },
      { id: 'llama-3.2-3b-instruct', name: 'Llama 3.2 3B Instruct (llama-3.2-3b-instruct)' },
    ],
  },
  {
    id: 'ollama',
    name: 'Ollama (Local Provider)',
    protocol: 'ollama',
    baseUrl: 'http://localhost:11434',
    modelsUrl: 'http://localhost:11434/api/tags',
    docsUrl: 'https://ollama.com/download',
    pricing: 'Local & Free',
    description: 'Local Ollama server (:11434) with native /api/chat & /api/tags plus /v1 fallback. Supports direct localhost with CORS or an HTTPS tunnel on Netlify.',
    keyPlaceholder: 'Optional (blank for local Ollama)',
    preferProxyOnWeb: false,
    supportsModelDiscovery: true,
    free: true,
    models: [
      { id: 'qwen2.5-coder:7b', name: 'Qwen 2.5 Coder 7B (qwen2.5-coder:7b)' },
      { id: 'llama3.2:latest', name: 'Llama 3.2 Latest (llama3.2:latest)' },
      { id: 'deepseek-r1:8b', name: 'DeepSeek R1 8B (deepseek-r1:8b)' },
      { id: 'codellama:7b', name: 'CodeLlama 7B (codellama:7b)' },
    ],
  },
  {
    id: 'custom',
    name: 'Custom Endpoint (Any Protocol)',
    protocol: 'auto',
    pricing: 'Variable',
    description: 'Connect any external gateway or local LLM using Auto, OpenAI Chat, OpenAI Responses, Anthropic, Gemini, Cohere, or Ollama protocol.',
    keyPlaceholder: 'API Key (optional for local LLMs)',
    preferProxyOnWeb: true,
    supportsModelDiscovery: true,
    models: [
      { id: 'lmstudio-local', name: 'LM Studio Local Model (lmstudio-local)' },
      { id: 'qwen2.5-coder:7b', name: 'Ollama Qwen 2.5 Coder 7B (qwen2.5-coder:7b)' },
      { id: 'llama3.2:latest', name: 'Ollama Llama 3.2 Local (llama3.2:latest)' },
      { id: 'deepseek-r1:8b', name: 'Ollama DeepSeek R1 8B Local (deepseek-r1:8b)' },
      { id: 'codellama:7b', name: 'Ollama CodeLlama 7B (codellama:7b)' },
      { id: 'custom', name: 'Custom Model (custom)' },
    ],
  },
];

export const LEGACY_PROVIDER_KEY_FIELD: Partial<Record<AIProviderType, keyof AppSettings>> = {
  openai: 'openaiKey',
  anthropic: 'anthropicKey',
  gemini: 'geminiKey',
  groq: 'groqKey',
  openrouter: 'openrouterKey',
  nvidia: 'nvidiaKey',
  custom: 'customKey',
};

export function getProviderApiKey(
  settings: Partial<AppSettings> | undefined | null,
  providerId: string,
): string {
  if (!settings || !providerId) return '';
  if (providerId === 'rork') return 'rork_builtin';
  const legacyField = LEGACY_PROVIDER_KEY_FIELD[providerId as AIProviderType];
  if (legacyField) {
    const val = settings[legacyField];
    if (typeof val === 'string' && val.trim()) return val.trim();
  }
  const mapVal = settings.providerKeys?.[providerId];
  return typeof mapVal === 'string' ? mapVal.trim() : '';
}

export function buildProviderKeyUpdate(
  currentSettings: AppSettings,
  providerId: string,
  newValue: string,
): Partial<AppSettings> {
  const legacyField = LEGACY_PROVIDER_KEY_FIELD[providerId as AIProviderType];
  const nextProviderKeys = {
    ...(currentSettings.providerKeys || {}),
    [providerId]: newValue,
  };
  if (legacyField) {
    return {
      [legacyField]: newValue,
      providerKeys: nextProviderKeys,
    } as Partial<AppSettings>;
  }
  return { providerKeys: nextProviderKeys };
}

export const PERSONAS: { id: string; name: string; description: string }[] = [
  { id: 'standard', name: 'Standard', description: 'General Coding Assistant' },
  { id: 'web', name: 'Web Developer', description: 'TypeScript, React, HTML/CSS' },
  { id: 'fullstack', name: 'Fullstack', description: 'Frontend + Backend + DevOps' },
  { id: 'python', name: 'Python Expert', description: 'Python, Django, Data Science' },
  { id: 'android', name: 'Android Expert', description: 'Kotlin, Java, Jetpack Compose' },
];

export interface ToolRegistryItem {
  name: string;
  displayName: string;
  description: string;
  category: 'filesystem' | 'planning' | 'analysis' | 'web' | 'memory' | 'system' | 'learning';
  parameters: { name: string; type: string; description: string }[];
  isBeta: boolean;
  defaultPermission: ToolPermission;
}

export const TOOL_REGISTRY: ToolRegistryItem[] = [
  { name: 'zip_create', displayName: 'zip_create', description: 'Creates a downloadable ZIP archive card in Chat Mode containing one or more generated files.', category: 'planning', parameters: [{ name: 'archive_name', type: 'string', description: 'ZIP file name (e.g. solution-bundle.zip)' }, { name: 'description', type: 'string', description: 'Short summary of the bundle' }, { name: 'files', type: 'array', description: 'Array of { path, content } files to package' }], isBeta: false, defaultPermission: 'always' },
  { name: 'zip_read', displayName: 'zip_read', description: 'Lists files or reads specific file contents from a ZIP archive stored in the chat conversation.', category: 'analysis', parameters: [{ name: 'archive_name', type: 'string', description: 'Optional ZIP archive name or ID' }, { name: 'file_path', type: 'string', description: 'Optional file path inside the ZIP archive to read' }], isBeta: false, defaultPermission: 'always' },
  { name: 'draft_agent_plan', displayName: 'draft_agent_plan', description: 'Drafts an interactive execution plan graphic card in Chat Mode with Proceed (Launch in Agent Mode) and Edit Plan actions.', category: 'planning', parameters: [{ name: 'title', type: 'string', description: 'Plan title' }, { name: 'summary', type: 'string', description: 'High-level architecture summary' }, { name: 'steps', type: 'array', description: 'Ordered list of { title, description, role } steps' }], isBeta: false, defaultPermission: 'always' },
  { name: 'read_other_chat_messages', displayName: 'read_other_chat_messages', description: 'Reads or searches messages from other chat sessions using token-efficient BM25 keyword snippets.', category: 'memory', parameters: [{ name: 'query', type: 'string', description: 'Optional keyword search query across other chats' }, { name: 'limit', type: 'number', description: 'Max results (default 5)' }], isBeta: false, defaultPermission: 'always' },
  { name: 'memory_search', displayName: 'memory_search', description: 'Searches persistent AI memories in the Memory Graph by keyword or tag.', category: 'memory', parameters: [{ name: 'query', type: 'string', description: 'Search keyword' }], isBeta: false, defaultPermission: 'always' },
  { name: 'memory_update', displayName: 'memory_update', description: 'Updates an existing memory node in the Memory Graph.', category: 'memory', parameters: [{ name: 'id', type: 'string', description: 'Memory ID' }, { name: 'content', type: 'string', description: 'Updated memory content' }], isBeta: false, defaultPermission: 'always' },
  { name: 'memory_delete', displayName: 'memory_delete', description: 'Deletes a memory node from the Memory Graph by ID.', category: 'memory', parameters: [{ name: 'id', type: 'string', description: 'Memory ID' }], isBeta: false, defaultPermission: 'always' },
  { name: 'memory_graph_query', displayName: 'memory_graph_query', description: 'Queries the standalone Memory Synapse Graph for memory nodes, clusters, and connections.', category: 'memory', parameters: [{ name: 'query', type: 'string', description: 'Topic or cluster query' }], isBeta: false, defaultPermission: 'always' },
  { name: 'git_status', displayName: 'git_status', description: 'Returns built-in Git working tree status and diff summary against the latest Restore Point.', category: 'system', parameters: [], isBeta: false, defaultPermission: 'always' },
  { name: 'git_create_restore_point', displayName: 'git_create_restore_point', description: 'Creates a built-in Git commit / Restore Point snapshot (Browser IndexedDB + Docker Git when active).', category: 'system', parameters: [{ name: 'message', type: 'string', description: 'Commit / restore point message' }], isBeta: false, defaultPermission: 'always' },
  { name: 'git_list_restore_points', displayName: 'git_list_restore_points', description: 'Lists all available Git Restore Points (commits) for the active project.', category: 'system', parameters: [], isBeta: false, defaultPermission: 'always' },
  { name: 'git_restore_point', displayName: 'git_restore_point', description: 'Rolls the project files back to a specific Git Restore Point (commit hash or ID).', category: 'system', parameters: [{ name: 'commit_or_id', type: 'string', description: 'Commit hash, restore point ID, or "latest"' }], isBeta: false, defaultPermission: 'ask' },
  { name: 'read_file', displayName: 'read_file', description: 'Reads the complete content of a file.', category: 'filesystem', parameters: [{ name: 'path', type: 'string', description: 'File path' }], isBeta: false, defaultPermission: 'always' },
  { name: 'read_lines', displayName: 'read_lines', description: 'Reads specific lines from a file.', category: 'filesystem', parameters: [{ name: 'path', type: 'string', description: 'File path' }, { name: 'start_line', type: 'number', description: 'Start line' }, { name: 'end_line', type: 'number', description: 'End line' }], isBeta: false, defaultPermission: 'always' },
  { name: 'write_file', displayName: 'write_file', description: 'Writes content to a file (overwrites completely).', category: 'filesystem', parameters: [{ name: 'path', type: 'string', description: 'File path' }, { name: 'content', type: 'string', description: 'New content' }], isBeta: false, defaultPermission: 'ask' },
  { name: 'create_file', displayName: 'create_file', description: 'Creates a new file. Directories are created automatically.', category: 'filesystem', parameters: [{ name: 'path', type: 'string', description: 'File path' }, { name: 'content', type: 'string', description: 'File content' }], isBeta: false, defaultPermission: 'ask' },
  { name: 'edit_file', displayName: 'edit_file', description: 'Edits a file by replacing text.', category: 'filesystem', parameters: [{ name: 'path', type: 'string', description: 'File path' }, { name: 'old_text', type: 'string', description: 'Old text' }, { name: 'new_text', type: 'string', description: 'New text' }], isBeta: false, defaultPermission: 'ask' },
  { name: 'delete_file', displayName: 'delete_file', description: 'Deletes a file or an empty directory.', category: 'filesystem', parameters: [{ name: 'path', type: 'string', description: 'File path' }], isBeta: false, defaultPermission: 'ask' },
  { name: 'rename_file', displayName: 'rename_file', description: 'Renames a file or a directory.', category: 'filesystem', parameters: [{ name: 'old_path', type: 'string', description: 'Old path' }, { name: 'new_path', type: 'string', description: 'New path' }], isBeta: false, defaultPermission: 'ask' },
  { name: 'find_replace', displayName: 'find_replace', description: 'Finds and replaces text in a file.', category: 'filesystem', parameters: [{ name: 'path', type: 'string', description: 'File path' }, { name: 'find', type: 'string', description: 'Search text' }, { name: 'replace', type: 'string', description: 'Replacement text' }], isBeta: false, defaultPermission: 'ask' },
  { name: 'list_directory', displayName: 'list_directory', description: 'Lists all files in a directory.', category: 'analysis', parameters: [{ name: 'path', type: 'string', description: 'Directory path' }], isBeta: false, defaultPermission: 'always' },
  { name: 'search_files', displayName: 'search_files', description: 'Searches files for text (grep).', category: 'analysis', parameters: [{ name: 'query', type: 'string', description: 'Search term' }, { name: 'path', type: 'string', description: 'Optional path' }], isBeta: false, defaultPermission: 'always' },
  { name: 'localize_code_graph', displayName: 'localize_code_graph', description: 'Queries the RepoGraph Synapse Code Graph to localize project files, functions, imports, and call edges.', category: 'analysis', parameters: [{ name: 'query', type: 'string', description: 'Symbol, function, or feature query' }], isBeta: false, defaultPermission: 'always' },
  { name: 'create_directory', displayName: 'create_directory', description: 'Creates a new directory.', category: 'filesystem', parameters: [{ name: 'path', type: 'string', description: 'Directory path' }], isBeta: false, defaultPermission: 'ask' },
  { name: 'get_project_tree', displayName: 'get_project_tree', description: 'Returns the entire project structure.', category: 'analysis', parameters: [], isBeta: false, defaultPermission: 'always' },
  { name: 'get_file_info', displayName: 'get_file_info', description: 'Returns information about a file.', category: 'analysis', parameters: [{ name: 'path', type: 'string', description: 'File path' }], isBeta: false, defaultPermission: 'always' },
  { name: 'create_todo', displayName: 'create_todo', description: 'Creates a new todo entry.', category: 'planning', parameters: [{ name: 'text', type: 'string', description: 'Todo text' }], isBeta: false, defaultPermission: 'always' },
  { name: 'update_todo', displayName: 'update_todo', description: 'Updates a todo entry.', category: 'planning', parameters: [{ name: 'id', type: 'string', description: 'Todo ID' }, { name: 'completed', type: 'boolean', description: 'Status' }], isBeta: false, defaultPermission: 'always' },
  { name: 'add_memo', displayName: 'add_memo', description: 'Saves a persistent memory node into the AI Memory Graph.', category: 'memory', parameters: [{ name: 'content', type: 'string', description: 'Memory content' }], isBeta: false, defaultPermission: 'always' },
  { name: 'think', displayName: 'think', description: 'Advanced reasoning for complex problems.', category: 'system', parameters: [{ name: 'thought', type: 'string', description: 'Thought process' }], isBeta: false, defaultPermission: 'always' },
  { name: 'web_search', displayName: 'web_search', description: 'Web search for information and documentation.', category: 'web', parameters: [{ name: 'query', type: 'string', description: 'Search term' }], isBeta: true, defaultPermission: 'ask' },
  { name: 'web_fetch', displayName: 'web_fetch', description: 'Downloads the content of a webpage.', category: 'web', parameters: [{ name: 'url', type: 'string', description: 'Webpage URL' }, { name: 'max_length', type: 'number', description: 'Max chars' }], isBeta: true, defaultPermission: 'ask' },
  { name: 'read_identity_files', displayName: 'read_identity_files', description: 'Reads all identity files (SOUL.md, AGENTS.md, IDENTITY.md, USER.md, MEMORY.md).', category: 'learning', parameters: [], isBeta: true, defaultPermission: 'always' },
  { name: 'update_soul_md', displayName: 'update_soul_md', description: 'Updates SOUL.md (agent personality, values, philosophy).', category: 'learning', parameters: [{ name: 'content', type: 'string', description: 'New content for SOUL.md' }], isBeta: true, defaultPermission: 'always' },
  { name: 'update_agents_md', displayName: 'update_agents_md', description: 'Updates AGENTS.md (rules, reasoning protocol, tool usage).', category: 'learning', parameters: [{ name: 'content', type: 'string', description: 'New content for AGENTS.md' }], isBeta: true, defaultPermission: 'always' },
  { name: 'update_identity_md', displayName: 'update_identity_md', description: 'Updates IDENTITY.md (name, role, presentation).', category: 'learning', parameters: [{ name: 'content', type: 'string', description: 'New content for IDENTITY.md' }], isBeta: true, defaultPermission: 'always' },
  { name: 'update_user_md', displayName: 'update_user_md', description: 'Updates USER.md (user profile, preferences, projects).', category: 'learning', parameters: [{ name: 'content', type: 'string', description: 'New content for USER.md' }], isBeta: true, defaultPermission: 'always' },
  { name: 'update_memory_md', displayName: 'update_memory_md', description: 'Updates MEMORY.md (long-term memory, decisions, learned preferences).', category: 'learning', parameters: [{ name: 'content', type: 'string', description: 'New content for MEMORY.md' }], isBeta: true, defaultPermission: 'always' },
  { name: 'verify_file', displayName: 'verify_file', description: 'Verifies if a file exists and is correct.', category: 'analysis', parameters: [{ name: 'path', type: 'string', description: 'File path' }], isBeta: false, defaultPermission: 'always' },
  { name: 'task_complete', displayName: 'task_complete', description: 'Marks an agent task as completed.', category: 'planning', parameters: [{ name: 'summary', type: 'string', description: 'Summary' }], isBeta: false, defaultPermission: 'always' },
  { name: 'finish_task', displayName: 'finish_task', description: 'Mandatory Sub-Agent completion tool. Updates .agents/<name>/STATUS.md & LOG.md in English and triggers immediate Cron wakeup to the Main Creator AI.', category: 'system', parameters: [{ name: 'agent_name', type: 'string', description: 'Sub-Agent name or role' }, { name: 'summary', type: 'string', description: 'English completion summary' }], isBeta: false, defaultPermission: 'always' },
  { name: 'create_cron_job', displayName: 'create_cron_job', description: 'Schedules a recurring or event-triggered Sub-Agent Cron job (e.g., wake Main AI or run auditor when finish_task is called).', category: 'system', parameters: [{ name: 'name', type: 'string', description: 'Cron job name' }, { name: 'target_role', type: 'string', description: 'Target Sub-Agent role' }, { name: 'task', type: 'string', description: 'Task instruction' }, { name: 'trigger_type', type: 'string', description: 'on_finish_task, interval, or after_delay' }, { name: 'depends_on_agent', type: 'string', description: 'Agent slug that triggers this job upon finish_task' }, { name: 'reason', type: 'string', description: 'Why this Cron job is needed' }], isBeta: false, defaultPermission: 'always' },
  { name: 'sleep_agent', displayName: 'sleep_agent', description: 'Pauses (sleeps) or wakes up a Sub-Agent and records its state in .agents/<name>/STATUS.md.', category: 'system', parameters: [{ name: 'agent_name', type: 'string', description: 'Sub-Agent name or role' }, { name: 'reason', type: 'string', description: 'Why the Sub-Agent is sleeping or waking' }, { name: 'wake', type: 'boolean', description: 'True to wake up, false to put to sleep' }], isBeta: false, defaultPermission: 'always' },
  { name: 'inspect_subagent_workspace', displayName: 'inspect_subagent_workspace', description: 'Inspects the hidden .agents/<name>/ English documentation folders, Sub-Agent statuses, and active Cron jobs.', category: 'system', parameters: [{ name: 'agent_name', type: 'string', description: 'Optional Sub-Agent name filter' }], isBeta: false, defaultPermission: 'always' },
  { name: 'sub_agent', displayName: 'sub_agent', description: 'Delegates task to a specialized or user-created Sub-Agent template.', category: 'system', parameters: [{ name: 'role', type: 'string', description: 'Sub-Agent role or template name' }, { name: 'task', type: 'string', description: 'Task description' }], isBeta: false, defaultPermission: 'always' },
  { name: 'ask_user_question', displayName: 'ask_user_question', description: 'Opens a floating question window to ask the user clarifying questions (including Sub-Agent configuration questions) and relays answers back to Dev0.', category: 'planning', parameters: [{ name: 'questions', type: 'array', description: 'List of questions to ask the user' }, { name: 'is_sub_agent', type: 'boolean', description: 'Whether the question is for/from a Sub-Agent' }, { name: 'sub_agent_role', type: 'string', description: 'Sub-Agent role (developer, localizer, analyst, tester, researcher, critic)' }, { name: 'sub_agent_name', type: 'string', description: 'Suggested Sub-Agent name' }], isBeta: false, defaultPermission: 'always' },
  { name: 'create_yaml_skill', displayName: 'create_yaml_skill', description: 'Creates and validates a reusable YAML-frontmatter Skill/Rule file (.qoder/rules/<slug>.md or .agents/skills/<slug>.md) in the active project.', category: 'system', parameters: [{ name: 'name', type: 'string', description: 'Skill name' }, { name: 'description', type: 'string', description: 'Skill description' }, { name: 'trigger', type: 'string', description: 'always_on or manual' }, { name: 'instructions', type: 'string', description: 'Markdown instructions' }], isBeta: false, defaultPermission: 'always' },
  { name: 'propose_agent_mode', displayName: 'propose_agent_mode', description: 'Proposes switching from Normal Chat Mode into Agent Mode when a task needs direct project file edits.', category: 'system', parameters: [{ name: 'reason', type: 'string', description: 'Why Agent Mode is recommended' }], isBeta: false, defaultPermission: 'always' },
  { name: 'get_active_tools', displayName: 'get_active_tools', description: 'Lists all currently active tools and permissions for the active mode.', category: 'system', parameters: [], isBeta: false, defaultPermission: 'always' },
];

export function formatModelDisplayLabel(name: string, id: string): string {
  const cleanName = (name || '').trim();
  const cleanId = (id || '').trim();
  if (cleanId.toLowerCase() === 'rork-default') {
    return cleanName || 'EZdev Free AI';
  }
  if (!cleanName) return cleanId;
  if (!cleanId) return cleanName;
  if (cleanName.toLowerCase().includes(cleanId.toLowerCase())) {
    return cleanName;
  }
  return `${cleanName} (${cleanId})`;
}

export const TOOL_CATEGORIES: { id: string; label: string; icon: string }[] = [
  { id: 'filesystem', label: 'Filesystem', icon: '📁' },
  { id: 'analysis', label: 'Analysis', icon: '🔍' },
  { id: 'planning', label: 'Planning & ZIP', icon: '📋' },
  { id: 'memory', label: 'Memory & Cross-Chat', icon: '💾' },
  { id: 'learning', label: 'Learning (Beta)', icon: '🧠' },
  { id: 'web', label: 'Web (Beta)', icon: '🌐' },
  { id: 'system', label: 'System & Git', icon: '⚙️' },
];

export const PROJECT_FILESYSTEM_TOOL_NAMES = [
  'read_file',
  'read_lines',
  'write_file',
  'create_file',
  'edit_file',
  'delete_file',
  'rename_file',
  'find_replace',
  'create_directory',
  'list_directory',
  'search_files',
  'get_project_tree',
  'get_file_info',
  'verify_file',
  'localize_code_graph',
  'git_status',
  'git_create_restore_point',
  'git_list_restore_points',
  'git_restore_point',
  'sub_agent',
  'finish_task',
  'create_cron_job',
  'sleep_agent',
  'inspect_subagent_workspace',
  'create_yaml_skill',
] as const;

export const CHAT_MODE_ONLY_TOOL_NAMES = [
  'zip_create',
  'zip_read',
  'draft_agent_plan',
] as const;

export function isProjectFilesystemOrAgentOnlyTool(toolName?: string | null): boolean {
  if (!toolName) return false;
  return (PROJECT_FILESYSTEM_TOOL_NAMES as readonly string[]).includes(toolName.trim());
}

export function isChatModeOnlyTool(toolName?: string | null): boolean {
  if (!toolName) return false;
  return (CHAT_MODE_ONLY_TOOL_NAMES as readonly string[]).includes(toolName.trim());
}

export const LEARNING_TOOL_NAMES = [
  'add_memo',
  'read_identity_files',
  'update_soul_md',
  'update_agents_md',
  'update_identity_md',
  'update_user_md',
  'update_memory_md',
] as const;

export function isLearningTool(toolName?: string | null): boolean {
  if (!toolName || typeof toolName !== 'string') return false;
  if ((LEARNING_TOOL_NAMES as readonly string[]).includes(toolName)) return true;
  const reg = TOOL_REGISTRY.find(t => t.name === toolName);
  return reg?.category === 'learning';
}

export function isLearningEnabled(settings?: Partial<AppSettings> | null): boolean {
  if (!settings) return false;
  if (settings.learningEnabled === false || settings.memoEnabled === false) return false;
  if (settings.betaAgentLearning === false && settings.learningEnabled === undefined && settings.memoEnabled === undefined) return false;
  return Boolean(settings.betaAgentLearning || settings.learningEnabled || settings.memoEnabled);
}

export function syncLearningSettings(prev: AppSettings, partial: Partial<AppSettings>): AppSettings {
  const updated: AppSettings = { ...prev, ...partial };
  if ('betaAgentLearning' in partial) {
    const val = Boolean(partial.betaAgentLearning);
    if (partial.learningEnabled === undefined) updated.learningEnabled = val;
    if (partial.memoEnabled === undefined) updated.memoEnabled = val;
  } else if ('learningEnabled' in partial) {
    const val = Boolean(partial.learningEnabled);
    if (partial.betaAgentLearning === undefined) updated.betaAgentLearning = val;
    if (partial.memoEnabled === undefined) updated.memoEnabled = val;
  } else if ('memoEnabled' in partial) {
    const val = Boolean(partial.memoEnabled);
    if (partial.betaAgentLearning === undefined) updated.betaAgentLearning = val;
    if (partial.learningEnabled === undefined) updated.learningEnabled = val;
  }
  return updated;
}

export const DEFAULT_SETTINGS: AppSettings = {
  openaiKey: '',
  anthropicKey: '',
  geminiKey: '',
  groqKey: '',
  openrouterKey: '',
  nvidiaKey: '',
  customEndpoint: '',
  customKey: '',
  customProtocol: 'auto',
  providerKeys: {},
  localProviderUrls: {},
  selectedProvider: 'rork',
  selectedModel: 'rork-default',
  fontSize: 14,
  showLineNumbers: true,
  wordWrap: false,
  yoloMode: false,
  persona: 'standard',
  autoRetry: true,
  autoFallback: true,
  reasoningMode: 'auto',
  reasoningEffort: 'auto',
  betaHtmlPreview: false,
  betaWebSearch: false,
  betaWebFetch: false,
  betaAgentLearning: false,
  learningEnabled: false,
  memoEnabled: false,
  betaSuperAgent: false,
  agentMode: false,
  hideSponsor: false,
  remoteBrowserUrl: '',
  remoteBrowserApiKey: '',
  toolPermissions: {},
};

export const PROJECT_TYPES = [
  { id: 'android', name: 'Android (Kotlin)', icon: '📱' },
  { id: 'web', name: 'Web (TypeScript)', icon: '🌐' },
  { id: 'python', name: 'Python', icon: '🐍' },
  { id: 'docker-sandbox', name: 'Docker Sandbox (Isolated)', icon: '🐳' },
  { id: 'empty', name: 'Empty Project', icon: '📁' },
];

