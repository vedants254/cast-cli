import { useRef, useEffect, useMemo, useState, useCallback } from 'react';
import { X, Circle, CheckCircle, Play, Code, FileText, PencilSimple, ArrowCounterClockwise, Copy, Check } from 'phosphor-react';
import { Tooltip } from '@/components/ui/tooltip';
import { Prism as SyntaxHighlighter } from 'react-syntax-highlighter';
import { vscDarkPlus, vs } from 'react-syntax-highlighter/dist/esm/styles/prism';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { useAgentStore } from '@/store/agentStore';
import { useLayoutStore } from '@/store/layoutStore';
import { processLogs } from '@/utils/logProcessor';
import type { PanelView } from '@/store/agentStore';

function PlanStatusIcon({ status }: { status: string }) {
  if (status === 'completed') return <CheckCircle size={16} weight="fill" style={{ color: 'var(--accent-green)' }} />;
  if (status === 'in_progress') return <Play size={16} weight="fill" style={{ color: 'var(--accent-yellow)' }} />;
  return <Circle size={16} style={{ color: 'var(--muted-text)', opacity: 0.5 }} />;
}

function ViewToggle({ view, icon, label, isActive, onClick }: {
  view: PanelView;
  icon: React.ReactNode;
  label: string;
  isActive: boolean;
  onClick: (v: PanelView) => void;
}) {
  return (
    <div
      onClick={() => onClick(view)}
      style={{
        display: 'flex', alignItems: 'center', gap: 4,
        padding: '6px 12px', borderRadius: 4, cursor: 'pointer',
        fontSize: '0.7rem', fontWeight: 600,
        textTransform: 'uppercase', letterSpacing: '0.05em', whiteSpace: 'nowrap',
        color: isActive ? 'var(--text)' : 'var(--muted-text)',
        backgroundColor: isActive ? 'var(--tab-active-bg)' : 'transparent',
        border: `1px solid ${isActive ? 'var(--tab-active-border)' : 'transparent'}`,
        transition: 'all 0.15s ease',
      }}
    >
      {icon}
      <span>{label}</span>
    </div>
  );
}

export default function CodePanel() {
  const { panelData, panelView, panelEditable, setPanelView, updatePanelScript, setEditedScript, plan } =
    useAgentStore();
  const { setRightPanelOpen, themeMode } = useLayoutStore();
  const scrollRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [isEditing, setIsEditing] = useState(false);
  const [editedContent, setEditedContent] = useState('');
  const [originalContent, setOriginalContent] = useState('');
  const [copied, setCopied] = useState(false);
  const [showInput, setShowInput] = useState(false);

  const isDark = themeMode === 'dark';
  const syntaxTheme = isDark ? vscDarkPlus : vs;

  const activeSection = panelView === 'script' ? panelData?.script : panelData?.output;
  const hasScript = !!panelData?.script;
  const hasOutput = !!panelData?.output;
  const hasBothViews = hasScript && hasOutput;

  const isEditableScript = panelView === 'script' && panelEditable;
  const hasUnsavedChanges = isEditing && editedContent !== originalContent;

  useEffect(() => { setShowInput(false); }, [panelData]);

  useEffect(() => {
    if (panelData?.script?.content && panelView === 'script' && panelEditable) {
      setOriginalContent(panelData.script.content);
      if (!isEditing) setEditedContent(panelData.script.content);
    }
  }, [panelData?.script?.content, panelView, panelEditable, isEditing]);

  useEffect(() => {
    if (!isEditableScript && isEditing) setIsEditing(false);
  }, [isEditableScript, isEditing]);

  const handleStartEdit = useCallback(() => {
    if (panelData?.script?.content) {
      setEditedContent(panelData.script.content);
      setOriginalContent(panelData.script.content);
      setIsEditing(true);
      setTimeout(() => textareaRef.current?.focus(), 0);
    }
  }, [panelData?.script?.content]);

  const handleCancelEdit = useCallback(() => {
    setEditedContent(originalContent);
    setIsEditing(false);
  }, [originalContent]);

  const handleSaveEdit = useCallback(() => {
    if (editedContent !== originalContent) {
      updatePanelScript(editedContent);
      const toolCallId = panelData?.parameters?.tool_call_id as string | undefined;
      if (toolCallId) setEditedScript(toolCallId, editedContent);
      setOriginalContent(editedContent);
    }
    setIsEditing(false);
  }, [panelData?.parameters?.tool_call_id, editedContent, originalContent, updatePanelScript, setEditedScript]);

  const handleCopy = useCallback(async () => {
    const contentToCopy = isEditing ? editedContent : (activeSection?.content || '');
    if (contentToCopy) {
      try {
        await navigator.clipboard.writeText(contentToCopy);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      } catch (err) {
        console.error('Failed to copy:', err);
      }
    }
  }, [isEditing, editedContent, activeSection?.content]);

  const visibleSection = (showInput && panelData?.input) ? panelData.input : activeSection;

  const displayContent = useMemo(() => {
    if (!visibleSection?.content) return '';
    if (!visibleSection.language || visibleSection.language === 'text') {
      return processLogs(visibleSection.content);
    }
    return visibleSection.content;
  }, [visibleSection?.content, visibleSection?.language]);

  const hasAutoScrolled = useRef(false);
  useEffect(() => { hasAutoScrolled.current = false; }, [panelData]);
  useEffect(() => {
    if (scrollRef.current && panelView === 'output' && hasAutoScrolled.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
    hasAutoScrolled.current = true;
  }, [displayContent, panelView]);

  const renderSyntaxBlock = (language: string) => (
    <SyntaxHighlighter
      language={language}
      style={syntaxTheme}
      customStyle={{ margin: 0, padding: 0, background: 'transparent', fontSize: '13px', fontFamily: 'inherit' }}
      wrapLines
      wrapLongLines
    >
      {displayContent}
    </SyntaxHighlighter>
  );

  const renderContent = () => {
    if (!visibleSection?.content) {
      return (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%', opacity: 0.5 }}>
          <span style={{ fontSize: '0.75rem', color: 'var(--muted-text)' }}>NO CONTENT TO DISPLAY</span>
        </div>
      );
    }

    if (!showInput && isEditing && isEditableScript) {
      return (
        <div style={{ position: 'relative', width: '100%', height: '100%' }}>
          <SyntaxHighlighter
            language={activeSection?.language === 'python' ? 'python' : activeSection?.language === 'json' ? 'json' : 'text'}
            style={syntaxTheme}
            customStyle={{
              margin: 0, padding: 0, background: 'transparent', fontSize: '13px',
              fontFamily: '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Monaco, monospace',
              lineHeight: 1.55, pointerEvents: 'none',
            }}
            wrapLines
            wrapLongLines
          >
            {editedContent || ' '}
          </SyntaxHighlighter>
          <textarea
            ref={textareaRef}
            value={editedContent}
            onChange={(e) => setEditedContent(e.target.value)}
            spellCheck={false}
            style={{
              position: 'absolute', top: 0, left: 0, width: '100%', height: '100%',
              background: 'transparent', border: 'none', outline: 'none', resize: 'none',
              color: 'transparent', caretColor: 'var(--text)',
              fontFamily: '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Monaco, monospace',
              fontSize: '13px', lineHeight: 1.55, overflow: 'hidden',
            }}
          />
        </div>
      );
    }

    const lang = visibleSection.language;
    if (lang === 'python') return renderSyntaxBlock('python');
    if (lang === 'json') return renderSyntaxBlock('json');

    if (lang === 'markdown') {
      return (
        <div className="cp-markdown">
          <ReactMarkdown remarkPlugins={[remarkGfm]}>{displayContent}</ReactMarkdown>
          <style>{`
            .cp-markdown { color: var(--text); font-size: 13px; line-height: 1.6; }
            .cp-markdown p { margin: 0 0 1em; }
            .cp-markdown p:last-child { margin-bottom: 0; }
            .cp-markdown pre { background: var(--code-bg); padding: 12px; border-radius: 4px; overflow: auto; font-size: 12px; border: 1px solid var(--tool-border); margin: 1em 0; }
            .cp-markdown code { background: var(--hover-bg); padding: 0.1em 0.4em; border-radius: 4px; font-size: 12px; font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, monospace; }
            .cp-markdown pre code { background: transparent; padding: 0; }
            .cp-markdown a { color: var(--accent-yellow); text-decoration: none; }
            .cp-markdown a:hover { text-decoration: underline; }
            .cp-markdown ul, .cp-markdown ol { padding-left: 1.5rem; margin: 0.75em 0; }
            .cp-markdown li { margin-bottom: 0.4em; }
            .cp-markdown table { border-collapse: collapse; width: 100%; margin: 1.5em 0; font-size: 12px; }
            .cp-markdown th { border-bottom: 2px solid var(--border-hover); text-align: left; padding: 0.5rem; font-weight: 600; }
            .cp-markdown td { border-bottom: 1px solid var(--tool-border); padding: 0.5rem; }
            .cp-markdown h1, .cp-markdown h2, .cp-markdown h3, .cp-markdown h4 { margin: 2em 0 0.75em; font-weight: 600; }
            .cp-markdown blockquote { border-left: 3px solid var(--accent-yellow); padding-left: 1rem; margin: 1em 0; color: var(--muted-text); }
          `}</style>
        </div>
      );
    }

    return (
      <pre style={{ margin: 0, fontFamily: 'inherit', color: 'var(--text)', whiteSpace: 'pre-wrap', wordBreak: 'break-all' }}>
        <code>{displayContent}</code>
      </pre>
    );
  };

  return (
    <div style={{ height: '100%', display: 'flex', flexDirection: 'column', backgroundColor: 'var(--panel)' }}>
      {/* Header */}
      <div style={{
        height: 60, display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        padding: '0 16px', borderBottom: '1px solid var(--border)', flexShrink: 0,
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flex: 1, minWidth: 0 }}>
          {panelData ? (
            <>
              <span style={{ fontWeight: 600, color: 'var(--muted-text)', textTransform: 'uppercase', letterSpacing: '0.05em', fontSize: '0.7rem', flexShrink: 0 }}>
                {panelData.title}
              </span>
              {hasBothViews && (
                <div style={{ display: 'flex', gap: 4, marginLeft: 8 }}>
                  <ViewToggle view="script" icon={<Code size={14} />} label="Script" isActive={panelView === 'script'} onClick={setPanelView} />
                  <ViewToggle view="output" icon={<FileText size={14} />} label="Result" isActive={panelView === 'output'} onClick={setPanelView} />
                </div>
              )}
            </>
          ) : (
            <span style={{ fontWeight: 600, color: 'var(--muted-text)', textTransform: 'uppercase', letterSpacing: '0.05em', fontSize: '0.7rem' }}>
              Code Panel
            </span>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {activeSection?.content && (
            <Tooltip title={copied ? 'Copied!' : 'Copy'} side="top">
              <button
                onClick={handleCopy}
                style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 4, borderRadius: 4, color: copied ? 'var(--accent-green)' : 'var(--muted-text)', display: 'flex', alignItems: 'center' }}
              >
                {copied ? <Check size={18} /> : <Copy size={18} />}
              </button>
            </Tooltip>
          )}
          {isEditableScript && !isEditing && (
            <button
              onClick={handleStartEdit}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 4, background: 'none', border: 'none', cursor: 'pointer', color: 'var(--muted-text)', fontSize: '0.75rem', padding: '4px 8px', borderRadius: 4 }}
            >
              <PencilSimple size={14} />
              Edit
            </button>
          )}
          {isEditing && (
            <>
              <button
                onClick={handleCancelEdit}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 4, background: 'none', border: 'none', cursor: 'pointer', color: 'var(--muted-text)', fontSize: '0.75rem', padding: '4px 8px', borderRadius: 4 }}
              >
                <ArrowCounterClockwise size={14} />
                Cancel
              </button>
              <button
                onClick={handleSaveEdit}
                disabled={!hasUnsavedChanges}
                style={{
                  display: 'inline-flex', alignItems: 'center', gap: 4,
                  border: 'none', cursor: hasUnsavedChanges ? 'pointer' : 'default',
                  fontSize: '0.75rem', padding: '4px 12px', borderRadius: 4,
                  backgroundColor: hasUnsavedChanges ? 'var(--accent-yellow)' : 'var(--hover-bg)',
                  color: hasUnsavedChanges ? '#000' : 'var(--muted-text)',
                  opacity: hasUnsavedChanges ? 1 : 0.5,
                }}
              >
                Save
              </button>
            </>
          )}
          <button
            onClick={() => setRightPanelOpen(false)}
            style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 4, borderRadius: 4, color: 'var(--muted-text)', display: 'flex', alignItems: 'center' }}
          >
            <X size={16} />
          </button>
        </div>
      </div>

      {/* Main content */}
      <div style={{ flex: 1, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
        {!panelData ? (
          <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 32, opacity: 0.5 }}>
            <span style={{ fontSize: '0.875rem', color: 'var(--muted-text)' }}>NO DATA LOADED</span>
          </div>
        ) : (
          <div style={{ flex: 1, overflow: 'hidden', padding: 16 }}>
            <div
              ref={scrollRef}
              className="code-panel"
              style={{
                backgroundColor: 'var(--code-panel-bg)',
                borderRadius: 'var(--radius-md)',
                padding: 18,
                border: '1px solid var(--border)',
                fontFamily: '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Monaco, monospace',
                fontSize: '13px',
                lineHeight: 1.55,
                height: '100%',
                overflow: 'auto',
              }}
            >
              {panelData?.input && panelView === 'output' && (
                <div style={{ display: 'flex', gap: 4, marginBottom: 12 }}>
                  {['input', 'output'].map((tab) => (
                    <span
                      key={tab}
                      onClick={() => setShowInput(tab === 'input')}
                      style={{
                        fontSize: '0.65rem', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em',
                        cursor: 'pointer', padding: '2px 8px', borderRadius: 4,
                        color: (tab === 'input') === showInput ? 'var(--text)' : 'var(--muted-text)',
                        backgroundColor: (tab === 'input') === showInput ? 'var(--hover-bg)' : 'transparent',
                        transition: 'all 0.12s ease',
                      }}
                    >
                      {tab}
                    </span>
                  ))}
                </div>
              )}
              {renderContent()}
            </div>
          </div>
        )}
      </div>

      {/* Plan display */}
      {plan && plan.length > 0 && (
        <div style={{ borderTop: '1px solid var(--border)', backgroundColor: 'var(--plan-bg)', maxHeight: '30%', display: 'flex', flexDirection: 'column' }}>
          <div style={{ padding: '12px 16px', borderBottom: '1px solid var(--border)', display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ fontWeight: 600, color: 'var(--muted-text)', textTransform: 'uppercase', letterSpacing: '0.05em', fontSize: '0.7rem' }}>
              CURRENT PLAN
            </span>
          </div>
          <div style={{ padding: 16, overflow: 'auto', display: 'flex', flexDirection: 'column', gap: 8 }}>
            {plan.map((item) => (
              <div key={item.id} style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
                <div style={{ marginTop: 2 }}>
                  <PlanStatusIcon status={item.status} />
                </div>
                <span style={{
                  fontSize: '13px',
                  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, monospace',
                  color: item.status === 'completed' ? 'var(--muted-text)' : 'var(--text)',
                  textDecoration: item.status === 'completed' ? 'line-through' : 'none',
                  opacity: item.status === 'pending' ? 0.7 : 1,
                }}>
                  {item.content}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
