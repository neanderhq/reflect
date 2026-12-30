import type { ComponentProps } from "react"

export function TableScroll(props: ComponentProps<"div">) {
  return <div data-slot="table-container" data-table-scroll="" data-table-frame="" {...props} />
}
