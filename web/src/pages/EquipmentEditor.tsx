import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { Equipment, EquipmentDetails } from '../../../shared/types.ts';
import { CATEGORIES, label } from '../../../shared/domain.ts';
import { useAuth } from '../auth';
import { useUnsaved } from '../hooks';
import { request, post } from '../api';
import { Empty, ErrorNotice, Loading, PageHeading } from '../components/ui';

export function EquipmentEditor() {
  const { id } = useParams();
  const auth = useAuth();
  const [revision, setRevision] = useState(0);
  const allowed = auth.user?.role === 'staff';
  const query = useQuery({
    queryKey: ['equipment', id],
    enabled: !!id && allowed,
    queryFn: ({ signal }) => request<EquipmentDetails>(`/equipment/${id}`, { signal }),
  });
  if (!allowed) return <Empty title="Staff access is required" />;
  if (id && !query.data) return query.isPending ? <Loading /> : <ErrorNotice error={query.error} retry={() => void query.refetch()} />;
  async function reload() {
    if (!window.confirm('Discard this form and load the latest equipment details?')) return;
    const result = await query.refetch();
    if (result.data && !result.error) setRevision((value) => value + 1);
  }
  return (
    <>
      <Link className="back-link" to={id ? `/equipment/${id}` : '/'}>Back to equipment</Link>
      <PageHeading eyebrow="Inventory" title={id ? 'Edit equipment' : 'Add equipment'} />
      <ErrorNotice error={query.error} />
      <EquipmentForm
        key={`${id || 'new'}-${revision}`}
        initial={query.data?.equipment}
        reload={reload}
      />
    </>
  );
}

function EquipmentForm({ initial, reload }: { initial?: Equipment; reload: () => Promise<void> }) {
  const navigate = useNavigate();
  const client = useQueryClient();
  // Keep the version that supplied these values until the form is reloaded.
  const [expectedVersion] = useState(initial?.version);
  const [values, setValues] = useState({
    assetTag: initial?.asset_tag || '',
    name: initial?.name || '',
    category: initial?.category || 'camera',
    description: initial?.description || '',
    location: initial?.location || 'Media room, front desk',
    condition: initial?.condition || 'ready',
    conditionNotes: initial?.condition_notes || '',
  });
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState<unknown>(null);
  useUnsaved(dirty && !busy);
  function update(key: keyof typeof values, value: string) {
    setValues((old) => ({ ...old, [key]: value }));
    setDirty(true);
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const result = initial
        ? await request<{ id: string }>(
          `/equipment/${initial.id}`,
          { method: 'PATCH', body: JSON.stringify({ ...values, expectedVersion }) }
        )
        : await post<{ id: string }>('/equipment', values);
      setDirty(false);
      await client.invalidateQueries({ queryKey: ['equipment'] });
      await client.invalidateQueries({ queryKey: ['summary'] });
      navigate(`/equipment/${result.id}`);
    } catch (cause) {
      setError(cause);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="panel editor-panel" onSubmit={save}>
      <fieldset disabled={busy}>
        <div className="form-columns">
          <label>
            Asset tag
            <input
              required
              maxLength={30}
              pattern="[A-Z0-9][A-Z0-9-]*"
              value={values.assetTag}
              onChange={(e) => update('assetTag', e.target.value.toUpperCase())}
              placeholder="CAM-05"
            />
          </label>
          <label>
            Category
            <select value={values.category} onChange={(e) => update('category', e.target.value)}>
              {CATEGORIES.map((category) => (
                <option key={category} value={category}>{label(category)}</option>
              ))}
            </select>
          </label>
        </div>
        <label>
          Equipment name
          <input
            required
            maxLength={100}
            value={values.name}
            onChange={(e) => update('name', e.target.value)}
          />
        </label>
        <label>
          Description
          <textarea
            rows={4}
            maxLength={2000}
            value={values.description}
            onChange={(e) => update('description', e.target.value)}
          />
        </label>
        <label>
          Pickup location
          <input
            required
            maxLength={120}
            value={values.location}
            onChange={(e) => update('location', e.target.value)}
          />
        </label>
        <label>
          Condition
          <select value={values.condition} onChange={(e) => update('condition', e.target.value)}>
            <option value="ready">Ready</option>
            <option value="maintenance">Maintenance</option>
            <option value="retired">Retired</option>
          </select>
        </label>
        <label>
          Condition notes
          <textarea
            rows={3}
            maxLength={1000}
            required={values.condition !== 'ready'}
            value={values.conditionNotes}
            onChange={(e) => update('conditionNotes', e.target.value)}
          />
        </label>
        <p className="muted">Maintenance blocks new reservations and checkout, but keeps existing bookings. Before retiring an item, close its open loan and cancel any current or future reservations.</p>
        <ErrorNotice error={error} retry={initial ? () => void reload() : undefined} />
        <button className="primary" type="submit">
          {busy ? 'Saving...' : initial ? 'Save changes' : 'Add equipment'}
        </button>
      </fieldset>
    </form>
  );
}
