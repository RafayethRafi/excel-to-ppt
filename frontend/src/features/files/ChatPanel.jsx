import { useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import { Send, Square, ChevronDown, Sparkles, CornerDownLeft } from 'lucide-react';
import { api } from '../../lib/api.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { Spinner } from '../../components/ui/Spinner.jsx';
import { CellTag } from '../../components/ui/CellTag.jsx';
import { Avatar } from '../../components/ui/Avatar.jsx';
import { MODELS, DEFAULT_MODEL } from './models.js';

// One chat per project. The `target` (what the viewer has open) is sent with each
// turn so the assistant edits the file you're looking at. On `preview_updated`
// the parent reloads the affected viewer. `prefill` ({text, key}) lets a parent
// (e.g. "ask about this" from the graph explorer) drop a question into the
// input without sending it — the key must change even for a repeated question,
// since it's what re-triggers the effect below.
export default function ChatPanel({ slug, target, onPreviewUpdated, readOnly = false, prefill }) {
  const { user } = useAuth();
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [model, setModel] = useState(DEFAULT_MODEL);
  const [streaming, setStreaming] = useState(false);
  const [streamingText, setStreamingText] = useState('');
  const [editStatuses, setEditStatuses] = useState([]);
  const [modelLabel, setModelLabel] = useState('');
  const [error, setError] = useState('');
  const [loaded, setLoaded] = useState(false);
  const scrollRef = useRef(null);
  const abortRef = useRef(null);
  const textareaRef = useRef(null);

  useEffect(() => {
    let active = true;
    setLoaded(false);
    api
      .getChatMessages(slug)
      .then((res) => active && setMessages(res?.messages ?? []))
      .catch(() => active && setMessages([]))
      .finally(() => active && setLoaded(true));
    return () => {
      active = false;
    };
  }, [slug]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [messages, streamingText, editStatuses]);

  // Auto-grow the textarea up to a cap instead of a fixed 2-row box.
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [input]);

  // A parent handed us a question to drop into the input (not send — the user
  // still reviews/edits before it goes out).
  useEffect(() => {
    if (!prefill?.text) return;
    setInput(prefill.text);
    textareaRef.current?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefill?.key]);

  async function send() {
    const question = input.trim();
    if (!question || streaming) return;
    setInput('');
    setError('');
    setEditStatuses([]);
    setModelLabel('');
    setMessages((m) => [...m, { role: 'user', content: question }]);
    setStreaming(true);
    setStreamingText('');
    const controller = new AbortController();
    abortRef.current = controller;
    let full = '';
    try {
      await api.streamChat(
        slug,
        { question, target, model },
        {
          onToken: (t) => {
            full += t;
            setStreamingText(full);
          },
          onModelInfo: (info) => setModelLabel(info.label),
          onEditStatus: (msg) => setEditStatuses((s) => [...s, msg]),
          onPreviewUpdated: (msg) => onPreviewUpdated?.(msg),
          onDone: (msg) => {
            setMessages((m) => [
              ...m,
              {
                role: 'assistant',
                content: msg.answer || full,
                edits: msg.edits,
                modelLabel: msg.model_label,
              },
            ]);
          },
          onError: (msg) => setError(msg),
        },
        controller.signal,
      );
    } catch (e) {
      setError(e.message);
    } finally {
      setStreaming(false);
      setStreamingText('');
      setEditStatuses([]);
      setModelLabel('');
      abortRef.current = null;
    }
  }

  function stop() {
    abortRef.current?.abort();
  }

  const thinking = streaming && !streamingText && !editStatuses.length;
  const userInitial = user?.username?.[0]?.toUpperCase();

  return (
    <div className="flex h-[80vh] flex-col overflow-hidden rounded-xl border border-ink-200 dark:border-ink-700 bg-white dark:bg-ink-800 shadow-card">
      <div className="flex items-center gap-2 border-b border-ink-200 px-4 py-3 dark:border-ink-700">
        <span className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-brand-500" />
        <div className="min-w-0">
          <h3 className="text-sm font-bold uppercase tracking-wide text-brand-500 dark:text-brand-400">
            Assistant
          </h3>
          {target && (
            <p className="flex items-center gap-1 font-mono text-[10px] text-ink-500">
              editing: {target.artifact} · <CellTag>{target.version}</CellTag>
            </p>
          )}
        </div>
      </div>

      <div ref={scrollRef} className="flex-1 space-y-4 overflow-y-auto px-4 py-4">
        {!loaded && <Spinner />}
        {loaded && !messages.length && !streaming && (
          <p className="text-xs text-ink-500">
            Ask me to reshape the deck or report — e.g. “make slide 2’s title bigger” or
            “reword the report summary”. The uploaded spreadsheet is read-only.
          </p>
        )}
        {messages.map((m, i) =>
          m.role === 'user' ? (
            <UserBubble key={i} content={m.content} />
          ) : (
            <AssistantMessage key={i} content={m.content} edits={m.edits} modelLabel={m.modelLabel} />
          ),
        )}
        {streaming && (
          <AssistantMessage
            content={streamingText}
            modelLabel={modelLabel}
            statuses={editStatuses}
            thinking={thinking}
            streaming
          />
        )}
        {error && <p className="text-xs text-danger">{error}</p>}
      </div>

      <div className="border-t border-ink-200 dark:border-ink-700 p-3">
        {readOnly ? (
          <p className="text-xs text-ink-500">
            You have read-only access to this project — ask the owner for write access to use the assistant.
          </p>
        ) : (
          <>
            <div className="mb-2 flex items-center justify-between">
              <ModelPicker value={model} onChange={setModel} disabled={streaming} />
              {userInitial && <Avatar initial={userInitial} size={18} className="opacity-60" />}
            </div>
            <div className="space-y-2 rounded-2xl border border-ink-200 bg-ink-50 px-3 py-2.5 shadow-sm transition-all focus-within:border-brand-500 dark:border-ink-700 dark:bg-ink-900">
              <textarea
                ref={textareaRef}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    send();
                  }
                }}
                rows={1}
                placeholder="Ask for a change…"
                className="max-h-40 w-full resize-none bg-transparent text-sm outline-none placeholder:text-ink-400"
              />
              <div className="flex items-center justify-between border-t border-ink-100 pt-1.5 dark:border-ink-700/50">
                <span className="flex items-center gap-1 font-mono text-[10px] text-ink-400">
                  <CornerDownLeft className="h-3 w-3" />
                  <span>Enter to send · Shift+Enter for newline</span>
                </span>
                <button
                  onClick={streaming ? stop : send}
                  disabled={!streaming && !input.trim()}
                  aria-label={streaming ? 'Stop' : 'Send'}
                  className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full transition-transform disabled:cursor-not-allowed disabled:opacity-40 ${
                    streaming
                      ? 'bg-danger text-white'
                      : 'bg-brand-500 text-white hover:scale-105 hover:bg-brand-600 active:scale-95'
                  }`}
                >
                  {streaming ? (
                    <Square className="h-3 w-3 fill-current" />
                  ) : (
                    <Send className="h-3.5 w-3.5" />
                  )}
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function UserBubble({ content }) {
  return (
    <div className="flex justify-end">
      <div className="max-w-[85%] whitespace-pre-wrap rounded-2xl bg-brand-500 px-3.5 py-2 text-sm text-white">
        {content}
      </div>
    </div>
  );
}

function AssistantMessage({ content, edits, modelLabel, statuses, thinking, streaming }) {
  return (
    <div className="flex gap-2.5">
      <Avatar variant="ai" size={22} className="mt-0.5" />
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex items-center gap-1.5">
          <span className="text-xs font-medium text-ink-700 dark:text-ink-200">Assistant</span>
          {modelLabel && (
            <span className="text-[10px] text-ink-400 dark:text-ink-500">· {modelLabel}</span>
          )}
        </div>

        {thinking && (
          <span className="inline-flex items-center gap-1 text-sm text-ink-500">
            Thinking
            <span className="flex gap-0.5">
              <span className="h-1 w-1 animate-bounce rounded-full bg-ink-400 [animation-delay:-0.2s]" />
              <span className="h-1 w-1 animate-bounce rounded-full bg-ink-400 [animation-delay:-0.1s]" />
              <span className="h-1 w-1 animate-bounce rounded-full bg-ink-400" />
            </span>
          </span>
        )}

        {!!statuses?.length && (
          <ul className="space-y-0.5">
            {statuses.map((s, i) => (
              <li key={i} className="flex items-center gap-1 font-mono text-[11px] text-edit-600 dark:text-edit-500">
                <Sparkles className="h-3 w-3 shrink-0 text-edit-500" />
                <span>{s}</span>
              </li>
            ))}
          </ul>
        )}

        {!thinking && content && (
          <div className="prose-chat text-sm text-ink-800 dark:text-ink-100">
            <ReactMarkdown>{content}</ReactMarkdown>
            {streaming && <span className="ml-0.5 animate-pulse">▍</span>}
          </div>
        )}

        {!!edits?.length && (
          <div className="text-[11px] text-ink-400 dark:text-ink-500">
            updated: {edits.map((e) => e.artifact).join(', ')}
          </div>
        )}
      </div>
    </div>
  );
}

function ModelPicker({ value, onChange, disabled }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const current = MODELS.find((m) => m.id === value) ?? MODELS[0];

  useEffect(() => {
    function onDocClick(e) {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false);
    }
    function onKey(e) {
      if (e.key === 'Escape') setOpen(false);
    }
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
    };
  }, []);

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => !disabled && setOpen((o) => !o)}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        className="flex items-center gap-1 rounded-full border border-ink-200 dark:border-ink-700 px-2.5 py-1 text-xs font-medium text-ink-600 dark:text-ink-300 hover:border-brand-500 hover:text-brand-600 disabled:opacity-50"
      >
        {current.label}
        <ChevronDown className={`h-3 w-3 text-ink-400 transition ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div
          role="listbox"
          className="absolute bottom-full left-0 z-10 mb-1.5 w-56 overflow-hidden rounded-lg border border-ink-200 dark:border-ink-700 bg-white dark:bg-ink-800 shadow-card"
        >
          {MODELS.map((m) => (
            <button
              key={m.id}
              type="button"
              role="option"
              aria-selected={m.id === value}
              disabled={m.disabled}
              onClick={() => {
                onChange(m.id);
                setOpen(false);
              }}
              className={`flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm transition disabled:cursor-not-allowed disabled:opacity-45 ${
                m.id === value
                  ? 'bg-brand-50 text-brand-700 dark:bg-brand-700/20 dark:text-brand-200'
                  : 'text-ink-700 dark:text-ink-200 hover:bg-ink-100 dark:hover:bg-ink-700'
              }`}
            >
              <span>{m.label}</span>
              <span className="text-[11px] text-ink-400 dark:text-ink-500">{m.hint}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
