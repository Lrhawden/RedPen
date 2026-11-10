import { useState } from "react";
import { X } from "lucide-react";
import { Input } from "@/components/ui/input";

export function ChipList({ items, onChange, placeholder, tone = "default" }: { items: string[]; onChange: (v: string[]) => void; placeholder: string; tone?: "default" | "reject" | "keyword" }) {
  const [draft, setDraft] = useState("");
  const cls = tone === "reject" ? "bg-mark-soft text-foreground" : tone === "keyword" ? "bg-accent text-accent-foreground" : "bg-secondary text-secondary-foreground";
  function add() {
    const v = draft.trim();
    if (v && !items.some((i) => i.toLowerCase() === v.toLowerCase())) onChange([...items, v]);
    setDraft("");
  }
  return (
    <div className="grid gap-2">
      <ul className={tone === "keyword" ? "flex flex-wrap gap-1.5" : "grid gap-1.5"}>
        {items.map((it, i) => (
          <li key={`${it}-${i}`} className={`flex items-start gap-2 rounded-md px-2.5 py-1 text-sm ${cls}`}>
            <span className="flex-1">{it}</span>
            <button type="button" aria-label={`Remove ${it}`} className="mt-0.5 opacity-60 hover:opacity-100" onClick={() => onChange(items.filter((_, j) => j !== i))}><X className="h-3.5 w-3.5" /></button>
          </li>
        ))}
      </ul>
      <Input value={draft} placeholder={placeholder} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(); } }} onBlur={add} className="h-8 text-sm" />
    </div>
  );
}
