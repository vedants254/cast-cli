import { useEffect, useState } from 'react';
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
    <div className="settings-overlay">
      <div className="settings-panel">
        <header className="settings-header">
          <div>
            <h2 className="settings-title">Skills</h2>
            <p className="settings-subtitle">Upload markdown instructions and enable them for future agent runs.</p>
          </div>
          <button className="icon-button" title="Close" onClick={onClose}><X size={18} /></button>
        </header>

        <div className="settings-form-grid">
          <input
            placeholder="Skill name"
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            className="field-input"
          />
          <input
            placeholder="When to use"
            value={form.description}
            onChange={(e) => setForm({ ...form, description: e.target.value })}
            className="field-input"
          />
          <label className="secondary-button" style={{ whiteSpace: 'nowrap' }}>
            <UploadSimple size={16} /> Upload .md
            <input type="file" accept=".md,text/markdown,text/plain" onChange={(e) => loadFile(e.target.files?.[0] || null)} style={{ display: 'none' }} />
          </label>
        </div>
        <textarea
          placeholder="Paste SKILL.md content"
          value={form.body}
          onChange={(e) => setForm({ ...form, body: e.target.value })}
          className="field-textarea"
          style={{ minHeight: 190, resize: 'vertical', fontFamily: '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Monaco, monospace', fontSize: '0.82rem', lineHeight: 1.5 }}
        />
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'center' }}>
          <label style={{ color: 'var(--text)', fontSize: '0.82rem', display: 'flex', alignItems: 'center', gap: 7 }}>
            <input type="checkbox" checked={form.enabled} onChange={(e) => setForm({ ...form, enabled: e.target.checked })} />
            Enabled
          </label>
          <button onClick={save} disabled={loading} className="primary-button">
            <Plus size={16} /> {form.id ? 'Update skill' : 'Add skill'}
          </button>
        </div>
        {error && <div className="error-text">{error}</div>}

        <div className="settings-list">
          {items.map((item) => (
            <div key={item.id} className="settings-row">
              <button title={item.enabled ? 'Disable' : 'Enable'} onClick={() => toggle(item).catch(() => setError('Toggle failed.'))} className="icon-button" style={{ color: item.enabled ? 'var(--accent-green)' : 'var(--muted-text)' }}>
                <CheckCircle size={18} />
              </button>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="settings-name">{item.name}</div>
                <div className="settings-meta">{item.description || 'No description provided.'}</div>
              </div>
              <button className="icon-button" title="Edit" onClick={() => setForm({ id: item.id, name: item.name, description: item.description, body: item.body, enabled: item.enabled })}>
                <PencilSimple size={16} />
              </button>
              <button className="icon-button" title="Delete" onClick={() => remove(item.id).catch(() => setError('Delete failed.'))}>
                <Trash size={16} />
              </button>
            </div>
          ))}
          {items.length === 0 && <div className="empty-state">No skills uploaded.</div>}
        </div>
      </div>
    </div>
  );
}
