import { useEffect, useState, type CSSProperties } from 'react';
import { CheckCircle, PencilSimple, Plus, Trash, UploadSimple, X } from 'phosphor-react';

import { apiFetch } from '@/utils/api';

type SkillItem = {
  id: string;
  name: string;
  description: string;
  body: string;
  enabled: boolean;
  updated_at: string;
};

type Props = {
  onClose: () => void;
};

const emptyForm = { id: '', name: '', description: '', body: '', enabled: true };

export default function SkillsPanel({ onClose }: Props) {
  const [items, setItems] = useState<SkillItem[]>([]);
  const [form, setForm] = useState(emptyForm);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const load = async () => {
    const res = await apiFetch('/api/skills');
    if (res.ok) setItems(await res.json());
  };

  useEffect(() => {
    load().catch(() => setError('Could not load skills.'));
  }, []);

  const save = async () => {
    setError('');
    if (!form.name.trim() || !form.body.trim()) {
      setError('Name and markdown are required.');
      return;
    }
    setLoading(true);
    try {
      const res = await apiFetch(form.id ? `/api/skills/${form.id}` : '/api/skills', {
        method: form.id ? 'PUT' : 'POST',
        body: JSON.stringify({
          name: form.name.trim(),
          description: form.description.trim(),
          body: form.body,
          enabled: form.enabled,
        }),
      });
      if (!res.ok) throw new Error((await res.json()).detail || 'Save failed.');
      setForm(emptyForm);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Save failed.');
    } finally {
      setLoading(false);
    }
  };

  const remove = async (id: string) => {
    await apiFetch(`/api/skills/${id}`, { method: 'DELETE' });
    await load();
  };

  const toggle = async (item: SkillItem) => {
    await apiFetch(`/api/skills/${item.id}`, {
      method: 'PUT',
      body: JSON.stringify({ enabled: !item.enabled }),
    });
    await load();
  };

  const loadFile = async (file: File | null) => {
    if (!file) return;
    const text = await file.text();
    const name = form.name || file.name.replace(/\.md$/i, '');
    setForm({ ...form, name, body: text });
  };

  return (
    <div style={shellStyle}>
      <div style={panelStyle}>
        <header style={headerStyle}>
          <div>
            <h2 style={titleStyle}>Skills</h2>
          </div>
          <button title="Close" onClick={onClose} style={iconButtonStyle}><X size={18} /></button>
        </header>

        <div style={formStyle}>
          <input
            placeholder="Skill name"
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            style={inputStyle}
          />
          <input
            placeholder="When to use"
            value={form.description}
            onChange={(e) => setForm({ ...form, description: e.target.value })}
            style={inputStyle}
          />
          <label style={uploadStyle}>
            <UploadSimple size={16} /> Upload .md
            <input type="file" accept=".md,text/markdown,text/plain" onChange={(e) => loadFile(e.target.files?.[0] || null)} style={{ display: 'none' }} />
          </label>
        </div>
        <textarea
          placeholder="Paste SKILL.md content"
          value={form.body}
          onChange={(e) => setForm({ ...form, body: e.target.value })}
          style={textareaStyle}
        />
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'center' }}>
          <label style={checkStyle}>
            <input type="checkbox" checked={form.enabled} onChange={(e) => setForm({ ...form, enabled: e.target.checked })} />
            Enabled
          </label>
          <button onClick={save} disabled={loading} style={primaryButtonStyle}>
            <Plus size={16} /> {form.id ? 'Update skill' : 'Add skill'}
          </button>
        </div>
        {error && <div style={errorStyle}>{error}</div>}

        <div style={listStyle}>
          {items.map((item) => (
            <div key={item.id} style={rowStyle}>
              <button title={item.enabled ? 'Disable' : 'Enable'} onClick={() => toggle(item).catch(() => setError('Toggle failed.'))} style={statusButtonStyle(item.enabled)}>
                <CheckCircle size={18} />
              </button>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={nameStyle}>{item.name}</div>
                <div style={metaStyle}>{item.description || 'No description provided.'}</div>
              </div>
              <button title="Edit" style={iconButtonStyle} onClick={() => setForm({ id: item.id, name: item.name, description: item.description, body: item.body, enabled: item.enabled })}>
                <PencilSimple size={16} />
              </button>
              <button title="Delete" style={iconButtonStyle} onClick={() => remove(item.id).catch(() => setError('Delete failed.'))}>
                <Trash size={16} />
              </button>
            </div>
          ))}
          {items.length === 0 && <div style={emptyStyle}>No skills uploaded.</div>}
        </div>
      </div>
    </div>
  );
}

const shellStyle: CSSProperties = {
  position: 'fixed',
  inset: 0,
  backgroundColor: 'rgba(0,0,0,0.28)',
  zIndex: 2000,
  display: 'flex',
  justifyContent: 'flex-end',
};

const panelStyle: CSSProperties = {
  width: 'min(680px, 100vw)',
  height: '100%',
  backgroundColor: 'var(--bg)',
  borderLeft: '1px solid var(--border)',
  padding: 20,
  display: 'flex',
  flexDirection: 'column',
  gap: 12,
  boxShadow: 'var(--shadow-2)',
};

const headerStyle: CSSProperties = { display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'flex-start' };
const titleStyle: CSSProperties = { margin: 0, color: 'var(--text)', fontSize: '1.05rem', fontWeight: 700 };
const formStyle: CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 8, alignItems: 'center' };
const inputStyle: CSSProperties = { height: 36, border: '1px solid var(--border)', borderRadius: 6, backgroundColor: 'var(--surface)', color: 'var(--text)', padding: '0 10px', minWidth: 0 };
const textareaStyle: CSSProperties = { minHeight: 180, resize: 'vertical', border: '1px solid var(--border)', borderRadius: 6, backgroundColor: 'var(--surface)', color: 'var(--text)', padding: 10, fontFamily: 'monospace', fontSize: '0.82rem', lineHeight: 1.45 };
const primaryButtonStyle: CSSProperties = { height: 36, border: 'none', borderRadius: 6, backgroundColor: 'var(--accent)', color: '#fff', padding: '0 12px', display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' };
const iconButtonStyle: CSSProperties = { border: 'none', background: 'transparent', color: 'var(--muted-text)', cursor: 'pointer', padding: 6, borderRadius: 6, display: 'flex' };
const uploadStyle: CSSProperties = { height: 36, border: '1px solid var(--border)', borderRadius: 6, color: 'var(--text)', padding: '0 10px', display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer', whiteSpace: 'nowrap' };
const checkStyle: CSSProperties = { color: 'var(--text)', fontSize: '0.82rem', display: 'flex', alignItems: 'center', gap: 6 };
const errorStyle: CSSProperties = { color: 'var(--accent-red)', fontSize: '0.78rem' };
const listStyle: CSSProperties = { overflow: 'auto', display: 'flex', flexDirection: 'column', gap: 8 };
const rowStyle: CSSProperties = { border: '1px solid var(--border)', borderRadius: 6, padding: 10, display: 'flex', gap: 8, alignItems: 'center' };
const nameStyle: CSSProperties = { color: 'var(--text)', fontWeight: 650, fontSize: '0.86rem', wordBreak: 'break-word' };
const metaStyle: CSSProperties = { color: 'var(--muted-text)', fontSize: '0.76rem', marginTop: 2 };
const emptyStyle: CSSProperties = { color: 'var(--muted-text)', fontSize: '0.82rem', padding: 12 };
const statusButtonStyle = (enabled: boolean): CSSProperties => ({
  border: 'none',
  background: 'transparent',
  color: enabled ? 'var(--accent-green)' : 'var(--muted-text)',
  cursor: 'pointer',
  padding: 4,
  display: 'flex',
});
