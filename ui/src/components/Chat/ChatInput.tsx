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
  anthropic: '#D97757',
  huggingface: '#FFD21E',
  openrouter: '#6366F1',
  claude_sdk: '#0D9488',
};

const FALLBACK_MODELS: ModelOption[] = [
  { id: 'anthropic/claude-sonnet-4-6', label: 'Claude Sonnet 4.6', provider: 'anthropic', recommended: true },
];

interface ChatInputProps {
  onSend: (text: string) => void;
  onStop?: () => void;
  isProcessing?: boolean;
  disabled?: boolean;
  placeholder?: string;
}

export default function ChatInput({
  onSend,
  onStop,
  isProcessing = false,
  disabled = false,
  placeholder = 'Describe your ML task...',
}: ChatInputProps) {
  const [input, setInput] = useState('');
  const inputRef = useRef<HTMLTextAreaElement>(null);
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
    },
    [handleSend],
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
    <div style={{ paddingBottom: 24, paddingTop: 12, position: 'relative', zIndex: 10 }}>
      <style>{`
        .composer:focus-within { border-color: var(--accent) !important; box-shadow: var(--focus) !important; }
        .composer textarea::placeholder { color: var(--muted-text); opacity: 0.7; }
      `}</style>
      <div style={{ maxWidth: 840, margin: '0 auto', width: '100%', padding: '0 8px' }}>
        <div
          className="composer"
          style={{
            display: 'flex',
            gap: 10,
            alignItems: 'flex-end',
            backgroundColor: 'var(--composer-bg)',
            borderRadius: 12,
            padding: '12px 14px',
            border: '1px solid var(--border)',
            boxShadow: 'var(--shadow-1)',
            transition: 'box-shadow 0.2s ease, border-color 0.2s ease',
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
              fontSize: '0.92rem',
              fontFamily: 'inherit',
              lineHeight: 1.55,
              minHeight: 40,
              maxHeight: 160,
              padding: 0,
              overflow: 'hidden',
            }}
          />
          {isProcessing ? (
            <button
              onClick={onStop}
              style={{
                flexShrink: 0, padding: 8, borderRadius: 8,
                border: 'none', background: 'none', cursor: 'pointer',
                color: 'var(--muted-text)',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                position: 'relative',
              }}
            >
              <span style={{
                position: 'absolute',
                width: 24, height: 24,
                border: '2px solid transparent',
                borderTopColor: 'var(--accent)',
                borderRadius: '50%',
                animation: 'spin 0.8s linear infinite',
              }} />
              <Square size={14} />
            </button>
          ) : (
            <button
              onClick={handleSend}
              disabled={disabled || !hasInput}
              style={{
                flexShrink: 0, padding: 8, borderRadius: 8,
                border: 'none',
                cursor: (hasInput && !disabled) ? 'pointer' : 'default',
                backgroundColor: hasInput ? 'var(--accent)' : 'transparent',
                color: hasInput ? '#fff' : 'var(--muted-text)',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                transition: 'all 0.15s',
                opacity: (!hasInput || disabled) ? 0.3 : 1,
              }}
            >
              <ArrowUp size={18} />
            </button>
          )}
        </div>

        {/* Model selector */}
        <div ref={menuRef} style={{ position: 'relative' }}>
          <div
            onClick={() => setMenuOpen((o) => !o)}
            style={{
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              marginTop: 8, gap: 5,
              opacity: 0.55, cursor: 'pointer', transition: 'opacity 0.15s',
            }}
            onMouseEnter={(e) => (e.currentTarget.style.opacity = '1')}
            onMouseLeave={(e) => (e.currentTarget.style.opacity = '0.55')}
          >
            <div style={{
              width: 13, height: 13, borderRadius: 2, flexShrink: 0,
              backgroundColor: PROVIDER_COLORS[selectedModel?.provider] || 'var(--muted-text)',
            }} />
            <span style={{ fontSize: '0.68rem', color: 'var(--muted-text)', fontWeight: 500 }}>{selectedModel?.label}</span>
            <CaretDown size={13} style={{ color: 'var(--muted-text)' }} />
          </div>

          {menuOpen && (
            <div style={{
              position: 'absolute',
              bottom: '100%',
              left: '50%',
              transform: 'translateX(-50%)',
              marginBottom: 8,
              backgroundColor: 'var(--surface)',
              border: '1px solid var(--border)',
              boxShadow: 'var(--shadow-2)',
              borderRadius: 10,
              minWidth: 260,
              maxHeight: 320,
              overflowY: 'auto',
              zIndex: 100,
            }}>
              {models.map((model) => {
                const isSelected = selectedModelId === model.id;
                return (
                  <div
                    key={model.id}
                    onClick={() => handleSelectModel(model)}
                    style={{
                      display: 'flex', alignItems: 'center', gap: 8,
                      padding: '10px 16px', cursor: 'pointer',
                      backgroundColor: isSelected ? 'var(--accent-weak)' : 'transparent',
                      transition: 'background-color 0.12s',
                    }}
                    onMouseEnter={(e) => { if (!isSelected) e.currentTarget.style.backgroundColor = 'var(--hover-bg)'; }}
                    onMouseLeave={(e) => { if (!isSelected) e.currentTarget.style.backgroundColor = 'transparent'; }}
                  >
                    <div style={{
                      width: 22, height: 22, borderRadius: 4, flexShrink: 0,
                      backgroundColor: PROVIDER_COLORS[model.provider] || 'var(--muted-text)',
                      display: 'flex', alignItems: 'center', justifyContent: 'center',
                      color: '#fff', fontSize: '0.65rem', fontWeight: 700,
                    }}>
                      {model.provider[0]?.toUpperCase()}
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <span style={{ fontSize: '0.85rem', fontWeight: 500, color: 'var(--text)' }}>{model.label}</span>
                        {model.recommended && (
                          <span style={{
                            fontSize: '0.62rem', fontWeight: 600,
                            backgroundColor: 'var(--accent-weak)', color: 'var(--accent)',
                            padding: '1px 6px', borderRadius: 4,
                          }}>
                            Default
                          </span>
                        )}
                      </div>
                      <div style={{ fontSize: '0.72rem', color: 'var(--muted-text)' }}>{model.provider}</div>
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
