import React, { useCallback, useEffect, useRef, useState } from 'react';
import { BookOpen, Check, Edit3, Loader2, Menu, MessageSquare, Plus, Save, Send, Settings2, Trash2, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ChatSessionSummary,
  AnswerMetadata,
  ResponseMode,
  UserPreferences,
  createChatSession,
  deleteChatSession,
  getUserPreferences,
  listChatSessions,
  loadChatSession,
  renameChatSession,
  saveUserPreferences,
  streamChatResponse,
} from '../services/geminiService';

interface Message {
  id: string;
  role: 'ai' | 'user';
  content: string;
  timestamp: string;
  metadata?: AnswerMetadata;
}

const welcomeMessage = (): Message => ({
  id: 'welcome',
  role: 'ai',
  content: 'Welcome to your Digital Mine Safety Officer. Ask naturally and include your role or decision when it matters—for example, “As an ECL director, analyse dump-slope accidents and the report-backed actions I should prioritise.” I will explain, compare and reason from the SANKET knowledge base rather than simply returning document passages.',
  timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
});

const timeLabel = (value?: string) => {
  if (!value) return '';
  const date = new Date(value.endsWith('Z') ? value : `${value}Z`);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
};

const errorText = (error: unknown) => error instanceof Error ? error.message : 'Something went wrong. Please try again.';

const cleanDisplayText = (text: string) => text
  .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1')
  .replace(/^\s*(?:#{1,6}\s*|>\s*|[-+*]\s+)/gm, '')
  .replace(/\*\*|__|`|\*/g, '')
  .replace(/\n{3,}/g, '\n\n')
  .trim();

const renderPlainContent = (content: string) => (
  <p className="whitespace-pre-wrap text-[14px] leading-[1.8] text-slate-200">
    {cleanDisplayText(content)}
  </p>
);

const defaultPreferences: UserPreferences = {
  role: '',
  organization: '',
  response_mode: 'detailed',
};

export const ChatScreen: React.FC = () => {
  const [sessions, setSessions] = useState<ChatSessionSummary[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([welcomeMessage()]);
  const [input, setInput] = useState('');
  const [loadingSessions, setLoadingSessions] = useState(true);
  const [loadingConversation, setLoadingConversation] = useState(false);
  const [isTyping, setIsTyping] = useState(false);
  const [error, setError] = useState('');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [responseMode, setResponseMode] = useState<ResponseMode>('detailed');
  const [profileOpen, setProfileOpen] = useState(false);
  const [preferences, setPreferences] = useState<UserPreferences>(defaultPreferences);
  const [profileDraft, setProfileDraft] = useState<UserPreferences>(defaultPreferences);
  const [savingProfile, setSavingProfile] = useState(false);
  const [streamStage, setStreamStage] = useState('');
  const scrollRef = useRef<HTMLDivElement>(null);

  const refreshSessions = useCallback(async () => {
    const items = await listChatSessions();
    setSessions(items);
    return items;
  }, []);

  const openSession = useCallback(async (sessionId: string) => {
    setError('');
    setLoadingConversation(true);
    try {
      const session = await loadChatSession(sessionId);
      setActiveSessionId(session.id);
      setMessages(session.messages.length ? session.messages.map((message, index) => ({
        id: `${session.id}-${index}`,
        role: message.role === 'assistant' ? 'ai' : 'user',
        content: cleanDisplayText(message.content),
        timestamp: timeLabel(message.created_at),
        metadata: message.metadata,
      })) : [welcomeMessage()]);
      setSidebarOpen(false);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setLoadingConversation(false);
    }
  }, []);

  useEffect(() => {
    const initialize = async () => {
      try {
        const [items, savedPreferences] = await Promise.all([
          refreshSessions(),
          getUserPreferences(),
        ]);
        setPreferences(savedPreferences);
        setProfileDraft(savedPreferences);
        setResponseMode(savedPreferences.response_mode);
        if (items[0]) await openSession(items[0].id);
      } catch (err) {
        setError(errorText(err));
      } finally {
        setLoadingSessions(false);
      }
    };
    initialize();
  }, [openSession, refreshSessions]);

  const saveProfile = async () => {
    setSavingProfile(true);
    setError('');
    try {
      const saved = await saveUserPreferences({ ...profileDraft, response_mode: responseMode });
      setPreferences(saved);
      setProfileDraft(saved);
      setResponseMode(saved.response_mode);
      setProfileOpen(false);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setSavingProfile(false);
    }
  };

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [messages, isTyping]);

  const newChat = async () => {
    setError('');
    try {
      const created = await createChatSession();
      setActiveSessionId(created.session_id);
      setMessages([welcomeMessage()]);
      await refreshSessions();
      setSidebarOpen(false);
    } catch (err) {
      setError(errorText(err));
    }
  };

  const saveRename = async (sessionId: string) => {
    const title = renameValue.trim();
    if (!title) return;
    try {
      await renameChatSession(sessionId, title);
      setRenamingId(null);
      await refreshSessions();
    } catch (err) {
      setError(errorText(err));
    }
  };

  const removeSession = async (sessionId: string) => {
    if (!window.confirm('Delete this conversation permanently?')) return;
    try {
      await deleteChatSession(sessionId);
      const items = await refreshSessions();
      if (activeSessionId === sessionId) {
        if (items[0]) await openSession(items[0].id);
        else {
          setActiveSessionId(null);
          setMessages([welcomeMessage()]);
        }
      }
    } catch (err) {
      setError(errorText(err));
    }
  };

  const handleSend = async () => {
    const query = input.trim();
    if (!query || isTyping) return;
    const userMessage: Message = { id: `user-${Date.now()}`, role: 'user', content: query, timestamp: timeLabel(new Date().toISOString()) };
    const assistantId = `ai-${Date.now()}`;
    const assistantMessage: Message = {
      id: assistantId,
      role: 'ai',
      content: '',
      timestamp: timeLabel(new Date().toISOString()),
      metadata: {},
    };
    setMessages(previous => [...previous.filter(message => message.id !== 'welcome'), userMessage, assistantMessage]);
    setInput('');
    setError('');
    setIsTyping(true);
    setStreamStage('Understanding your question');
    let completed = false;
    let streamedText = '';
    try {
      await streamChatResponse(query, activeSessionId, responseMode, {
        onStage: stage => setStreamStage(stage),
        onMetadata: metadata => setMessages(previous => previous.map(message =>
          message.id === assistantId ? { ...message, metadata: { ...message.metadata, ...metadata } } : message
        )),
        onDelta: text => {
          streamedText += text;
          setMessages(previous => previous.map(message =>
            message.id === assistantId
              ? { ...message, content: cleanDisplayText(streamedText) }
              : message
          ));
        },
        onDone: data => {
          completed = true;
          setActiveSessionId(data.session_id);
          setMessages(previous => previous.map(message => message.id === assistantId ? {
            ...message,
            content: cleanDisplayText(data.answer),
            metadata: {
              status: data.status,
              role_detected: data.role_detected,
              organization_detected: data.organization_detected,
              organizations_detected: data.organizations_detected,
              response_mode: data.response_mode,
              analysis_type: data.analysis_type,
              sources: data.sources,
              limitations: data.limitations,
              suggested_followups: data.suggested_followups,
              comparison_table: data.comparison_table,
            },
          } : message));
        },
      });
      if (!completed) throw new Error('The response stream ended before completion.');
      await refreshSessions();
    } catch (err) {
      setError(errorText(err));
      setMessages(previous => previous.filter(message => message.id !== userMessage.id && message.id !== assistantId));
      setInput(query);
    } finally {
      setIsTyping(false);
      setStreamStage('');
    }
  };

  const sidebar = (
    <aside className="flex h-full w-72 flex-col border-r border-white/10 bg-[#0d0d0f]">
      <div className="flex items-center justify-between border-b border-white/10 p-4">
        <h2 className="text-sm font-semibold text-white">Conversations</h2>
        <button onClick={() => setSidebarOpen(false)} className="p-1 text-slate-400 lg:hidden" aria-label="Close conversations"><X className="h-5 w-5" /></button>
      </div>
      <div className="p-3">
        <button onClick={newChat} className="flex w-full items-center justify-center gap-2 rounded-xl bg-amber-600 px-4 py-3 text-sm font-semibold text-white transition hover:bg-amber-500">
          <Plus className="h-4 w-4" /> New conversation
        </button>
      </div>
      <div className="chat-scroll-area flex-1 space-y-1 overflow-y-auto px-2 pb-4">
        {loadingSessions && <div className="flex justify-center py-8"><Loader2 className="h-5 w-5 animate-spin text-amber-400" /></div>}
        {!loadingSessions && !sessions.length && <p className="px-4 py-6 text-center text-xs text-slate-600">No saved conversations yet.</p>}
        {sessions.map(session => (
          <div key={session.id} className={`group rounded-xl border p-2 transition ${activeSessionId === session.id ? 'border-amber-500/30 bg-amber-500/10' : 'border-transparent hover:bg-white/5'}`}>
            {renamingId === session.id ? (
              <div className="flex items-center gap-1">
                <input autoFocus value={renameValue} onChange={event => setRenameValue(event.target.value)} onKeyDown={event => { if (event.key === 'Enter') saveRename(session.id); if (event.key === 'Escape') setRenamingId(null); }} className="min-w-0 flex-1 rounded-lg border border-amber-500/30 bg-black/40 px-2 py-1.5 text-xs outline-none" />
                <button onClick={() => saveRename(session.id)} className="p-1.5 text-emerald-400" aria-label="Save name"><Check className="h-4 w-4" /></button>
                <button onClick={() => setRenamingId(null)} className="p-1.5 text-slate-400" aria-label="Cancel rename"><X className="h-4 w-4" /></button>
              </div>
            ) : (
              <div className="flex items-start gap-2">
                <button onClick={() => openSession(session.id)} className="min-w-0 flex-1 text-left">
                  <p className="truncate text-sm text-slate-200">{session.title}</p>
                  <p className="mt-1 text-[10px] text-slate-600">{session.message_count} messages</p>
                </button>
                <div className="flex opacity-100 transition lg:opacity-0 lg:group-hover:opacity-100">
                  <button onClick={() => { setRenamingId(session.id); setRenameValue(session.title); }} className="p-1.5 text-slate-500 hover:text-amber-300" aria-label="Rename conversation"><Edit3 className="h-3.5 w-3.5" /></button>
                  <button onClick={() => removeSession(session.id)} className="p-1.5 text-slate-500 hover:text-red-300" aria-label="Delete conversation"><Trash2 className="h-3.5 w-3.5" /></button>
                </div>
              </div>
            )}
          </div>
        ))}
      </div>
    </aside>
  );

  return (
    <div className="relative -mx-4 flex h-[calc(100vh-80px)] overflow-hidden md:-mx-10 lg:-mx-20 xl:-mx-40">
      <div className="hidden lg:block">{sidebar}</div>
      <AnimatePresence>
        {sidebarOpen && (
          <motion.div className="fixed inset-0 z-50 flex bg-black/70 lg:hidden" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setSidebarOpen(false)}>
            <motion.div initial={{ x: -288 }} animate={{ x: 0 }} exit={{ x: -288 }} transition={{ type: 'tween' }} onClick={event => event.stopPropagation()}>{sidebar}</motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <section className="flex min-w-0 flex-1 flex-col px-4 sm:px-6">
        <header className="flex flex-shrink-0 items-center gap-3 border-b border-white/5 py-4">
          <button onClick={() => setSidebarOpen(true)} className="rounded-lg border border-white/10 p-2 text-slate-300 lg:hidden" aria-label="Open conversations"><Menu className="h-5 w-5" /></button>
          <MessageSquare className="h-5 w-5 text-amber-400" />
          <div className="min-w-0 flex-1">
            <h1 className="truncate font-headline text-lg font-semibold text-white">Digital Mine Safety Officer</h1>
            {(preferences.role || preferences.organization) && (
              <p className="truncate text-[10px] text-slate-500">
                {[preferences.role, preferences.organization].filter(Boolean).join(' · ')}
              </p>
            )}
          </div>
          <select
            value={responseMode}
            onChange={event => setResponseMode(event.target.value as ResponseMode)}
            aria-label="Response mode"
            className="rounded-lg border border-white/10 bg-[#141417] px-2 py-2 text-xs text-slate-300 outline-none focus:border-amber-500/40"
          >
            <option value="simple">Simple</option>
            <option value="detailed">Detailed</option>
            <option value="executive">Executive</option>
            <option value="comparison">Comparison</option>
          </select>
          <button
            onClick={() => setProfileOpen(value => !value)}
            className={`rounded-lg border p-2 transition ${profileOpen ? 'border-amber-500/40 bg-amber-500/10 text-amber-300' : 'border-white/10 text-slate-400 hover:text-white'}`}
            aria-label="Role and response preferences"
            title="Role and response preferences"
          >
            <Settings2 className="h-5 w-5" />
          </button>
        </header>

        {profileOpen && (
          <div className="mt-3 rounded-2xl border border-white/10 bg-[#111114] p-4 shadow-xl">
            <div className="mb-3 flex items-center justify-between">
              <div>
                <h2 className="text-sm font-semibold text-white">Your answer context</h2>
                <p className="mt-1 text-xs text-slate-500">Minebot will use this role and organisation unless your question says otherwise.</p>
              </div>
              <button onClick={() => setProfileOpen(false)} className="p-1 text-slate-500 hover:text-white" aria-label="Close preferences"><X className="h-4 w-4" /></button>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="text-xs text-slate-400">
                Role
                <input
                  value={profileDraft.role}
                  onChange={event => setProfileDraft(current => ({ ...current, role: event.target.value }))}
                  placeholder="Director, Manager, Foreman, Aspirant..."
                  className="mt-1 w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2.5 text-sm text-white outline-none focus:border-amber-500/40"
                />
              </label>
              <label className="text-xs text-slate-400">
                Organisation
                <input
                  value={profileDraft.organization}
                  onChange={event => setProfileDraft(current => ({ ...current, organization: event.target.value }))}
                  placeholder="ECL, BCCL, CCL..."
                  className="mt-1 w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2.5 text-sm text-white outline-none focus:border-amber-500/40"
                />
              </label>
            </div>
            <button
              onClick={saveProfile}
              disabled={savingProfile}
              className="mt-3 flex items-center gap-2 rounded-xl bg-amber-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-amber-500 disabled:opacity-60"
            >
              {savingProfile ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              Save preferences
            </button>
          </div>
        )}

        {error && <div role="alert" className="mt-3 flex items-center justify-between rounded-xl border border-red-500/20 bg-red-500/10 px-4 py-3 text-sm text-red-300"><span>{error}</span><button onClick={() => setError('')} aria-label="Dismiss error"><X className="h-4 w-4" /></button></div>}

        <div ref={scrollRef} className="chat-scroll-area flex-1 space-y-4 overflow-y-auto py-5 pr-2">
          {loadingConversation ? <div className="flex h-full items-center justify-center"><Loader2 className="h-7 w-7 animate-spin text-amber-400" /></div> : (
            <AnimatePresence initial={false}>
              {messages.map(message => (
                <motion.div key={message.id} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className={`flex ${message.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                  <div className="max-w-[88%] md:max-w-[75%]">
                    <div className={`rounded-2xl px-5 py-4 ${message.role === 'user' ? 'rounded-br-md bg-amber-600/90 text-white' : 'rounded-bl-md border border-white/[0.06] bg-[#1A1A1F] text-slate-200'}`}>
                      {message.role === 'ai' ? (
                        message.content ? renderPlainContent(message.content) : (
                          <div className="flex items-center gap-3 text-xs text-slate-500">
                            <Loader2 className="h-4 w-4 animate-spin text-amber-400" />
                            {streamStage || 'Preparing the answer'}
                          </div>
                        )
                      ) : <p className="text-[14px] leading-relaxed">{message.content}</p>}

                      {message.role === 'ai' && message.metadata?.status === 'clarification' && (
                        <div className="mt-3 inline-flex rounded-full border border-blue-500/20 bg-blue-500/10 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-blue-300">
                          Clarification needed
                        </div>
                      )}

                      {message.role === 'ai' && message.metadata?.comparison_table && (
                        <div className="mt-4 overflow-hidden rounded-xl border border-white/10 bg-black/20">
                          <div className="border-b border-white/10 px-4 py-3">
                            <p className="text-xs font-semibold text-white">{message.metadata.comparison_table.title}</p>
                          </div>
                          <div className="overflow-x-auto">
                            <table className="min-w-full border-collapse text-left text-xs">
                              <thead className="bg-white/[0.04] text-slate-400">
                                <tr>
                                  {message.metadata.comparison_table.columns.map(column => (
                                    <th key={column.key} className="whitespace-nowrap px-4 py-3 font-semibold">{column.label}</th>
                                  ))}
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-white/[0.06]">
                                {message.metadata.comparison_table.rows.map((row, rowIndex) => (
                                  <tr key={`${String(row.entity || 'row')}-${rowIndex}`} className="text-slate-300 hover:bg-white/[0.025]">
                                    {message.metadata!.comparison_table!.columns.map(column => (
                                      <td key={column.key} className="px-4 py-3 align-top leading-relaxed">
                                        {String(row[column.key] ?? '—')}
                                      </td>
                                    ))}
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                          <p className="border-t border-white/10 px-4 py-3 text-[10px] leading-relaxed text-slate-500">
                            {message.metadata.comparison_table.note}
                          </p>
                        </div>
                      )}

                      {message.role === 'ai' && Boolean(message.metadata?.sources?.length) && (
                        <details className="mt-4 rounded-xl border border-amber-500/15 bg-black/20">
                          <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-2.5 text-xs font-semibold text-amber-300">
                            <BookOpen className="h-4 w-4" />
                            Evidence used ({message.metadata?.sources?.length})
                          </summary>
                          <div className="space-y-3 border-t border-white/5 p-3">
                            {message.metadata?.sources?.map((source, index) => (
                              <div key={`${source.label}-${index}`} className="rounded-lg bg-white/[0.03] p-3">
                                <p className="text-xs font-medium text-slate-200">{source.label}</p>
                                <p className="mt-1.5 text-xs leading-relaxed text-slate-500">{cleanDisplayText(source.excerpt)}</p>
                              </div>
                            ))}
                          </div>
                        </details>
                      )}

                      {message.role === 'ai' && Boolean(message.metadata?.limitations?.length) && (
                        <details className="mt-3 text-xs text-slate-500">
                          <summary className="cursor-pointer font-medium text-slate-400">Important limits</summary>
                          <div className="mt-2 space-y-1.5 border-l border-white/10 pl-3">
                            {message.metadata?.limitations?.map((item, index) => <p key={index}>{item}</p>)}
                          </div>
                        </details>
                      )}
                    </div>
                    {message.role === 'ai' && Boolean(message.metadata?.suggested_followups?.length) && (
                      <div className="mt-2 flex flex-wrap gap-2">
                        {message.metadata?.suggested_followups?.map(suggestion => (
                          <button
                            key={suggestion}
                            onClick={() => setInput(suggestion)}
                            className="rounded-full border border-white/10 bg-white/[0.03] px-3 py-1.5 text-left text-[10px] text-slate-500 transition hover:border-amber-500/30 hover:text-slate-200"
                          >
                            {suggestion}
                          </button>
                        ))}
                      </div>
                    )}
                    <p className={`mt-1 px-1 text-[10px] uppercase tracking-wider text-slate-600 ${message.role === 'user' ? 'text-right' : ''}`}>{message.timestamp}</p>
                  </div>
                </motion.div>
              ))}
            </AnimatePresence>
          )}
        </div>

        <div className="flex-shrink-0 pb-5 pt-3">
          {!messages.some(message => message.role === 'user') && <div className="mb-3 flex flex-wrap justify-center gap-2">{[
            'As an ECL director, analyse dump-slope accidents and the actions I should prioritise',
            'As a mining aspirant, compare mines with fewer reported fatal cases',
            'As a foreman, explain the lessons and precautions from roof-fall cases',
          ].map(query => <button key={query} onClick={() => setInput(query)} className="rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-[11px] text-slate-400 transition hover:border-amber-500/30 hover:text-white">{query}</button>)}</div>}
          <div className="flex items-center rounded-xl border border-white/10 bg-[#141417] transition focus-within:border-amber-500/40">
            <input value={input} onChange={event => setInput(event.target.value)} onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey) handleSend(); }} disabled={isTyping || loadingConversation} className="flex-1 bg-transparent px-5 py-4 text-sm text-white outline-none placeholder:text-slate-600" placeholder="Ask a follow-up or start a new safety query..." />
            <button onClick={handleSend} disabled={!input.trim() || isTyping || loadingConversation} className="m-1.5 rounded-lg bg-amber-600 p-3 text-white transition hover:bg-amber-500 disabled:cursor-not-allowed disabled:bg-slate-700 disabled:text-slate-500" aria-label="Send message">{isTyping ? <Loader2 className="h-5 w-5 animate-spin" /> : <Send className="h-5 w-5" />}</button>
          </div>
        </div>
      </section>
    </div>
  );
};
