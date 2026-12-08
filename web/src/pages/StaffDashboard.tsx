import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../auth';
import { request } from '../api';
import { DisplayDate, Empty, ErrorNotice, Loading, PageHeading } from '../components/ui';

type Summary = {
  pickups_today: number;
  checked_out: number;
  overdue: number;
  missed_pickups: number;
  maintenance: number;
  open_issues: number;
  today: string;
  usage: { id: string; name: string; asset_tag: string; loans: number }[];
};
export function StaffDashboard() {
  const auth = useAuth();
  const allowed = auth.user?.role === 'staff';
  const query = useQuery({
    queryKey: ['summary'],
    enabled: allowed,
    queryFn: ({ signal }) => request<Summary>('/staff/summary', { signal }),
  });
  if (!allowed) return <Empty title="Staff access is required" />;
  const summary = query.data;
  return (
    <>
      <PageHeading eyebrow="Daily operations" title="Staff desk">
        <Link to="/staff/bookings" className="button primary">
          All reservations
        </Link>
      </PageHeading>
      <ErrorNotice error={query.error} retry={() => void query.refetch()} />
      {query.isPending && <Loading />}
      {summary && (
        <>
          <section className="operations-board" aria-labelledby="desk-summary-title">
            <header className="operations-board-header">
              <div>
                <p className="eyebrow">Opening sheet</p>
                <h2 id="desk-summary-title">
                  <DisplayDate value={summary.today} />
                </h2>
              </div>
              <span>Live desk counts</span>
            </header>
            <div className="operations-board-body">
              <div className="desk-queue">
                <Link
                  to={`/staff/bookings?date=${summary.today}&status=reserved`}
                  className="desk-row"
                >
                  <span className="desk-row-number">01</span>
                  <span>
                    Pickups today<small>Reserved items due for collection</small>
                  </span>
                  <strong>{summary.pickups_today}</strong>
                </Link>
                <Link to="/staff/bookings?status=checked_out" className="desk-row">
                  <span className="desk-row-number">02</span>
                  <span>
                    Checked out<small>Items currently with members</small>
                  </span>
                  <strong>{summary.checked_out}</strong>
                </Link>
                <Link to="/staff/bookings?overdue=true" className="desk-row desk-row-warning">
                  <span className="desk-row-number">03</span>
                  <span>
                    Overdue loans<small>Returns that need follow-up</small>
                  </span>
                  <strong>{summary.overdue}</strong>
                </Link>
                <Link to="/staff/bookings?status=reserved" className="desk-row">
                  <span className="desk-row-number">04</span>
                  <span>
                    Missed pickup dates<small>Reservations awaiting a desk decision</small>
                  </span>
                  <strong>{summary.missed_pickups}</strong>
                </Link>
              </div>
              <aside className="inventory-watch">
                <p className="eyebrow">Inventory watch</p>
                <dl>
                  <div>
                    <dt>In maintenance</dt>
                    <dd>{summary.maintenance}</dd>
                  </div>
                  <div>
                    <dt>
                      <Link to="/issues?status=open">Open reports</Link>
                    </dt>
                    <dd>{summary.open_issues}</dd>
                  </div>
                </dl>
                <p>Resolve reports before marking equipment ready for another loan.</p>
              </aside>
            </div>
          </section>
          <div className="dashboard-layout">
            <section className="panel">
              <h2>Equipment use</h2>
              <p className="muted">
                Total checkouts per item, including items still on loan. Repeat borrowers count more
                than once.
              </p>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Equipment</th>
                      <th>Loans</th>
                    </tr>
                  </thead>
                  <tbody>
                    {summary.usage.map((item) => (
                      <tr key={item.id}>
                        <td>
                          <Link to={`/equipment/${item.id}`}>{item.name}</Link>
                          <span className="table-sub">{item.asset_tag}</span>
                        </td>
                        <td>{item.loans}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
            <aside className="panel desk-manual">
              <p className="eyebrow">Shift notes</p>
              <h2>At the desk</h2>
              <ol>
                <li>Match the asset tag before handing over or accepting an item.</li>
                <li>Confirm the current loan is closed before the next pickup.</li>
                <li>For damage, choose Needs maintenance and record what you found.</li>
              </ol>
              <div className="button-stack">
                <Link className="button" to="/staff/equipment/new">
                  Add equipment
                </Link>
                <Link className="button" to="/issues?status=open">
                  Review condition reports
                </Link>
              </div>
            </aside>
          </div>
        </>
      )}
    </>
  );
}
