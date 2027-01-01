"use client"

import { useEffect, useRef, useSyncExternalStore, type ReactNode } from "react"
import { Dialog } from "radix-ui"

const wide = "(min-width: 901px)"
const watchWidth = (listener: () => void) => {
  const query = matchMedia(wide)
  query.addEventListener("change", listener)
  return () => query.removeEventListener("change", listener)
}

// What answers to a press by itself, so the press must not also move through the history.
const answers = (target: Element) =>
  !!target.closest('a, button, input, select, textarea, label, summary, [role="button"], [role="option"], [tabindex="0"], [draggable="true"]') || getComputedStyle(target).cursor === "pointer"

/** The panel for what people only glance at, beside the navigation where its entry is. Nothing is dimmed, and a press outside
 *  closes it and still does what it was meant for. Up to 900 px, where the navigation is a drawer, it covers the screen.
 *  Copy unchanged. Its head needs a Dialog.Title and a close button.
 *  `close(true)`: something else was pressed. Take the panel out of the address with replaceState then. `history.back()`
 *  can arrive after a pressed link and undo it. `close()`: go back when the panel added its own entry to the history. */
export function NoticesPanel({ open, close, children }: { open: boolean; close: (elsewhere?: boolean) => void; children: ReactNode }) {
  const beside = useSyncExternalStore(watchWidth, () => matchMedia(wide).matches, () => true)
  const opener = useRef<HTMLElement | null>(null)
  const closing = useRef(close)
  useEffect(() => { closing.current = close })
  // Closed when the press starts. The dialog itself would tell only after the click, and closing then undoes a pressed link.
  useEffect(() => {
    if (!open || !beside) return
    const press = (event: PointerEvent) => {
      const target = event.target as Element
      // A window or menu on top lies outside the shell. The entry closes the panel itself, and folding takes it along.
      if (!target.closest("[data-app-shell]") || target.closest('[data-app-sidebar] :is([data-ui="destination"][aria-expanded="true"], [data-ui="rail-toggle"])')) return
      closing.current(answers(target))
    }
    document.addEventListener("pointerdown", press, true)
    return () => document.removeEventListener("pointerdown", press, true)
  }, [open, beside])
  return (
    <Dialog.Root open={open} modal={!beside} onOpenChange={next => { if (!next) close() }}>
      <Dialog.Portal>
        <Dialog.Content data-notices="" data-motion="beside" aria-describedby={undefined} tabIndex={-1}
          onOpenAutoFocus={event => {
            event.preventDefault()
            opener.current = document.activeElement as HTMLElement | null
            ;(event.currentTarget as HTMLElement).focus({ preventScroll: true })
          }}
          onCloseAutoFocus={event => {
            event.preventDefault()
            // Whoever pressed something else is there already. On a phone the entry has gone with the menu.
            if (document.activeElement && document.activeElement !== document.body) return
            const back = opener.current?.isConnected ? opener.current : document.querySelector<HTMLElement>('[data-ui="menu-button"]')
            back?.focus({ preventScroll: true })
          }}
          onInteractOutside={event => event.preventDefault()}>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
