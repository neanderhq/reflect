"use client";

import { useId, useRef, useState } from "react";
import { FileText, Upload, X } from "lucide-react";
import { Button } from "./ui/button";

const fileSize = (size: number) => size < 1000 ? `${size} bytes` : size < 1000000 ? `${Math.round(size / 1000)} KB` : `${Number((size / 1000000).toFixed(1))} MB`;

/** One CSV file: a button, a place to drop it, then its name with a way to take it back. */
export function CsvField({ label, name, required, disabled, onFile }: { label: string; name?: string; required?: boolean; disabled?: boolean; onFile?: (file: File | null) => void }) {
  const id = useId(), input = useRef<HTMLInputElement>(null), area = useRef<HTMLDivElement>(null);
  const [file, setFile] = useState<File | null>(null), [over, setOver] = useState(false), [wrong, setWrong] = useState("");
  /** Puts a file in the field the way choosing one does, so the form hears about it. */
  function put(next?: File) {
    if (!input.current || disabled) return;
    const list = new DataTransfer();
    if (next) list.items.add(next);
    input.current.files = list.files;
    input.current.dispatchEvent(new Event("change", { bubbles: true }));
  }
  return <div className="grid min-w-0 gap-2 text-sm"><span id={id} className="font-medium">{label}</span>
    <div ref={area} role="group" aria-labelledby={id} data-file-field=""
      className={`relative min-w-0 rounded-lg border transition-colors duration-150 ${file ? "bg-card" : "border-dashed"} ${over ? "border-primary bg-(--nav-active)" : ""}`}
      onDragOver={event => { if (event.dataTransfer.types.includes("Files")) { event.preventDefault(); setOver(true); } }}
      onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false); }}
      onDrop={event => { event.preventDefault(); setOver(false); if (event.dataTransfer.files[0]) put(event.dataTransfer.files[0]); }}>
      <input ref={input} type="file" name={name} accept=".csv,text/csv" required={required} disabled={disabled} aria-label={label} tabIndex={-1} className="sr-only"
        onInvalid={event => { event.preventDefault(); setWrong("Choose a CSV file."); if (event.currentTarget.form?.querySelector(":invalid") === event.currentTarget) area.current?.querySelector("button")?.focus(); }}
        onChange={event => {
          const next = event.target.files?.[0] ?? null, refused = next && !/\.csv$/i.test(next.name) && next.type !== "text/csv";
          if (refused) event.target.value = "";
          setWrong(refused ? `${next.name} is not a CSV file.` : ""); setFile(refused ? null : next); onFile?.(refused ? null : next);
        }} />
      {file ? <div className="flex items-center gap-3 p-3"><FileText aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
        <span className="min-w-0 flex-1 [overflow-wrap:anywhere]"><span className="block font-medium">{file.name}</span><span className="block text-xs text-muted-foreground">{fileSize(file.size)}</span></span>
        <Button type="button" variant="ghost" size="icon" aria-label={`Remove ${file.name}`} disabled={disabled} onClick={() => { put(); requestAnimationFrame(() => area.current?.querySelector("button")?.focus()); }}><X aria-hidden="true" /></Button></div>
        : <div className="flex flex-wrap items-center gap-x-3 gap-y-2 p-3"><Button type="button" variant="outline" disabled={disabled} aria-describedby={id} onClick={() => input.current?.click()}><Upload aria-hidden="true" />Choose a file</Button>
          <span className="text-muted-foreground max-md:hidden">or drop it here</span></div>}
    </div>
    {wrong && <p role="alert" className="text-destructive [overflow-wrap:anywhere]">{wrong}</p>}
  </div>;
}
