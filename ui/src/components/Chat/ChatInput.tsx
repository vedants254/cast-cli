import { useState, useCallback, useEffect, useRef, KeyboardEvent } from 'react';
import { ArrowUp, CaretDown, Square } from 'phosphor-react';
import { apiFetch } from '@/utils/api';

interface ModelOption {
  id: string;
  label: string;
  provider: string;
  recommended?: boolean;
  sdk?: boolean;
}

const PROVIDER_COLORS: Record<string, string> = {
  claude_code: '#D97757',
  anthropic: '#D97757',
  huggingface: '#FFD21E',
  openrouter: '#6366F1',
};

const FALLBACK_MODELS: ModelOption[] = [
  { id: 'claude_code/claude-opus-4-6', label: 'Claude Code Opus', provider: 'claude_code', recommended: true, sdk: true },
];

interface ChatInputProps {
  onSend: (text: string) => void;
  onStop?: () => void;
  onKill?: () => void;
  isProcessing?: boolean;
  disabled?: boolean;
  placeholder?: string;
}

export default function ChatInput({
  onSend,
  onStop,
  onKill,
  isProcessing = false,
  disabled = false,
  placeholder = 'Describe your ML task...',
}: ChatInputProps) {
  const [input, setInput] = useState('');
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const lastEscRef = useRef(0);
  const [models, setModels] = useState<ModelOption[]>(FALLBACK_MODELS);
  const [selectedModelId, setSelectedModelId] = useState<string>(() => {
    try { return localStorage.getItem('cast-model') || ''; } catch { return ''; }
  });
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    apiFetch('/api/config/model')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.available?.length) {
          setModels(data.available);
          const currentId = data.current || data.available[0]?.id;
          if (currentId) {
            setSelectedModelId(currentId);
            try { localStorage.setItem('cast-model', currentId); } catch { /* ignore */ }
          }
        }
      })
      .catch(() => { /* ignore */ });
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    const handler = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [menuOpen]);

  const selectedModel = models.find((m) => m.id === selectedModelId) || models[0];

  useEffect(() => {
    if (!disabled && !isProcessing && inputRef.current) inputRef.current.focus();
  }, [disabled, isProcessing]);

  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [input]);

  const handleSend = useCallback(() => {
    if (input.trim() && !disabled) {
      onSend(input);
      setInput('');
      if (inputRef.current) inputRef.current.style.height = 'auto';
    }
  }, [input, disabled, onSend]);

  const handleKeyDown = useCallback(
    (e: KeyboardEvent<HTMLTextAreaElement>) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        handleSend();
      }
      if (e.key === 'Escape') {
        const now = Date.now();
        if (now - lastEscRef.current < 1500) {
          lastEscRef.current = 0;
          onKill?.();
        } else {
          lastEscRef.current = now;
          if (isProcessing) onStop?.();
        }
      }
    },
    [handleSend, isProcessing, onStop, onKill],
  );

  const handleSelectModel = async (model: ModelOption) => {
    setMenuOpen(false);
    try {
      const res = await apiFetch('/api/config/model', {
        method: 'POST',
        body: JSON.stringify({ model: model.id }),
      });
      if (res.ok) {
        setSelectedModelId(model.id);
        try { localStorage.setItem('cast-model', model.id); } catch { /* ignore */ }
      }
    } catch { /* ignore */ }
  };

  const hasInput = input.trim().length > 0;

  return (
    <div style={{ paddingBottom: 20, paddingTop: 8, position: 'relative', zIndex: 10 }}>
      <style>{`
        .composer:focus-within { border-color: var(--border-hover) !important; box-shadow: var(--shadow-1), var(--focus); }
        .composer textarea::placeholder { color: var(--muted-text); opacity: 0.5; }
        .model-trigger:hover { background: var(--hover-bg); border-color: var(--border-hover); }
      `}</style>
      <div style={{ maxWidth: 840, margin: '0 auto', width: '100%', padding: '0 8px' }}>
        <div
          className="composer"
          style={{
            display: 'flex',
            gap: 8,
            alignItems: 'flex-end',
            backgroundColor: 'var(--composer-bg)',
            borderRadius: 14,
            padding: '11px 12px',
            border: '1px solid var(--border)',
            boxShadow: 'var(--shadow-1)',
            transition: 'border-color 0.15s ease, box-shadow 0.15s ease',
          }}
        >
          <textarea
            ref={inputRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={placeholder}
            disabled={disabled || isProcessing}
            rows={1}
            style={{
              flex: 1,
              background: 'transparent',
              border: 'none',
              outline: 'none',
              resize: 'none',
              color: 'var(--text)',
              fontSize: '1rem',
              fontFamily: 'inherit',
              lineHeight: 1.5,
              minHeight: 36,
              maxHeight: 160,
              padding: 0,
              overflow: 'hidden',
            }}
          />
          {isProcessing ? (
            <button
              onClick={onStop}
              style={{
                flexShrink: 0, padding: 7, borderRadius: 7,
                border: '1px solid var(--border)', background: 'var(--surface)', cursor: 'pointer',
                color: 'var(--muted-text)',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                position: 'relative',
              }}
            >
              <span style={{
                position: 'absolute',
                width: 22, height: 22,
                border: '2px solid transparent',
                borderTopColor: 'var(--accent)',
                borderRadius: '50%',
                animation: 'spin 0.8s linear infinite',
              }} />
              <Square size={12} />
            </button>
          ) : (
            <button
              onClick={handleSend}
              disabled={disabled || !hasInput}
              style={{
                flexShrink: 0, width: 30, height: 30, borderRadius: 7,
                border: hasInput ? '1px solid var(--accent)' : '1px solid transparent',
                cursor: (hasInput && !disabled) ? 'pointer' : 'default',
                backgroundColor: hasInput ? 'var(--accent)' : 'transparent',
                color: hasInput ? '#fff' : 'var(--muted-text)',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                transition: 'all 0.15s',
                opacity: (!hasInput || disabled) ? 0.25 : 1,
              }}
            >
              <ArrowUp size={16} />
            </button>
          )}
        </div>

        {/* Model selector */}
        <div ref={menuRef} style={{ position: 'relative' }}>
          <div
            className="model-trigger"
            onClick={() => setMenuOpen((o) => !o)}
            style={{
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              width: 'fit-content',
              margin: '7px auto 0',
              gap: 6,
              cursor: 'pointer',
              transition: 'background-color 0.15s ease, border-color 0.15s ease',
              border: '1px solid transparent',
              borderRadius: 999,
              padding: '3px 9px',
            }}
          >
            <div style={{
              width: 7, height: 7, borderRadius: 2, flexShrink: 0,
              backgroundColor: PROVIDER_COLORS[selectedModel?.provider] || 'var(--muted-text)',
            }} />
            <span style={{ fontSize: '0.72rem', color: 'var(--muted-text)', fontWeight: 580 }}>{selectedModel?.label}</span>
            <CaretDown size={12} style={{ color: 'var(--muted-text)' }} />
          </div>

          {menuOpen && (
            <div style={{
              position: 'absolute',
              bottom: '100%',
              left: '50%',
              transform: 'translateX(-50%)',
              marginBottom: 6,
              backgroundColor: 'var(--surface)',
              boxShadow: 'var(--shadow-2)',
              border: '1px solid var(--border)',
              borderRadius: 10,
              minWidth: 260,
              maxHeight: 300,
              overflowY: 'auto',
              zIndex: 100,
              padding: 4,
            }}>
              {models.map((model) => {
                const isSelected = selectedModelId === model.id;
                return (
                  <div
                    key={model.id}
                    onClick={() => handleSelectModel(model)}
                    style={{
                      display: 'flex', alignItems: 'center', gap: 8,
                      padding: '8px 12px', cursor: 'pointer', borderRadius: 6,
                      backgroundColor: isSelected ? 'var(--accent-weak)' : 'transparent',
                      transition: 'background-color 0.1s',
                    }}
                    onMouseEnter={(e) => { if (!isSelected) e.currentTarget.style.backgroundColor = 'var(--hover-bg)'; }}
                    onMouseLeave={(e) => { if (!isSelected) e.currentTarget.style.backgroundColor = isSelected ? 'var(--accent-weak)' : 'transparent'; }}
                  >
                    <div style={{
                      width: 8, height: 8, borderRadius: 2, flexShrink: 0,
                      backgroundColor: PROVIDER_COLORS[model.provider] || 'var(--muted-text)',
                    }} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <span style={{ fontSize: '0.8rem', fontWeight: 500, color: 'var(--text)' }}>{model.label}</span>
                        {model.recommended && (
                          <span style={{
                            fontSize: '0.58rem', fontWeight: 600,
                            backgroundColor: 'var(--accent-weak)', color: 'var(--accent)',
                            padding: '1px 5px', borderRadius: 3,
                          }}>
                            Default
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
