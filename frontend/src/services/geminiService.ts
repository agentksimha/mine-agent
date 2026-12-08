import { apiFetch, apiJson } from './api';

export type ResponseMode = 'simple' | 'detailed' | 'executive' | 'comparison';

export interface EvidenceSource {
  label: string;
  page: string;
  case_id: string;
  excerpt: string;
}

export interface ComparisonTable {
  title: string;
  columns: Array<{ key: string; label: string }>;
  rows: Array<Record<string, string | number>>;
  note: string;
}

export interface AnswerMetadata {
  status?: 'answer' | 'clarification';
  role_detected?: string;
  organization_detected?: string;
  organizations_detected?: string[];
  response_mode?: ResponseMode;
  analysis_type?: string[];
  sources?: EvidenceSource[];
  limitations?: string[];
  suggested_followups?: string[];
  comparison_table?: ComparisonTable | null;
}

export interface StructuredAnswer extends AnswerMetadata {
  answer: string;
  response: string;
  session_id: string;
}

export interface UserPreferences {
  role: string;
  organization: string;
  response_mode: ResponseMode;
}

export interface ChatSessionSummary {
  id: string;
  title: string;
  created_at: string;
  updated_at: string;
  message_count: number;
}

export interface StoredMessage {
  role: 'user' | 'assistant';
  content: string;
  created_at: string;
  metadata?: AnswerMetadata;
}

export interface ChatSession {
  id: string;
  title: string;
  updated_at: string;
  messages: StoredMessage[];
}

interface StreamCallbacks {
  onStage?: (message: string) => void;
  onMetadata?: (metadata: AnswerMetadata) => void;
  onDelta?: (text: string) => void;
  onDone?: (answer: StructuredAnswer) => void;
}

export const getChatResponse = (message: string, sessionId: string | null, responseMode: ResponseMode) =>
  apiJson<StructuredAnswer>('/query', {
    method: 'POST',
    body: JSON.stringify({ query: message, session_id: sessionId, response_mode: responseMode }),
  });

export async function streamChatResponse(
  message: string,
  sessionId: string | null,
  responseMode: ResponseMode,
  callbacks: StreamCallbacks,
) {
  const response = await apiFetch('/query/stream', {
    method: 'POST',
    body: JSON.stringify({ query: message, session_id: sessionId, response_mode: responseMode }),
    headers: { Accept: 'text/event-stream' },
  });
  if (!response.body) throw new Error('The browser could not open the response stream.');

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  const handleBlock = (block: string) => {
    const lines = block.split(/\r?\n/);
    const event = lines.find(line => line.startsWith('event:'))?.slice(6).trim() || 'message';
    const dataText = lines.filter(line => line.startsWith('data:')).map(line => line.slice(5).trim()).join('\n');
    if (!dataText) return;
    const data = JSON.parse(dataText);
    if (event === 'stage') callbacks.onStage?.(String(data.message || 'Working'));
    if (event === 'metadata') callbacks.onMetadata?.(data as AnswerMetadata);
    if (event === 'delta') callbacks.onDelta?.(String(data.text || ''));
    if (event === 'done') callbacks.onDone?.(data as StructuredAnswer);
    if (event === 'error') throw new Error(String(data.message || 'The assistant could not complete the request.'));
  };

  while (true) {
    const { done, value } = await reader.read();
    buffer += decoder.decode(value, { stream: !done });
    const blocks = buffer.split(/\r?\n\r?\n/);
    buffer = blocks.pop() || '';
    blocks.forEach(handleBlock);
    if (done) break;
  }
  if (buffer.trim()) handleBlock(buffer.trim());
}

export const getUserPreferences = async () => {
  const data = await apiJson<{ preferences: UserPreferences }>('/profile');
  return data.preferences;
};

export const saveUserPreferences = async (preferences: UserPreferences) => {
  const data = await apiJson<{ preferences: UserPreferences }>('/profile', {
    method: 'PATCH',
    body: JSON.stringify(preferences),
  });
  return data.preferences;
};

export const listChatSessions = async () => {
  const data = await apiJson<{ sessions: ChatSessionSummary[] }>('/sessions');
  return data.sessions;
};

export const createChatSession = () =>
  apiJson<{ session_id: string; title: string }>('/sessions', {
    method: 'POST',
    body: JSON.stringify({ title: 'New chat' }),
  });

export const loadChatSession = (sessionId: string) =>
  apiJson<ChatSession>(`/sessions/${encodeURIComponent(sessionId)}`);

export const renameChatSession = (sessionId: string, title: string) =>
  apiJson<{ ok: boolean }>(`/sessions/${encodeURIComponent(sessionId)}`, {
    method: 'PATCH',
    body: JSON.stringify({ title }),
  });

export const deleteChatSession = (sessionId: string) =>
  apiJson<{ ok: boolean }>(`/sessions/${encodeURIComponent(sessionId)}`, {
    method: 'DELETE',
  });
