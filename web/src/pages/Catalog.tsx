import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import type { FormEvent } from 'react';
import type { Equipment } from '../../../shared/types.ts';
import { CATEGORIES, label } from '../../../shared/domain.ts';
import { request } from '../api';
import { useAuth } from '../auth';
import { useSettings } from '../hooks';
import { Badge, Empty, ErrorNotice, Loading, PageHeading, Pager } from '../components/ui';

export function Catalog() {
  const [search, setSearch] = useSearchParams();
  const auth = useAuth();
  const settings = useSettings();
  const page = Number(search.get('page') || 1);
  const query = useQuery({
    queryKey: ['equipment', 'list', search.toString()],
    queryFn: ({ signal }) =>
      request<{ items: Equipment[]; hasMore: boolean }>(`/equipment?${search}`, { signal }),
  });
  function filter(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const next = new URLSearchParams();
    for (const key of ['q', 'category', 'start', 'end', 'retired']) {
      const value = String(form.get(key) || '').trim();
      if (value) next.set(key, value);
    }
    setSearch(next);
  }
  return (
    <>
      <PageHeading eyebrow="Club inventory" title="Equipment">
        {auth.user?.role === 'staff' && (
          <Link className="button primary" to="/staff/equipment/new">
            Add equipment
          </Link>
        )}
      </PageHeading>
      <p className="page-description">
        Reserve a specific item for up to 7 calendar days. Pickup and return dates are included.
      </p>
      <form className="filter-bar" onSubmit={filter} key={search.toString()}>
        <label className="search-field">
          Search
          <input
            name="q"
            placeholder="Name or asset tag"
            maxLength={100}
            defaultValue={search.get('q') || ''}
          />
        </label>
        <label>
          Category
          <select name="category" defaultValue={search.get('category') || ''}>
            <option value="">All categories</option>
            {CATEGORIES.map((value) => (
              <option key={value} value={value}>
                {label(value)}
              </option>
            ))}
          </select>
        </label>
        <label>
          Pickup
          <input
            type="date"
            name="start"
            min={settings.data?.today}
            defaultValue={search.get('start') || ''}
          />
        </label>
        <label>
          Return
          <input
            type="date"
            name="end"
            min={settings.data?.today}
            defaultValue={search.get('end') || ''}
          />
        </label>
        <div className="filter-actions">
          <button className="primary">Search</button>
          <button type="button" onClick={() => setSearch({})}>
            Clear
          </button>
        </div>
        {auth.user?.role === 'staff' && (
          <label className="check-label">
            <input
              name="retired"
              type="checkbox"
              value="true"
              defaultChecked={search.get('retired') === 'true'}
            />
            Include retired items
          </label>
        )}
      </form>
      <ErrorNotice error={query.error} retry={() => void query.refetch()} />
      {query.isPending && <Loading />}
      {query.data && (
        <>
          <div className="results-heading">
            <span>{query.data.items.length} items on this page</span>
            {search.get('start') && <span>Available for selected dates</span>}
          </div>
          {!query.data.items.length ? (
            <Empty title="No equipment matches your search">
              <p>Try another category or different dates.</p>
            </Empty>
          ) : (
            <div className="equipment-grid">
              {query.data.items.map((item, index) => (
                <article className="equipment-card" key={item.id}>
                  <span className="inventory-line" aria-hidden="true">
                    {String(index + 1).padStart(2, '0')}
                  </span>
                  <Link
                    to={`/equipment/${item.id}`}
                    className="equipment-visual"
                    aria-label={`View ${item.name}, ${item.asset_tag}`}
                  >
                    {item.cover_photo_id ? (
                      <img
                        src={`/api/photos/${item.cover_photo_id}`}
                        alt={item.name}
                        loading="lazy"
                      />
                    ) : (
                      <div className={`category-block category-${item.category}`}>
                        <span>{label(item.category)}</span>
                        <strong>{item.asset_tag}</strong>
                      </div>
                    )}
                  </Link>
                  <div className="card-content">
                    <div className="card-meta">
                      <span className="asset-tag">{item.asset_tag}</span>
                      <span>{label(item.category)}</span>
                    </div>
                    <h2>
                      <Link to={`/equipment/${item.id}`}>{item.name}</Link>
                    </h2>
                    <p className="card-location">Pickup: {item.location}</p>
                  </div>
                  <div className="card-status">
                    <Badge value={item.condition} />
                    <p className="card-note">
                      {item.overdue
                        ? 'Return overdue. Reservations are paused.'
                        : item.open_issues
                          ? 'Condition report needs staff review.'
                          : item.checked_out
                            ? 'Checked out. See upcoming availability.'
                            : 'View details and available dates.'}
                    </p>
                    <Link className="card-link" to={`/equipment/${item.id}`}>
                      Open record
                    </Link>
                  </div>
                </article>
              ))}
            </div>
          )}
          <Pager
            page={page}
            hasMore={query.data.hasMore}
            onChange={(value) => {
              const next = new URLSearchParams(search);
              next.set('page', String(value));
              setSearch(next);
            }}
          />
        </>
      )}
    </>
  );
}
