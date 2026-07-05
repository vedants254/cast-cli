import { useEffect, useState } from 'react';
import { Plus, Trash, PencilSimple, X } from 'phosphor-react';

import { apiFetch } from '@/utils/api';

type SecretItem = {
  id: string;
  name: string;
  masked_value: string;
  updated_at: string;
};

type Props = {
  onClose: () => void;
};

const emptyForm = { id: '', name: '', value: '' };

export default function SecretsPanel({ onClose }: Props) {
  const [items, setItems] = useState<SecretItem[]>([]);
  const [form, setForm] = useState(emptyForm);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const load = async () => {
    const res = await apiFetch('/api/secrets');
    if (res.ok) setItems(await res.json());
  };

  useEffect(() => {
    load().catch(() => setError('Could not load secrets.'));
  }, []);

  const save = async () => {
    setError('');
    if (!form.name.trim()) {
      setError('Name is required.');
      return;
    }
    if (!form.id && !form.value) {
      setError('Value is required for new secrets.');
      return;
    }
    setLoading(true);
    try {
      const body: Record<string, string> = { name: form.name.trim() };
      if (form.value) body.value = form.value;
      const res = await apiFetch(form.id ? `/api/secrets/${form.id}` : '/api/secrets', {
        method: form.id ? 'PUT' : 'POST',
        body: JSON.stringify(body),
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
    await apiFetch(`/api/secrets/${id}`, { method: 'DELETE' });
    await load();
  };

  return (
    <div className="settings-overlay">
      <div className="settings-panel" style={{ width: 'min(560px, 100vw)' }}>
        <header className="settings-header">
          <div>
            <h2 className="settings-title">Secrets</h2>
            <p className="settings-subtitle">Encrypted values are injected into new agent sessions.</p>
          </div>
          <button className="icon-button" title="Close" onClick={onClose}><X size={18} /></button>
        </header>

        <div className="settings-form-grid">
          <input
            placeholder="OPENROUTER_API_KEY"
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            className="field-input"
          />
          <input
            placeholder={form.id ? 'Leave blank to keep current value' : 'Secret value'}
            type="password"
            value={form.value}
            onChange={(e) => setForm({ ...form, value: e.target.value })}
            className="field-input"
          />
          <button onClick={save} disabled={loading} className="primary-button">
            <Plus size={16} /> {form.id ? 'Update' : 'Add'}
          </button>
        </div>
        {error && <div className="error-text">{error}</div>}

        <div className="settings-list">
          {items.map((item) => (
            <div key={item.id} className="settings-row">
              <div style={{ minWidth: 0 }}>
                <div className="settings-name">{item.name}</div>
                <div className="settings-meta">{item.masked_value}</div>
              </div>
              <div style={{ display: 'flex', gap: 6 }}>
                <button className="icon-button" title="Edit" onClick={() => setForm({ id: item.id, name: item.name, value: '' })}>
                  <PencilSimple size={16} />
                </button>
                <button className="icon-button" title="Delete" onClick={() => remove(item.id).catch(() => setError('Delete failed.'))}>
                  <Trash size={16} />
                </button>
              </div>
            </div>
          ))}
          {items.length === 0 && <div className="empty-state">No secrets saved.</div>}
        </div>
      </div>
    </div>
  );
}
