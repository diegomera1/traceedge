import { AlertTriangle, ArrowDown, ArrowUp, Check, ChevronLeft, ChevronRight, X } from 'lucide-react'
import { type ReactNode, useId, useLayoutEffect, useRef } from 'react'
import { type Condition, names } from '../shared/protocol'
import type { Totals } from '../shared/service'
import { num } from './client'

export function Problem({ error }: { error: unknown }) {
  if (!error) return null
  return (
    <p role="alert" className="problem">
      <AlertTriangle />
      {error instanceof Error ? error.message : 'Unexpected error'}
    </p>
  )
}

export function ConditionTag({ status }: { status: Condition }) {
  const Icon = status === 'above' ? ArrowUp : status === 'below' ? ArrowDown : Check
  return (
    <span className={`tag ${status}`}>
      <Icon />
      {names[status]}
    </span>
  )
}
export function Summary({ totals, preview = false }: { totals: Totals; preview?: boolean }) {
  const groups = preview
    ? (['valid', 'rejected'] as const)
    : (['accepted', 'duplicates', 'conflicts', 'rejected'] as const)
  return (
    <div className="summary">
      <div className="segments" aria-hidden="true">
        {groups.map((key) => (
          <i
            key={key}
            className={key}
            style={{ flexGrow: key === 'valid' ? totals.received - totals.rejected : totals[key] }}
          />
        ))}
      </div>
      <dl className={`outcounts ${preview ? 'pair' : ''}`}>
        {groups.map((key) => (
          <div key={key}>
            <dt>
              <i className={key} />
              {key}
            </dt>
            <dd>{num(key === 'valid' ? totals.received - totals.rejected : totals[key])}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}

export function Dialog({
  name,
  children,
  close,
  small,
}: {
  name: string
  children: ReactNode
  close: () => void
  small?: boolean
}) {
  const d = useRef<HTMLDialogElement>(null)
  const id = useId()
  useLayoutEffect(() => {
    const dialog = d.current
    dialog?.showModal()
    return () => dialog?.close()
  }, [])
  return (
    <dialog
      ref={d}
      aria-labelledby={id}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      className={small ? 'small' : ''}
    >
      <div className="across dialog-top">
        <h2 id={id}>{name}</h2>
        <button type="button" className="icon" onClick={close} aria-label="Close panel">
          <X />
        </button>
      </div>
      {children}
    </dialog>
  )
}

export function Pager({
  cursors,
  next,
  change,
}: {
  cursors: number[]
  next: number | null
  change: (v: number[]) => void
}) {
  if (!next && !cursors.length) return null
  return (
    <div className="across pager">
      <button
        type="button"
        className="secondary"
        disabled={!cursors.length}
        onClick={() => change(cursors.slice(0, -1))}
      >
        <ChevronLeft />
        Newer
      </button>
      <span>Page {cursors.length + 1}</span>
      <button
        type="button"
        className="secondary"
        disabled={!next}
        onClick={() => {
          if (next) change([...cursors, next])
        }}
      >
        Older
        <ChevronRight />
      </button>
    </div>
  )
}
