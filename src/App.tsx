import { useMutation, useQuery } from '@tanstack/react-query'
import {
  Activity,
  BarChart3,
  ChevronDown,
  ClipboardList,
  CloudOff,
  Factory,
  LifeBuoy,
  Plus,
  RadioTower,
  RefreshCw,
  ShieldCheck,
  UserRound,
} from 'lucide-react'
import { useState } from 'react'
import {
  channelNames,
  channels,
  roles,
  type Session,
  type Stats,
  type StoreRow,
} from '../shared/service'
import { Composer, ReceiptPanel } from './BatchPanel'
import { Benchmark } from './Benchmark'
import { cache, num, read, refresh } from './client'
import { Problem, Summary } from './panels'
import { Inspect, Readings, Receipts } from './Readings'

const views = [
  { id: 'feed', name: 'Readings', icon: Activity },
  { id: 'history', name: 'Receipts', icon: ClipboardList },
  { id: 'lab', name: 'Benchmark', icon: BarChart3 },
] as const
type Screen = (typeof views)[number]['id']
type Popup = { kind: 'compose' } | { kind: 'receipt'; id: number } | { kind: 'reading'; row: StoreRow }
function Overview({ stats }: { stats: Stats }) {
  const { totals, rate } = stats
  return (
    <div className="overview">
      <section className="paper distribution">
        <div className="across">
          <h2>Ingestion totals</h2>
          <span className="mono">{num(totals.received)} rows</span>
        </div>
        <Summary totals={totals} />
      </section>
      <section className="paper budget">
        <div className="across">
          <h2>Request budget</h2>
          <LifeBuoy />
        </div>
        <div className="remaining">
          <strong>{rate.remaining}</strong>
          <span> / {rate.capacity} available</span>
        </div>
        <div className="credit" aria-hidden="true">
          <span style={{ width: `${(rate.remaining / rate.capacity) * 100}%` }} />
        </div>
        <p>Refills at {rate.perSecond} requests per second</p>
      </section>
    </div>
  )
}
function Workspace({ session }: { session: Session }) {
  const [screen, view] = useState<Screen>('feed')
  const [panel, show] = useState<Popup | null>(null)
  const info = useQuery({
    queryKey: ['stats', session.channel],
    queryFn: ({ signal }) => read<Stats>('summary', { signal }),
    refetchInterval: 5000,
  })
  const switcher = useMutation({
    mutationFn: (changes: Partial<Omit<Session, 'csrf'>>) =>
      read<Session>('session', {
        method: 'POST',
        body: JSON.stringify({ channel: session.channel, role: session.role, ...changes }),
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': session.csrf },
      }),
    onSuccess: async (next) => {
      show(null)
      cache.setQueryData(['session'], next)
      await refresh()
    },
  })
  const canWrite = session.role === 'operator'
  function open(id: number) {
    show({ kind: 'receipt', id })
  }
  function close() {
    show(null)
  }
  return (
    <>
      <a className="skip" href="#workspace">
        Skip to workspace
      </a>
      <div className="shell">
        <header>
          <span className="brand">
            <img src="/signal.svg" width={37} height={37} alt="" />
            TraceEdge
          </span>
          <nav aria-label="Workspace views">
            <span className="nav-heading">Workspace</span>
            {views.map(({ id, name, icon: Icon }) => (
              <button
                key={id}
                type="button"
                aria-current={screen === id ? 'page' : undefined}
                onClick={() => view(id)}
              >
                <Icon />
                {name}
              </button>
            ))}
          </nav>
          <div className="aside-foot">
            <b>
              <CloudOff />
              Local emulator
            </b>
            <p>Two isolated plants with synthetic telemetry.</p>
            <span>Protocol TE/1 · 32 bytes</span>
          </div>
        </header>
        <main id="workspace">
          <div className="across toolbar">
            <div className="crumb">
              <span>Workspace</span>
              <i>/</i>
              {channelNames[session.channel]}
            </div>
            <div className="tools">
              <label className="picker">
                <Factory />
                <select
                  value={session.channel}
                  disabled={switcher.isPending}
                  aria-label="Plant"
                  onChange={(e) => switcher.mutate({ channel: e.target.value as Session['channel'] })}
                >
                  {channels.map((ch) => (
                    <option key={ch} value={ch}>
                      {channelNames[ch]}
                    </option>
                  ))}
                </select>
                <ChevronDown />
              </label>
              <label className="picker">
                <UserRound />
                <select
                  value={session.role}
                  disabled={switcher.isPending}
                  aria-label="Demo role"
                  onChange={(e) => switcher.mutate({ role: e.target.value as Session['role'] })}
                >
                  {roles.map((role) => (
                    <option key={role} value={role}>
                      {role === 'auditor' ? 'Auditor' : 'Operator'}
                    </option>
                  ))}
                </select>
                <ChevronDown />
              </label>
            </div>
          </div>
          <div className="content">
            <Problem error={switcher.error || info.error} />
            {screen === 'lab' ? (
              <Benchmark />
            ) : (
              <>
                <div className="across page-title">
                  <div>
                    <div className="eyebrow">
                      <RadioTower />
                      Synthetic telemetry
                    </div>
                    <h1>{screen === 'feed' ? 'Sensor stream' : 'Delivery receipts'}</h1>
                  </div>
                  <div className="tools">
                    <button
                      type="button"
                      className="icon"
                      aria-label="Refresh stream"
                      title="Refresh stream"
                      onClick={() => refresh()}
                    >
                      <RefreshCw />
                    </button>
                    {canWrite ? (
                      <button
                        type="button"
                        className="primary"
                        disabled={switcher.isPending}
                        onClick={() => show({ kind: 'compose' })}
                      >
                        <Plus />
                        Send batch
                      </button>
                    ) : (
                      <span className="readonly">
                        <ShieldCheck />
                        Read only
                      </span>
                    )}
                  </div>
                </div>
                {info.data ? (
                  <>
                    <Overview stats={info.data} />
                    {screen === 'feed' ? (
                      <Readings
                        key={session.channel}
                        channel={session.channel}
                        inspect={(row) => show({ kind: 'reading', row })}
                      />
                    ) : (
                      <Receipts open={open} stats={info.data} />
                    )}
                  </>
                ) : (
                  info.isPending && (
                    <div className="waiting" role="status">
                      Loading stream…
                    </div>
                  )
                )}
              </>
            )}
            <footer className="across">
              <span>Local lab · Synthetic data</span>
              <span>TE/1 · 32-byte records</span>
            </footer>
          </div>
        </main>
      </div>
      {panel?.kind === 'compose' && canWrite && <Composer session={session} open={open} close={close} />}
      {panel?.kind === 'receipt' && (
        <ReceiptPanel key={panel.id} id={panel.id} open={open} session={session} close={close} />
      )}
      {panel?.kind === 'reading' && <Inspect row={panel.row} close={close} />}
    </>
  )
}
export default function App() {
  const identity = useQuery({
    queryKey: ['session'],
    queryFn: () => read<Session>('session'),
    staleTime: Infinity,
  })
  return identity.data ? (
    <Workspace session={identity.data} />
  ) : (
    <main className="waiting">
      <h1>TraceEdge</h1>
      {identity.error ? (
        <>
          <Problem error={identity.error} />
          <button type="button" className="primary mt-4" onClick={() => identity.refetch()}>
            Retry
          </button>
        </>
      ) : (
        <p role="status">Opening the local workspace…</p>
      )}
    </main>
  )
}
