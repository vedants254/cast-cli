import { useEffect, useState, type CSSProperties } from 'react';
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
    <div style={shellStyle}>
      <div style={panelStyle}>
        <header style={headerStyle}>
          <div>
            <h2 style={titleStyle}>Secrets</h2>
          </div>
          <button title="Close" onClick={onClose} style={iconButtonStyle}><X size={18} /></button>
        </header>

        <div style={formStyle}>
          <input
            placeholder="OPENROUTER_API_KEY"
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            style={inputStyle}
          />
          <input
            placeholder={form.id ? 'Leave blank to keep current value' : 'Secret value'}
            type="password"
            value={form.value}
            onChange={(e) => setForm({ ...form, value: e.target.value })}
            style={inputStyle}
          />
          <button onClick={save} disabled={loading} style={primaryButtonStyle}>
            <Plus size={16} /> {form.id ? 'Update' : 'Add'}
          </button>
        </div>
        {error && <div style={errorStyle}>{error}</div>}

        <div style={listStyle}>
          {items.map((item) => (
            <div key={item.id} style={rowStyle}>
              <div style={{ minWidth: 0 }}>
                <div style={nameStyle}>{item.name}</div>
                <div style={metaStyle}>{item.masked_value}</div>
              </div>
              <div style={{ display: 'flex', gap: 6 }}>
                <button title="Edit" style={iconButtonStyle} onClick={() => setForm({ id: item.id, name: item.name, value: '' })}>
                  <PencilSimple size={16} />
                </button>
                <button title="Delete" style={iconButtonStyle} onClick={() => remove(item.id).catch(() => setError('Delete failed.'))}>
                  <Trash size={16} />
                </button>
              </div>
            </div>
          ))}
          {items.length === 0 && <div style={emptyStyle}>No secrets saved.</div>}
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
  width: 'min(560px, 100vw)',
  height: '100%',
  backgroundColor: 'var(--bg)',
  borderLeft: '1px solid var(--border)',
  padding: 20,
  display: 'flex',
  flexDirection: 'column',
  gap: 16,
  boxShadow: 'var(--shadow-2)',
};

const headerStyle: CSSProperties = { display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'flex-start' };
const titleStyle: CSSProperties = { margin: 0, color: 'var(--text)', fontSize: '1.05rem', fontWeight: 700 };
const formStyle: CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 8, alignItems: 'center' };
const inputStyle: CSSProperties = { height: 36, border: '1px solid var(--border)', borderRadius: 6, backgroundColor: 'var(--surface)', color: 'var(--text)', padding: '0 10px', minWidth: 0 };
const primaryButtonStyle: CSSProperties = { height: 36, border: 'none', borderRadius: 6, backgroundColor: 'var(--accent)', color: '#fff', padding: '0 12px', display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' };
const iconButtonStyle: CSSProperties = { border: 'none', background: 'transparent', color: 'var(--muted-text)', cursor: 'pointer', padding: 6, borderRadius: 6, display: 'flex' };
const errorStyle: CSSProperties = { color: 'var(--accent-red)', fontSize: '0.78rem' };
const listStyle: CSSProperties = { overflow: 'auto', display: 'flex', flexDirection: 'column', gap: 8 };
const rowStyle: CSSProperties = { border: '1px solid var(--border)', borderRadius: 6, padding: 10, display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'center' };
const nameStyle: CSSProperties = { color: 'var(--text)', fontWeight: 650, fontSize: '0.86rem', wordBreak: 'break-word' };
const metaStyle: CSSProperties = { color: 'var(--muted-text)', fontSize: '0.76rem', marginTop: 2 };
const emptyStyle: CSSProperties = { color: 'var(--muted-text)', fontSize: '0.82rem', padding: 12 };
