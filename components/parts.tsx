'use client';

// The parts the review pages share: fields, filters, lists and the two ways to open a form.
import { DropdownMenu } from 'radix-ui';
import { createContext, useContext, useId, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Ellipsis, Search } from 'lucide-react';
import { RecordDrawer } from '../app/house/record-drawer';
import { DrawerBody, modalClass, ModalHead } from './modal-parts';
import { Button } from './ui/button';
import { Dialog, DialogContent } from './ui/dialog';
import { Input } from './ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from './ui/table';

export type Option = readonly [value: string, label: string];
const Panels = createContext<{ slot: HTMLElement | null; close: () => void; changed: () => void; saving: (busy: boolean) => void }>({ slot: null, close: () => {}, changed: () => {}, saving: () => {} });
/** What a form tells the window or drawer around it. */
export const usePanel = () => useContext(Panels);

/** One choice from a list, with its label above. The form receives the chosen value under `name`. */
export function Choice({ label, name, options, value, initial = '', placeholder = 'Select', onChange, disabled, required, help, hidden, id: given, invalid }: {
  label: string; name?: string; options: readonly Option[]; value?: string; initial?: string; placeholder?: string
  onChange?: (value: string) => void; disabled?: boolean; required?: boolean; help?: ReactNode; /** The label is read out but not shown. */ hidden?: boolean; id?: string
  /** The id of the message that says what is wrong. */ invalid?: string
}) {
  const own_ = useId(), id = given ?? own_, { changed } = usePanel();
  const [own, setOwn] = useState(initial);
  const current = value ?? own, hasEmpty = options.some(([key]) => !key);
  return <div className="grid min-w-0 gap-2 text-sm">
    <label className={hidden ? 'sr-only' : 'font-medium'} htmlFor={id}>{label}</label>
    <Select disabled={disabled} required={required} value={current || (hasEmpty ? 'none' : '')} onValueChange={next => {
      const picked = next === 'none' ? '' : next;
      setOwn(picked); changed(); onChange?.(picked);
    }}>
      <SelectTrigger className="w-full" id={id} aria-required={required} aria-invalid={invalid ? true : undefined} aria-describedby={invalid ?? (help ? id + '-help' : undefined)}><SelectValue placeholder={placeholder} /></SelectTrigger>
      <SelectContent position="popper">{options.map(([key, text]) => <SelectItem key={key} value={key || 'none'}>{text}</SelectItem>)}</SelectContent>
    </Select>
    {name && <input type="hidden" name={name} value={current} />}
    {help && <p id={id + '-help'} className="text-xs text-muted-foreground">{help}</p>}
  </div>;
}

export function Field({ label, help, ...props }: ComponentProps<typeof Input> & { label: string; help?: ReactNode }) {
  const id = useId();
  return <div className="grid min-w-0 gap-2 text-sm"><label className="font-medium" htmlFor={id}>{label}</label>
    <Input id={id} aria-describedby={help ? id + '-help' : undefined} {...props} />
    {help && <p id={id + '-help'} className="text-xs text-muted-foreground">{help}</p>}</div>;
}

export function LongField({ label, help, ...props }: ComponentProps<'textarea'> & { label: string; help?: ReactNode }) {
  const id = useId();
  return <div className="grid min-w-0 gap-2 text-sm"><label className="font-medium" htmlFor={id}>{label}</label>
    <textarea id={id} rows={4} aria-describedby={help ? id + '-help' : undefined} className="long-field" {...props} />
    {help && <p id={id + '-help'} className="text-xs text-muted-foreground">{help}</p>}</div>;
}

/** A filter above a list. Its first option stands for everything. */
export function Filter({ label, options, value, onChange }: { label: string; options: readonly Option[]; value: string; onChange: (value: string) => void }) {
  return <Select value={value || 'none'} onValueChange={next => onChange(next === 'none' ? '' : next)}>
    <SelectTrigger aria-label={label}><SelectValue /></SelectTrigger>
    <SelectContent position="popper">{options.map(([key, text]) => <SelectItem key={key} value={key || 'none'}>{text}</SelectItem>)}</SelectContent>
  </Select>;
}

export function ListSearch({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return <div data-list-search="" role="search"><Search aria-hidden="true" />
    <Input type="search" aria-label={label} placeholder={label} maxLength={200} value={value} onChange={event => onChange(event.target.value)} /></div>;
}

export type Column<T> = { head: ReactNode; cell: (row: T) => ReactNode; /** Hidden below this width. */ from?: 'sm' | 'lg' };
const width = { sm: 'hidden sm:table-cell', lg: 'hidden lg:table-cell' };

/** A list of records. The whole row opens one: a page through `href`, or a drawer through `open`. */
export function Records<T extends { id: string }>({ label, rows, columns, href, open, pick, empty }: {
  label: string; rows: readonly T[]; columns: Column<T>[]; href?: (row: T) => string; open?: (row: T) => void
  pick?: { chosen: string[]; toggle: (id: string, on: boolean) => void; label: (row: T) => string }; empty: ReactNode
}) {
  return <div data-table-frame="" role="region" aria-label={label} className="min-w-0 overflow-auto">
    {rows.length > 0 && <Table aria-label={label}>
      <TableHeader><TableRow>{pick && <TableHead className="w-10"><span className="sr-only">Select</span></TableHead>}
        {columns.map((column, index) => <TableHead key={index} className={column.from && width[column.from]}>{column.head}</TableHead>)}</TableRow></TableHeader>
      <TableBody>{rows.map(row => <TableRow key={row.id} data-record-row={open || href ? '' : undefined} className={open ? 'cursor-pointer' : undefined}
        onClick={open && (event => {
          // A control inside the row does its own job.
          if ((event.target as Element).closest('a, input, label, [role="menuitem"], button:not([data-opens])')) return;
          event.currentTarget.querySelector<HTMLButtonElement>('button[data-opens]')?.focus(); open(row); })}>
        {pick && <TableCell className="w-10"><label className="rowSelect"><input type="checkbox" aria-label={pick.label(row)} checked={pick.chosen.includes(row.id)}
          onChange={event => pick.toggle(row.id, event.target.checked)} /></label></TableCell>}
        {columns.map((column, index) => <TableCell key={index} className={column.from && width[column.from]}>
          {index > 0 ? column.cell(row) : href ? <a className="list-row" href={href(row)}>{column.cell(row)}</a>
            : open ? <button type="button" data-opens="" data-slot="member-trigger" aria-haspopup="dialog" className="list-row">{column.cell(row)}</button> : <div className="list-row">{column.cell(row)}</div>}
        </TableCell>)}
      </TableRow>)}</TableBody>
    </Table>}
    {!rows.length && <div role="status" className="grid gap-1 p-8 text-center text-sm text-muted-foreground">{empty}</div>}
  </div>;
}

export const count = (total: number, one: string, many = one + 's') => `${total} ${total === 1 ? one : many}`;

export function MoreMenu({ label = 'More actions', text, items }: { label?: string; /** Shown on the button in place of the dots. */ text?: string; items: { label: string; run?: () => void; href?: string }[] }) {
  const row = 'flex cursor-default items-center rounded-sm px-2 py-1.5 text-sm text-foreground no-underline outline-none focus:bg-accent';
  const chosen = useRef<(() => void) | undefined>(undefined);
  return <DropdownMenu.Root modal={false}>
    <DropdownMenu.Trigger asChild>{text ? <Button type="button" variant="outline">{text}</Button> : <Button type="button" variant="outline" size="icon" aria-label={label}><Ellipsis strokeWidth={3} /></Button>}</DropdownMenu.Trigger>
    <DropdownMenu.Portal><DropdownMenu.Content align="end" sideOffset={4} onCloseAutoFocus={() => { const run = chosen.current; chosen.current = undefined; if (run) window.setTimeout(run, 0); }} data-motion="popup" className="z-50 min-w-40 rounded-md border border-solid border-border bg-popover p-1 text-popover-foreground shadow-md">
      {items.map(item => item.href
        ? <DropdownMenu.Item key={item.label} asChild><a data-slot="button" className={row} href={item.href}>{item.label}</a></DropdownMenu.Item>
        : <DropdownMenu.Item key={item.label} className={row} onSelect={() => { chosen.current = item.run; }}>{item.label}</DropdownMenu.Item>)}
    </DropdownMenu.Content></DropdownMenu.Portal>
  </DropdownMenu.Root>;
}


/** The buttons of a form, in the bar at the bottom of its window or drawer. */
export function PanelFooter({ children, cancel = true, busy }: { children: ReactNode; cancel?: boolean; busy?: boolean }) {
  const { slot, close } = usePanel();
  return slot ? createPortal(<>{cancel && <Button type="button" variant="outline" disabled={busy} onClick={close}>Cancel</Button>}{children}</>, slot) : null;
}

/** A form over the page: a small window for a few fields, otherwise a drawer, which asks before typed text is lost. */
export function Panel({ open, close, title, description, drawer, wide, keep, children }: {
  open: boolean; close: () => void; title: string; description?: string; drawer?: boolean; wide?: boolean
  /** Nothing typed here can be lost, so closing asks nothing. */
  keep?: boolean; children: ReactNode
}) {
  const [slot, setSlot] = useState<HTMLElement | null>(null), [dirty, setDirty] = useState(false), [busy, setBusy] = useState(false);
  // The window finishes its way out before it is taken off the page.
  const [leaving, setLeaving] = useState(false);
  const leave = drawer ? close : () => setLeaving(true);
  const fields = <Panels.Provider value={{ slot, close: leave, changed: () => setDirty(true), saving: setBusy }}>
    <div className="grid gap-5" onChange={() => setDirty(true)}>{drawer && description && <p className="text-sm text-muted-foreground">{description}</p>}{children}</div>
  </Panels.Provider>;
  if (drawer) return <RecordDrawer open={open} close={close} title={title} wide={wide} saving={busy} unsaved={dirty && !keep && open}
    footer={<div ref={setSlot} data-panel-actions="" />}>{fields}</RecordDrawer>;
  return <Dialog open={open && !leaving} onOpenChange={next => { if (!next && !busy) leave(); }}>
    <DialogContent onCloseAutoFocus={() => { if (leaving) close(); }} className={modalClass} {...(description ? {} : { 'aria-describedby': undefined })}>
      <ModalHead title={title} description={description} /><DrawerBody>{fields}</DrawerBody>
      <div ref={setSlot} className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t px-6 py-3 empty:hidden" />
    </DialogContent>
  </Dialog>;
}

/** One page of a long list. Nothing shows while everything fits on one. */
export const pageSize = 10;
export function Pager({ length, page, setPage }: { length: number; page: number; setPage: (page: number) => void }) {
  return length > pageSize ? <nav className="list-pager" aria-label="Pages"><span>{page * pageSize + 1}–{Math.min((page + 1) * pageSize, length)} of {length}</span>
    <Button variant="outline" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</Button><Button variant="outline" disabled={(page + 1) * pageSize >= length} onClick={() => setPage(page + 1)}>Next</Button></nav> : null;
}

/** What is known about a record, a name and its value per line. */
export function Facts({ rows }: { rows: (readonly [string, ReactNode])[] }) {
  return <dl className="facts">{rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>;
}
