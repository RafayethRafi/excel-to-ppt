import { useEffect, useRef, useState } from 'react';
import { api } from '../../lib/api.js';
import { Button } from '../../components/ui/Button.jsx';
import { Spinner } from '../../components/ui/Spinner.jsx';
import { CellTag } from '../../components/ui/CellTag.jsx';

// One chat per project. The `target` (what the viewer has open) is sent with each
// turn so the assistant edits the file you're looking at. On `preview_updated`
// the parent reloads the affected viewer.
export default function ChatPanel({ slug, target, onPreviewUpdated, readOnly = false }) {
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [streamingText, setStreamingText] = useState('');
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [loaded, setLoaded] = useState(false);
  const scrollRef = useRef(null);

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
  }, [messages, streamingText, status]);

  async function send() {
    const question = input.trim();
    if (!question || streaming) return;
    setInput('');
    setError('');
    setStatus('');
    setMessages((m) => [...m, { role: 'user', content: question }]);
    setStreaming(true);
    setStreamingText('');
    let full = '';
    try {
      await api.streamChat(
        slug,
        { question, target },
        {
          onToken: (t) => {
            full += t;
            setStreamingText(full);
          },
          onEditStatus: (msg) => setStatus(msg),
          onPreviewUpdated: (msg) => onPreviewUpdated?.(msg),
          onDone: (msg) => {
            setMessages((m) => [
              ...m,
              { role: 'assistant', content: msg.answer || full, edits: msg.edits },
            ]);
          },
          onError: (msg) => setError(msg),
        },
      );
    } catch (e) {
      setError(e.message);
    } finally {
      setStreaming(false);
      setStreamingText('');
      setStatus('');
    }
  }

  return (
    <div className="flex h-[80vh] flex-col rounded-xl border border-ink-200 dark:border-ink-700 bg-white dark:bg-ink-800 shadow-card">
      <div className="flex items-center justify-between border-b border-ink-200 dark:border-ink-700 px-4 py-2.5">
        <div>
          <h3 className="text-sm font-semibold">Assistant</h3>
          {target && (
            <p className="flex items-center gap-1 text-[11px] text-ink-500">
              editing: {target.artifact} · <CellTag>{target.version}</CellTag>
            </p>
          )}
        </div>
      </div>

      <div ref={scrollRef} className="flex-1 space-y-3 overflow-y-auto px-4 py-3">
        {!loaded && <Spinner />}
        {loaded && !messages.length && !streaming && (
          <p className="text-xs text-ink-500">
            Ask me to reshape the deck or report — e.g. “make slide 2’s title bigger” or
            “reword the report summary”. The uploaded spreadsheet is read-only.
          </p>
        )}
        {messages.map((m, i) => (
          <Message key={i} role={m.role} content={m.content} edits={m.edits} />
        ))}
        {streaming && (streamingText || status) && (
          <div>
            {status && <div className="mb-1 text-[11px] text-brand-600">{status}…</div>}
            <Message role="assistant" content={streamingText || '…'} streaming />
          </div>
        )}
        {error && <p className="text-xs text-danger">{error}</p>}
      </div>

      <div className="border-t border-ink-200 dark:border-ink-700 p-3">
        {readOnly ? (
          <p className="text-xs text-ink-500">
            You have read-only access to this project — ask the owner for write access to use the assistant.
          </p>
        ) : (
          <div className="flex items-end gap-2">
            <textarea
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  send();
                }
              }}
              rows={2}
              placeholder="Ask for a change…"
              className="flex-1 resize-none rounded-lg border border-ink-200 dark:border-ink-700 bg-transparent px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-400"
            />
            <Button onClick={send} disabled={streaming || !input.trim()}>
              {streaming ? <Spinner /> : 'Send'}
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}

function Message({ role, content, edits, streaming }) {
  const isUser = role === 'user';
  return (
    <div className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}>
      <div
        className={`max-w-[85%] whitespace-pre-wrap rounded-2xl px-3 py-2 text-sm ${
          isUser
            ? 'bg-brand-500 text-white'
            : 'bg-ink-100 text-ink-800 dark:bg-ink-700 dark:text-ink-100'
        }`}
      >
        {content}
        {streaming && <span className="ml-0.5 animate-pulse">▍</span>}
        {!!edits?.length && (
          <div className="mt-1 text-[11px] opacity-80">
            updated: {edits.map((e) => e.artifact).join(', ')}
          </div>
        )}
      </div>
    </div>
  );
}
