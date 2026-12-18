import { useEffect, useRef, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { SafeAreaTopScrim } from "./safe-area";
import { actionFields } from "./fields" with { type: "macro" };
import { api, type ApiResponse } from "./api";
import type { Actions } from "../../server/src/actions";

const FIELDS = actionFields<typeof Actions>();

type DashFull = ApiResponse<typeof api, "getDashboard">;
type DashItem = DashFull["items"][number];
type DashSummary = ApiResponse<typeof api, "listDashboards">["dashboards"][number];
type SignalDraft = { name: string; description: string; weight: number };

const ITEM_STATUSES = [
  { value: "watching", label: "Watching" },
  { value: "shortlisted", label: "Shortlisted" },
  { value: "contacted", label: "Contacted" },
  { value: "replied", label: "Replied" },
  { value: "done", label: "Done" },
  { value: "passed", label: "Passed" },
] as const;

const CONTACT_STATUSES = [
  { value: "not-contacted", label: "Not contacted" },
  { value: "drafted", label: "Drafted" },
  { value: "sent", label: "Sent" },
  { value: "replied", label: "Replied" },
] as const;

const CHANNELS = ["LinkedIn", "Email", "X / Twitter", "Phone", "In person", "Other"];

type Template = { itemLabel: string; keywords: string[]; signals: SignalDraft[] };

const TEMPLATES: Record<string, Template> = {
  "Job search": {
    itemLabel: "Role",
    keywords: ["content operations", "AEM", "remote", "posted in last 24 hours", "hiring now"],
    signals: [
      { name: "Keyword fit", description: "The posting names the skills and tools you actually have.", weight: 5 },
      { name: "Freshness", description: "Posted recently — inside the window where applying early still matters.", weight: 4 },
      { name: "Location fit", description: "Remote, or in a place you would genuinely move to.", weight: 4 },
      { name: "Seniority fit", description: "Level matches your experience — not a stretch, not a step down.", weight: 3 },
      { name: "Company momentum", description: "The company is growing, funded, or visibly investing in this area.", weight: 2 },
    ],
  },
  "Companies to watch": {
    itemLabel: "Company",
    keywords: ["hiring", "expansion", "new product", "funding", "leadership change"],
    signals: [
      { name: "Trigger recency", description: "Something changed recently — a launch, a hire, a funding round.", weight: 5 },
      { name: "Keyword match", description: "Their own words line up with what you are tracking.", weight: 4 },
      { name: "Size & stage fit", description: "Big enough to matter, small enough to reach.", weight: 3 },
      { name: "Contact access", description: "You can find a real person, not just an info@ inbox.", weight: 3 },
      { name: "News momentum", description: "They keep showing up — one mention is noise, three is a pattern.", weight: 2 },
    ],
  },
  "Clients & prospects": {
    itemLabel: "Prospect",
    keywords: ["RFP", "new CMO", "rebrand", "expansion", "now hiring"],
    signals: [
      { name: "Buying trigger", description: "A visible event that usually precedes spending.", weight: 5 },
      { name: "Budget signals", description: "Funding, growth, or hiring that suggests money is moving.", weight: 4 },
      { name: "Contact access", description: "A named decision-maker you can actually reach.", weight: 4 },
      { name: "Fit with my offer", description: "Their problem is the problem you solve.", weight: 3 },
      { name: "Timing", description: "The window is open now, not next year.", weight: 3 },
    ],
  },
  "Products & prices": {
    itemLabel: "Product",
    keywords: ["price drop", "in stock", "new model", "sale", "refurbished"],
    signals: [
      { name: "Price vs target", description: "How close the current price is to what you decided to pay.", weight: 5 },
      { name: "Feature fit", description: "It does the things you actually need, not the brochure list.", weight: 4 },
      { name: "Availability", description: "In stock and shippable, not a teaser listing.", weight: 4 },
      { name: "Reviews", description: "Owners, not influencers, rate it well.", weight: 3 },
      { name: "Deal urgency", description: "The price or stock situation will not last.", weight: 2 },
    ],
  },
  "Places to go": {
    itemLabel: "Place",
    keywords: ["new opening", "events", "seasonal", "hidden gem"],
    signals: [
      { name: "Worth the trip", description: "Strong enough reason to go out of your way.", weight: 5 },
      { name: "Timing", description: "Open, in season, or hosting something while you can go.", weight: 4 },
      { name: "Distance", description: "Realistically reachable from where you are.", weight: 3 },
      { name: "Reviews", description: "People like you liked it, recently.", weight: 3 },
      { name: "Novelty", description: "You have not already done this one to death.", weight: 2 },
    ],
  },
  "Learning & courses": {
    itemLabel: "Course",
    keywords: ["certificate", "hands-on projects", "beginner friendly", "new cohort"],
    signals: [
      { name: "Skill payoff", description: "It teaches the exact skill your next step needs.", weight: 5 },
      { name: "Hands-on", description: "You build real things, not just watch videos.", weight: 4 },
      { name: "Time fit", description: "The weekly load fits your actual schedule.", weight: 3 },
      { name: "Credential value", description: "Employers or clients recognise the outcome.", weight: 3 },
      { name: "Cost", description: "Worth it at this price, for you, now.", weight: 2 },
    ],
  },
  Custom: {
    itemLabel: "Item",
    keywords: [],
    signals: [
      { name: "Keyword match", description: "Its own words line up with the keywords you chose.", weight: 4 },
      { name: "Fresh signal", description: "Something about it changed recently.", weight: 3 },
    ],
  },
};

const CATEGORIES = Object.keys(TEMPLATES);

const DIG_OPTIONS = [
  { kind: "contacts", label: "Contacts", hint: "Recruiter / hiring manager, or partnerships / investment lead — tiered by best path in" },
  { kind: "offers", label: "Offers", hint: "Seller / retailer, price, condition, and a link to the listing" },
  { kind: "practicals", label: "Practicals", hint: "Stays, tours / local guides, transport, hours and tickets" },
  { kind: "provider", label: "Provider detail", hint: "Instructor, syllabus, reviews, price and next start" },
  { kind: "sources", label: "Sources", hint: "Primary source, a corroborating source, and related developments" },
] as const;

function digForCategory(category: string): { kind: string; label: string } {
  if (category === "Job search" || category === "Companies to watch" || category === "Clients & prospects") {
    return { kind: "contacts", label: "Contacts" };
  }
  if (category === "Products & prices") return { kind: "offers", label: "Offers" };
  if (category === "Places to go") return { kind: "practicals", label: "Practicals" };
  if (category === "Learning & courses") return { kind: "provider", label: "Provider detail" };
  return { kind: "sources", label: "Sources" };
}

function scoreTone(score: number): string {
  if (score >= 75) return "var(--good)";
  if (score >= 50) return "var(--accent)";
  return "var(--dim)";
}

function previewScore(
  item: DashItem,
  signals: DashFull["signals"],
  weights: Record<number, number>,
): number {
  const byId = new Map(item.scores.map((s) => [s.signalId, s.value]));
  let weighted = 0;
  let sum = 0;
  for (const sig of signals) {
    const v = byId.get(sig.id);
    if (v !== undefined) {
      const w = weights[sig.id] ?? sig.weight;
      weighted += (v / 5) * w;
      sum += w;
    }
  }
  return sum > 0 ? Math.round((weighted / sum) * 100) : 0;
}

function Chip({ children, tone }: { children: ReactNode; tone?: "accent" | "good" }) {
  return (
    <span
      className="inline-flex items-center rounded-full px-2.5 py-1 text-xs font-medium"
      style={{
        background:
          tone === "good" ? "var(--good-soft)" : tone === "accent" ? "var(--accent-soft)" : "var(--surface-alt)",
        color: tone === "good" ? "var(--good)" : tone === "accent" ? "var(--accent-text)" : "var(--text)",
      }}
    >
      {children}
    </span>
  );
}

function SectionLabel({ children }: { children: ReactNode }) {
  return (
    <p className="font-mono2 text-xs uppercase tracking-widest" style={{ color: "var(--dim)" }}>
      {children}
    </p>
  );
}

// ---------- Advanced Mode helpers (client-computed from real scores/evidence) ----------
type AdvFlag = { itemId: number; itemName: string; reason: string; detail: string; severity: "high" | "medium" };

function computeSensitivity(items: DashItem[], signals: DashFull["signals"], weights: Record<number, number>) {
  const baseline = items.map((it) => ({ id: it.id, name: it.name, score: previewScore(it, signals, weights) })).sort((a, b) => b.score - a.score);
  const baseRank = new Map(baseline.map((r, i) => [r.id, i]));
  const baseTop5 = new Set(baseline.slice(0, 5).map((r) => r.id));
  const perSignal: { signalId: number; name: string; volatility: number; label: "High" | "Medium" | "Low"; changes: number }[] = [];
  const itemInstability = new Map<number, number>();
  for (const sig of signals) {
    const cur = weights[sig.id] ?? sig.weight;
    let changes = 0;
    for (const delta of [-1, 1]) {
      const nw = cur + delta;
      if (nw < 1 || nw > 5) continue;
      const w2 = { ...weights, [sig.id]: nw };
      const ranked = items.map((it) => ({ id: it.id, score: previewScore(it, signals, w2) })).sort((a, b) => b.score - a.score);
      const top5 = new Set(ranked.slice(0, 5).map((r) => r.id));
      for (const id of top5) if (!baseTop5.has(id)) changes += 1;
      for (const id of baseTop5) if (!top5.has(id)) changes += 1;
      ranked.forEach((r, idx) => {
        const br = baseRank.get(r.id) ?? idx;
        if (Math.abs(br - idx) >= 2) itemInstability.set(r.id, (itemInstability.get(r.id) ?? 0) + 1);
        if (baseTop5.has(r.id) !== top5.has(r.id)) itemInstability.set(r.id, (itemInstability.get(r.id) ?? 0) + 2);
      });
    }
    const label = changes >= 3 ? "High" : changes >= 1 ? "Medium" : "Low";
    perSignal.push({ signalId: sig.id, name: sig.name, volatility: changes, label, changes });
  }
  perSignal.sort((a, b) => b.changes - a.changes);
  const unstableItems = items.filter((it) => (itemInstability.get(it.id) ?? 0) >= 2).map((it) => ({ id: it.id, name: it.name, instability: itemInstability.get(it.id) ?? 0 }));
  return { perSignal, unstableItems, itemInstability };
}

function computeDisagreements(data: DashFull): AdvFlag[] {
  const flags: AdvFlag[] = [];
  // Per-signal stats for historical pattern
  const stats = new Map<number, { mean: number; std: number; name: string }>();
  for (const sig of data.signals) {
    const vals = data.items.map((it) => it.scores.find((s) => s.signalId === sig.id)?.value).filter((v): v is number => v !== undefined && v > 0);
    if (vals.length < 3) continue;
    const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
    const std = Math.sqrt(vals.reduce((a, b) => a + (b - mean) ** 2, 0) / vals.length);
    stats.set(sig.id, { mean, std, name: sig.name });
  }
  for (const item of data.items) {
    const evidence = [...item.contacts, ...item.enrichments];
    if (evidence.length >= 2) {
      const hasVerified = evidence.some((e) => e.verified);
      const hasUnverified = evidence.some((e) => !e.verified);
      if (hasVerified && hasUnverified) flags.push({ itemId: item.id, itemName: item.name, reason: "Mixed evidence verification", detail: `${evidence.filter((e) => e.verified).length} verified vs ${evidence.filter((e) => !e.verified).length} unverified sources — check which to trust before acting.`, severity: "medium" });
      const confs = new Set(evidence.map((e) => (e as { confidence?: string }).confidence ?? "untagged"));
      if (confs.has("high") && confs.has("low")) flags.push({ itemId: item.id, itemName: item.name, reason: "Conflicting confidence", detail: "This item has both high- and low-confidence evidence (both explicitly tagged). In Rigorous mode only the high-confidence part counts.", severity: "high" });
    }
    // Outlier vs your own historical pattern
    for (const sc of item.scores) {
      const st = stats.get(sc.signalId);
      if (st && st.std >= 0.6 && Math.abs(sc.value - st.mean) >= 1.8) {
        flags.push({ itemId: item.id, itemName: item.name, reason: `Outlier on ${st.name}`, detail: `You scored this ${sc.value}/5 on ${st.name}, but your average across ${data.items.length} items is ${st.mean.toFixed(1)}/5. Worth a second look — is this one really that different?`, severity: Math.abs(sc.value - st.mean) >= 2.5 ? "high" : "medium" });
        break;
      }
    }
    const vals = item.scores.map((s) => s.value).filter((v) => v > 0);
    if (vals.length >= 3 && Math.max(...vals) - Math.min(...vals) >= 4) flags.push({ itemId: item.id, itemName: item.name, reason: "Split scoring profile", detail: `Scores range from ${Math.min(...vals)} to ${Math.max(...vals)} across signals — a strong split that often means one signal is carrying or sinking this item.`, severity: "medium" });
    if (item.coverage > 0 && item.coverage <= 40 && (item.score >= 75 || item.score <= 25)) flags.push({ itemId: item.id, itemName: item.name, reason: "Strong score on thin evidence", detail: `Score is ${item.score} but only ${item.coverage}% of signals are rated. The ranking looks decisive on very little evidence.`, severity: "high" });
  }
  return flags;
}

function rigorousInfo(item: DashItem, displayScore: number) {
  const evidence = [...item.contacts, ...item.enrichments] as { confidence?: string }[];
  const total = evidence.length;
  const confOf = (e: { confidence?: string }) => e.confidence ?? "untagged";
  const high = evidence.filter((e) => confOf(e) === "high").length;
  const medium = evidence.filter((e) => confOf(e) === "medium").length;
  const low = evidence.filter((e) => confOf(e) === "low").length;
  const untagged = evidence.filter((e) => confOf(e) === "untagged").length;
  const hasHigh = high > 0;
  // Rigorous re-score: recomputed from the high-confidence subset ONLY.
  // Formula: standard weighted score × (high / total evidence). Medium, low
  // and untagged evidence contribute 0 to the numerator — they do not count
  // at all in rigorous mode. If there is no high-confidence evidence (or no
  // evidence at all) the item is unscored in rigorous mode (null), not
  // penalised by an arbitrary factor, and sorts to the bottom.
  const rigorousScore: number | null = total === 0 || !hasHigh ? null : Math.round(displayScore * (high / total));
  const label = total === 0 ? "No evidence — unscored in rigorous mode" : !hasHigh ? "No high-confidence evidence — unscored in rigorous mode" : `${high} of ${total} evidence is high-confidence — rigorous score counts only that share`;
  return { rigorousScore, high, medium, low, untagged, total, hasHigh, label };
}

function ConfidenceSelect({ value, onChange, label }: { value: string; onChange: (v: "high" | "medium" | "low") => void; label: string }) {
  return (
    <label className="inline-flex items-center gap-1.5 text-xs font-medium" style={{ color: "var(--dim)" }}>
      {label}
      <select aria-label={label} className="rounded-md border px-2 py-1 text-xs font-semibold" style={{ borderColor: "var(--border)", background: "var(--surface)", color: value === "high" ? "var(--good)" : value === "low" ? "var(--accent-text)" : "var(--text)" }} value={value} onChange={(e) => onChange(e.target.value as "high" | "medium" | "low")}>
        <option value="high">High confidence</option>
        <option value="medium">Medium</option>
        <option value="low">Low</option>
      </select>
    </label>
  );
}

// ---- Thinking / generating animation ----
// Every "Thinking…", "Finding…", "Searching…" or "Creating…" state
// renders through these, so a wait always shows motion: a spinning
// ring, three bouncing dots, an indeterminate progress bar, and
// shimmering skeleton rows where results are about to land.

function ThinkingDots() {
  return (
    <span className="thinking-dots" aria-hidden="true">
      <span />
      <span />
      <span />
    </span>
  );
}

function ThinkingSpinner({ size = 16 }: { size?: number }) {
  return (
    <span
      aria-hidden="true"
      className="thinking-spinner"
      style={{ width: size, height: size }}
    />
  );
}

function ThinkingLabel({ label }: { label: string }) {
  return (
    <span className="inline-flex items-center gap-2">
      <ThinkingSpinner size={15} />
      <span>{label}</span>
      <ThinkingDots />
    </span>
  );
}

function ThinkingProgress({ className = "" }: { className?: string }) {
  return (
    <div aria-hidden="true" className={`thinking-progress ${className}`}>
      <span className="thinking-progress-bar" />
    </div>
  );
}

function GeneratingPanel({
  title,
  detail,
  rows = 3,
}: {
  title: string;
  detail?: string;
  rows?: number;
}) {
  return (
    <div
      className="thinking-panel mb-3 rounded-xl border p-4"
      style={{ borderColor: "var(--accent)", background: "var(--surface)" }}
      role="status"
      aria-live="polite"
    >
      <div className="flex items-center gap-3">
        <span
          aria-hidden="true"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full"
          style={{ background: "var(--accent-soft)", color: "var(--accent-text)" }}
        >
          <ThinkingSpinner size={22} />
        </span>
        <div className="min-w-0">
          <p
            className="flex flex-wrap items-center text-sm font-semibold"
            style={{ color: "var(--text)" }}
          >
            {title}
            <ThinkingDots />
          </p>
          {detail && (
            <p className="mt-0.5 text-sm leading-relaxed" style={{ color: "var(--dim)" }}>
              {detail}
            </p>
          )}
        </div>
      </div>
      <ThinkingProgress className="mt-3" />
      <div className="mt-3 space-y-2" aria-hidden="true">
        {Array.from({ length: rows }, (_, i) => (
          <div
            key={i}
            className="rounded-lg border p-3"
            style={{ borderColor: "var(--border)" }}
          >
            <div className="shimmer h-3.5 rounded-full" style={{ width: `${74 - i * 11}%` }} />
            <div className="shimmer mt-2 h-3 rounded-full" style={{ width: `${46 + i * 9}%` }} />
          </div>
        ))}
      </div>
    </div>
  );
}

const inputCls =
  "w-full rounded-lg border px-3 py-2 text-base outline-none focus:ring-2";
const inputStyle = {
  background: "var(--surface)",
  borderColor: "var(--border)",
  color: "var(--text)",
} as const;

function PrimaryButton({
  children,
  onClick,
  disabled,
}: {
  children: ReactNode;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="rounded-lg px-5 py-2.5 text-base font-semibold shadow-sm transition duration-200 hover:brightness-110 hover:shadow-md active:scale-[0.96] disabled:opacity-40 disabled:hover:brightness-100 disabled:active:scale-100"
      style={{ background: "var(--accent)", color: "var(--on-accent)" }}
    >
      {children}
    </button>
  );
}

function GhostButton({
  children,
  onClick,
  ariaLabel,
}: {
  children: ReactNode;
  onClick: () => void;
  ariaLabel?: string;
}) {
  return (
    <button
      type="button"
      aria-label={ariaLabel}
      onClick={onClick}
      className="rounded-lg border px-3 py-2 text-sm font-medium transition duration-200 hover:brightness-[1.04] hover:shadow-sm active:scale-[0.96]"
      style={{ borderColor: "var(--border)", color: "var(--text)", background: "var(--surface)" }}
    >
      {children}
    </button>
  );
}

function ScoreDots({
  value,
  onChange,
  label,
}: {
  value: number;
  onChange: (v: number) => void;
  label: string;
}) {
  return (
    <div className="flex items-center gap-1" role="radiogroup" aria-label={label}>
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          type="button"
          role="radio"
          aria-checked={value === n}
          aria-label={`${label}: ${n} of 5`}
          onClick={() => onChange(value === n ? 0 : n)}
          className="flex h-9 w-9 items-center justify-center rounded-full border text-sm font-semibold transition duration-150 hover:scale-110 active:scale-90"
          style={{
            borderColor: n <= value ? "var(--accent)" : "var(--border)",
            background: n <= value ? "var(--accent)" : "var(--surface)",
            color: n <= value ? "var(--on-accent)" : "var(--dim)",
          }}
        >
          {n}
        </button>
      ))}
    </div>
  );
}

// ---------------- Wizard ----------------

function KeywordEditor({
  keywords,
  setKeywords,
  label,
}: {
  keywords: string[];
  setKeywords: (k: string[]) => void;
  label: string;
}) {
  const [draft, setDraft] = useState("");
  const add = () => {
    const v = draft.trim();
    if (!v) return;
    if (!keywords.some((k) => k.toLowerCase() === v.toLowerCase())) {
      setKeywords([...keywords, v]);
    }
    setDraft("");
  };
  return (
    <div>
      <div className="flex flex-wrap gap-2">
        {keywords.map((k) => (
          <span
            key={k}
            className="pop-in inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-sm font-medium"
            style={{ background: "var(--accent-soft)", color: "var(--accent-text)" }}
          >
            {k}
            <button
              type="button"
              aria-label={`Remove keyword ${k}`}
              onClick={() => setKeywords(keywords.filter((x) => x !== k))}
              className="ml-0.5 flex h-6 w-6 items-center justify-center rounded-full text-base leading-none"
            >
              ×
            </button>
          </span>
        ))}
        {keywords.length === 0 && (
          <p className="text-sm" style={{ color: "var(--dim)" }}>
            No keywords yet — add the words you would actually search for.
          </p>
        )}
      </div>
      <div className="mt-3 flex gap-2">
        <input
          aria-label={label}
          className={inputCls}
          style={inputStyle}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              add();
            }
          }}
          placeholder="Type a keyword, press Add"
        />
        <PrimaryButton onClick={add}>Add</PrimaryButton>
      </div>
    </div>
  );
}

function WizBackground() {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
      <div className="wiz-glow wiz-glow-a" />
      <div className="wiz-glow wiz-glow-b" />
      <div className="wiz-glow wiz-glow-c" />
    </div>
  );
}

function WizHeading({
  kicker,
  title,
  desc,
}: {
  kicker: string;
  title: string;
  desc: string;
}) {
  return (
    <div>
      <p
        className="font-mono2 text-xs font-bold uppercase tracking-[0.3em]"
        style={{ color: "var(--accent)" }}
      >
        {kicker}
      </p>
      <h2
        className="font-display mt-3 text-4xl font-bold leading-[1.05] sm:text-5xl"
        style={{ color: "var(--text)" }}
      >
        {title}
      </h2>
      <p
        className="mt-4 max-w-lg text-base leading-relaxed sm:text-lg"
        style={{ color: "var(--dim)" }}
      >
        {desc}
      </p>
    </div>
  );
}

const wizInputCls =
  "w-full rounded-2xl border px-4 py-3.5 text-lg outline-none transition duration-200 focus:ring-2 focus:ring-[var(--accent)]";
const wizInputStyle = {
  background: "var(--surface)",
  borderColor: "var(--border)",
  color: "var(--text)",
} as const;

function Wizard({ onDone, onCancel, cancelLabel = "← Dashboardify" }: { onDone: (id: number) => void; onCancel: () => void; cancelLabel?: string }) {
  const queryClient = useQueryClient();
  const TOTAL_STEPS = 6;
  const [step, setStep] = useState(1);
  const [dir, setDir] = useState<"fwd" | "back">("fwd");
  const stepRef = useRef(1);
  const [category, setCategory] = useState("Job search");
  const [name, setName] = useState("");
  const [purpose, setPurpose] = useState("");
  const [itemLabel, setItemLabel] = useState(TEMPLATES["Job search"]?.itemLabel ?? "Item");
  const [keywords, setKeywords] = useState<string[]>(TEMPLATES["Job search"]?.keywords ?? []);
  const [signals, setSignals] = useState<SignalDraft[]>(
    (TEMPLATES["Job search"]?.signals ?? []).map((s) => ({ ...s })),
  );
  const [error, setError] = useState("");
  const [suggestError, setSuggestError] = useState("");
  const [suggested, setSuggested] = useState(false);
  const [createdId, setCreatedId] = useState<number | null>(null);
  const [autoFill, setAutoFill] = useState(true);

  const go = (n: number) => {
    setDir(n > stepRef.current ? "fwd" : "back");
    stepRef.current = n;
    setStep(n);
    setError("");
  };

  const pickCategory = (c: string) => {
    setCategory(c);
    const t = TEMPLATES[c];
    if (t) {
      setItemLabel(t.itemLabel);
      setKeywords([...t.keywords]);
      setSignals(t.signals.map((s) => ({ ...s })));
    }
    setSuggested(false);
    window.setTimeout(() => {
      if (stepRef.current === 1) go(2);
    }, 480);
  };

  const suggest = useMutation({
    mutationFn: async () =>
      await api.suggestSetup({ category, purpose: purpose.trim() }),
    onSuccess: (data) => {
      setSuggestError("");
      setSuggested(true);
      setItemLabel(data.itemLabel);
      setKeywords(data.keywords);
      setSignals(data.signals.map((s) => ({ ...s })));
    },
    onError: (e) => setSuggestError(e instanceof Error ? e.message : "Suggestions failed."),
  });

  const create = useMutation({
    mutationFn: async () =>
      await api.createDashboard({
        name: name.trim(),
        category,
        itemLabel: itemLabel.trim() || "Item",
        purpose: purpose.trim(),
        keywords,
        signals: signals.filter((s) => s.name.trim() !== ""),
        autoFillEnabled: autoFill,
      }),
    onSuccess: (data) => {
      void queryClient.invalidateQueries({ queryKey: ["dashboards"] });
      setCreatedId(data.id);
      window.setTimeout(() => onDone(data.id), 1600);
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Could not create the dashboard."),
  });

  const namedSignals = signals.filter((s) => s.name.trim() !== "");

  const continueFrom = () => {
    if (step === 2 && !name.trim()) {
      setError("Give your dashboard a name first — anything you'll recognise at a glance.");
      return;
    }
    if (step === 5 && namedSignals.length === 0) {
      setError("Add at least one signal to score against.");
      return;
    }
    setError("");
    if (step < TOTAL_STEPS) go(step + 1);
  };

  const submit = () => {
    if (!name.trim()) {
      setError("Give your dashboard a name first.");
      go(2);
      return;
    }
    if (namedSignals.length === 0) {
      setError("Add at least one signal to score against.");
      go(5);
      return;
    }
    setError("");
    create.mutate();
  };

  if (createdId !== null) {
    return (
      <div className="fixed inset-0 z-30 overflow-hidden" style={{ background: "var(--bg)" }}>
        <WizBackground />
        <div className="relative flex min-h-full flex-col items-center justify-center px-6 text-center">
          <div
            aria-hidden
            className="reveal-pop ring-pulse flex h-24 w-24 items-center justify-center rounded-full text-5xl font-bold"
            style={{ background: "var(--accent)", color: "var(--on-accent)" }}
          >
            ✓
          </div>
          <h2
            className="font-display rise-in mt-8 max-w-md text-4xl font-bold leading-tight sm:text-5xl"
            style={{ color: "var(--text)", animationDelay: "0.15s" }}
          >
            {name.trim() || "Your dashboard"}
          </h2>
          <p
            className="rise-in mt-3 text-lg"
            style={{ color: "var(--dim)", animationDelay: "0.3s" }}
            role="status"
          >
            {autoFill ? (
              <span className="inline-flex items-center gap-2">
                is ready — finding your first 10
                <ThinkingDots />
              </span>
            ) : (
              "is ready — opening it now…"
            )}
          </p>
          {autoFill && (
            <div className="rise-in mt-5 w-full max-w-xs" style={{ animationDelay: "0.4s" }} aria-hidden="true">
              <ThinkingProgress />
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="fade-in fixed inset-0 z-30 overflow-y-auto" style={{ background: "var(--bg)" }}>
      <WizBackground />
      <div className="relative mx-auto flex min-h-full w-full max-w-2xl flex-col px-5 pb-8 pt-safe sm:px-6">
        <div className="flex items-center gap-4 pt-5">
          <div
            className="flex flex-1 gap-1.5"
            role="progressbar"
            aria-valuemin={1}
            aria-valuemax={TOTAL_STEPS}
            aria-valuenow={step}
            aria-label={`Step ${step} of ${TOTAL_STEPS}`}
          >
            {Array.from({ length: TOTAL_STEPS }, (_, i) => (
              <span
                key={i}
                className="h-1.5 flex-1 rounded-full transition-all duration-500"
                style={{
                  background: i + 1 <= step ? "var(--accent)" : "var(--border)",
                  boxShadow: i + 1 === step ? "0 0 12px var(--glow-1)" : "none",
                }}
              />
            ))}
          </div>
          <span
            className="font-mono2 text-xs font-bold uppercase tracking-widest"
            style={{ color: "var(--dim)" }}
          >
            {step} / {TOTAL_STEPS}
          </span>
          <button
            type="button"
            aria-label="Exit setup"
            onClick={onCancel}
            className="flex h-10 w-10 items-center justify-center rounded-full border text-xl leading-none transition duration-200 hover:rotate-90 hover:shadow-md active:scale-90"
            style={{
              borderColor: "var(--border)",
              color: "var(--dim)",
              background: "var(--surface)",
            }}
          >
            ×
          </button>
        </div>

        <div className="flex flex-1 flex-col justify-center py-10">
          <div
            key={step}
            className={`relative ${dir === "fwd" ? "wiz-step-fwd" : "wiz-step-back"}`}
          >
            <span
              aria-hidden
              className="font-display pointer-events-none absolute -top-16 right-0 select-none text-[9rem] font-bold leading-none sm:text-[12rem]"
              style={{ color: "var(--accent)", opacity: 0.06 }}
            >
              {step}
            </span>

            {step === 1 && (
              <div>
                <WizHeading
                  kicker="First — the territory"
                  title="What are you tracking?"
                  desc="Pick the closest fit. It preloads keywords and signals tuned for exactly this hunt — and everything stays editable on the screens that follow."
                />
                <div className="mt-8 grid gap-3 sm:grid-cols-2">
                  {CATEGORIES.map((c) => {
                    const active = category === c;
                    return (
                      <button
                        key={c}
                        type="button"
                        aria-pressed={active}
                        onClick={() => pickCategory(c)}
                        className="rounded-2xl border px-5 py-4 text-left transition duration-300 active:scale-[0.97]"
                        style={{
                          borderColor: active ? "var(--accent)" : "var(--border)",
                          background: active ? "var(--accent)" : "var(--surface)",
                          color: active ? "var(--on-accent)" : "var(--text)",
                          transform: active ? "scale(1.02)" : "scale(1)",
                          boxShadow: active
                            ? "0 12px 36px var(--glow-1)"
                            : "0 1px 3px rgba(0,0,0,0.06)",
                        }}
                      >
                        <span className="flex items-center justify-between gap-2">
                          <span className="text-lg font-semibold">{c}</span>
                          <span
                            aria-hidden
                            className="text-lg transition duration-300"
                            style={{ opacity: active ? 1 : 0, transform: active ? "scale(1)" : "scale(0.4)" }}
                          >
                            ✓
                          </span>
                        </span>
                        <span
                          className="mt-0.5 block text-sm"
                          style={{ color: active ? "var(--on-accent)" : "var(--dim)" }}
                        >
                          Track{" "}
                          {(() => {
                            const w = (TEMPLATES[c]?.itemLabel ?? "Item").toLowerCase();
                            return /[^aeiou]y$/.test(w) ? `${w.slice(0, -1)}ies` : `${w}s`;
                          })()}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {step === 2 && (
              <div>
                <WizHeading
                  kicker="Give it a name"
                  title="What should we call it?"
                  desc="Something you'll recognise at a glance — a month, a market, a mission. You can rename it any time."
                />
                <input
                  id="wiz-name"
                  {...FIELDS.createDashboard.name}
                  className={`${wizInputCls} mt-8`}
                  style={wizInputStyle}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      continueFrom();
                    }
                  }}
                  placeholder="e.g. Remote content-ops roles — this month"
                  autoFocus
                />
              </div>
            )}

            {step === 3 && (
              <div>
                <WizHeading
                  kicker="The brief"
                  title="What does a great find look like?"
                  desc="In your own words. This becomes the standard every find is judged against — and it can draft your keywords and signals for you."
                />
                <textarea
                  id="wiz-purpose"
                  {...FIELDS.createDashboard.purpose}
                  className={`${wizInputCls} mt-8 min-h-32 resize-none`}
                  style={wizInputStyle}
                  value={purpose}
                  onChange={(e) => setPurpose(e.target.value)}
                  placeholder="e.g. Roles posted in the last 24 hours that match my AEM and content operations background, at companies where I can find a real person to talk to."
                  autoFocus
                />
                <div
                  className={`mt-5 rounded-2xl border p-5 transition duration-300 ${suggest.isPending ? "thinking-panel" : ""}`}
                  style={{
                    borderColor: suggested || suggest.isPending ? "var(--accent)" : "var(--border)",
                    background: "var(--surface)",
                    boxShadow: suggested ? "0 10px 32px var(--glow-1)" : "none",
                  }}
                >
                  <p className="text-base font-semibold" style={{ color: "var(--text)" }}>
                    {suggest.isPending ? (
                      <ThinkingLabel label="Thinking" />
                    ) : suggested ? (
                      "Drafted ✓ — see them on the next screens"
                    ) : (
                      "Draft my keywords & signals for me"
                    )}
                  </p>
                  <p className="mt-1 text-sm leading-relaxed" style={{ color: "var(--dim)" }}>
                    {suggest.isPending
                      ? "Reading your brief and drafting keywords and signals from it — this takes a few seconds."
                      : suggested
                        ? "Your keywords and signals are loaded from your description. Keep going to review and tune them."
                        : `Based on “${category}” and your description — or skip it; sensible defaults are already loaded.`}
                  </p>
                  {suggestError && (
                    <p className="mt-2 text-sm" style={{ color: "var(--accent-text)" }}>
                      {suggestError} The built-in defaults are still in place.
                    </p>
                  )}
                  <div className="mt-3">
                    <PrimaryButton onClick={() => suggest.mutate()} disabled={suggest.isPending}>
                      {suggest.isPending ? (
                        <ThinkingLabel label="Thinking" />
                      ) : suggested ? (
                        "Draft again"
                      ) : (
                        "Suggest setup"
                      )}
                    </PrimaryButton>
                  </div>
                  {suggest.isPending && (
                    <div aria-hidden="true" className="mt-4 space-y-2">
                      <ThinkingProgress />
                      <div className="shimmer h-3.5 w-3/5 rounded-full" />
                      <div className="shimmer h-3.5 w-2/5 rounded-full" />
                    </div>
                  )}
                </div>
              </div>
            )}

            {step === 4 && (
              <div>
                <WizHeading
                  kicker="The search words"
                  title="Which words do you search by?"
                  desc={`Every ${itemLabel.toLowerCase()} you add gets matched against these automatically — matches light up on the list, so the right finds announce themselves.`}
                />
                <div className="mt-8">
                  <label
                    htmlFor="wiz-label"
                    className="text-sm font-semibold"
                    style={{ color: "var(--text)" }}
                  >
                    Each thing you track is a…
                  </label>
                  <input
                    id="wiz-label"
                    {...FIELDS.createDashboard.itemLabel}
                    className={`${wizInputCls} mt-1.5`}
                    style={wizInputStyle}
                    value={itemLabel}
                    onChange={(e) => setItemLabel(e.target.value)}
                    placeholder="Role, Company, Product…"
                  />
                </div>
                <div className="mt-6">
                  <KeywordEditor keywords={keywords} setKeywords={setKeywords} label="New keyword" />
                </div>
              </div>
            )}

            {step === 5 && (
              <div>
                <WizHeading
                  kicker="The scoring"
                  title="What separates great from noise?"
                  desc={`Slide the weight up for the signals that should move the score most. You'll rate each ${itemLabel.toLowerCase()} 0–5 on every signal — the score does the rest.`}
                />
                <div className="mt-8 space-y-3">
                  {signals.map((s, i) => (
                    <div
                      key={i}
                      className="pop-in rounded-2xl border p-4"
                      style={{
                        borderColor: "var(--border)",
                        background: "var(--surface)",
                        animationDelay: `${Math.min(i, 6) * 60}ms`,
                      }}
                    >
                      <div className="flex items-start gap-2">
                        <input
                          aria-label={`Signal ${i + 1} name`}
                          className={`${inputCls} font-semibold`}
                          style={inputStyle}
                          value={s.name}
                          onChange={(e) =>
                            setSignals(signals.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))
                          }
                          placeholder="Signal name"
                        />
                        <button
                          type="button"
                          aria-label={`Remove signal ${s.name || i + 1}`}
                          onClick={() => setSignals(signals.filter((_, j) => j !== i))}
                          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border text-lg transition duration-200 hover:shadow-sm active:scale-90"
                          style={{ borderColor: "var(--border)", color: "var(--dim)" }}
                        >
                          ×
                        </button>
                      </div>
                      <input
                        aria-label={`Signal ${s.name || i + 1} description`}
                        className={`${inputCls} mt-2 text-sm`}
                        style={inputStyle}
                        value={s.description}
                        onChange={(e) =>
                          setSignals(
                            signals.map((x, j) => (j === i ? { ...x, description: e.target.value } : x)),
                          )
                        }
                        placeholder="What does a strong match look like?"
                      />
                      <div className="mt-2 flex items-center gap-3">
                        <span
                          className="font-mono2 text-xs uppercase tracking-widest"
                          style={{ color: "var(--dim)" }}
                        >
                          Weight
                        </span>
                        <input
                          type="range"
                          min={1}
                          max={5}
                          step={1}
                          aria-label={`Weight for ${s.name || `signal ${i + 1}`}`}
                          className="weight-slider flex-1"
                          value={s.weight}
                          onChange={(e) =>
                            setSignals(
                              signals.map((x, j) =>
                                j === i ? { ...x, weight: Number(e.target.value) } : x,
                              ),
                            )
                          }
                        />
                        <span
                          className="pop-in font-mono2 w-6 text-center text-base font-bold"
                          style={{ color: "var(--accent)" }}
                          key={s.weight}
                        >
                          {s.weight}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
                <div className="mt-4">
                  <GhostButton
                    onClick={() => setSignals([...signals, { name: "", description: "", weight: 3 }])}
                  >
                    + Add a signal
                  </GhostButton>
                </div>
              </div>
            )}

            {step === 6 && (
              <div>
                <WizHeading
                  kicker="Ready when you are"
                  title="Here's your dashboard"
                  desc={autoFill
                    ? `Create it and it goes straight to finding your first 10 real ${itemLabel.toLowerCase()}s — no button to press. Opening any ${itemLabel.toLowerCase()} then digs deeper automatically.`
                    : `Create it empty and add each ${itemLabel.toLowerCase()} yourself. You can turn auto-fill back on any time in Edit setup.`}
                />
                <div
                  className="mt-8 rounded-2xl border p-5 sm:p-6"
                  style={{
                    borderColor: "var(--border)",
                    background: "var(--surface)",
                    boxShadow: "0 16px 44px var(--glow-2)",
                  }}
                >
                  <p
                    className="font-mono2 text-xs uppercase tracking-widest"
                    style={{ color: "var(--accent)" }}
                  >
                    {category} · tracking {itemLabel.toLowerCase()}s
                  </p>
                  <h3
                    className="font-display mt-2 text-3xl leading-tight"
                    style={{ color: "var(--text)" }}
                  >
                    {name.trim() || "Untitled dashboard"}
                  </h3>
                  {purpose.trim() && (
                    <p className="mt-2 text-sm leading-relaxed" style={{ color: "var(--dim)" }}>
                      {purpose.trim()}
                    </p>
                  )}
                  <div className="mt-5">
                    <SectionLabel>Keywords</SectionLabel>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {keywords.length > 0 ? (
                        keywords.map((k) => <Chip key={k}>{k}</Chip>)
                      ) : (
                        <span className="text-sm" style={{ color: "var(--dim)" }}>
                          None — you can add them later.
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="mt-5">
                    <SectionLabel>Signals, by weight</SectionLabel>
                    <ul className="mt-2 space-y-1.5">
                      {[...namedSignals]
                        .sort((a, b) => b.weight - a.weight)
                        .map((s, i) => (
                          <li key={i} className="flex items-baseline justify-between gap-3 text-sm">
                            <span style={{ color: "var(--text)" }}>{s.name}</span>
                            <span className="font-mono2 font-bold" style={{ color: "var(--accent)" }}>
                              ×{s.weight}
                            </span>
                          </li>
                        ))}
                    </ul>
                  </div>
                  <div className="mt-5">
                    <SectionLabel>Dig deeper — when you open a {itemLabel.toLowerCase()}</SectionLabel>
                    <p className="mt-2 text-sm leading-relaxed" style={{ color: "var(--text)" }}>
                      <strong>{digForCategory(category).label}</strong> — {DIG_OPTIONS.find((d) => d.kind === digForCategory(category).kind)?.hint}
                    </p>
                    <p className="mt-1 text-sm" style={{ color: "var(--dim)" }}>
                      Found automatically on first open, cached after that. Nothing is ever messaged for you.
                    </p>
                  </div>
                  <div className="mt-5 rounded-xl border p-3" style={{ borderColor: "var(--border)", background: "var(--surface-alt)" }}>
                    <span className="block text-sm font-semibold" style={{ color: "var(--text)" }}>Visibility</span>
                    <span className="block text-xs leading-relaxed" style={{ color: "var(--dim)" }}>Private - not in gallery. Every new dashboard starts private by default — it will not appear in Dashboardify. You can switch it to Sample later from its header or Edit setup.</span>
                  </div>
                  <label className="mt-3 flex cursor-pointer items-center justify-between gap-3 rounded-xl border p-3" style={{ borderColor: "var(--border)", background: "var(--surface-alt)" }}>
                    <span>
                      <span className="block text-sm font-semibold" style={{ color: "var(--text)" }}>Auto-fill my first 10</span>
                      <span className="block text-xs" style={{ color: "var(--dim)" }}>On: creating lands on a populated list. Off: starts empty.</span>
                    </span>
                    <input
                      type="checkbox"
                      aria-label="Auto-fill my first 10"
                      checked={autoFill}
                      onChange={(e) => setAutoFill(e.target.checked)}
                      className="h-6 w-6 shrink-0"
                      style={{ accentColor: "var(--accent)" }}
                    />
                  </label>
                </div>
              </div>
            )}

            {error && (
              <p
                className="pop-in mt-6 text-base font-medium"
                style={{ color: "var(--accent-text)" }}
                role="alert"
              >
                {error}
              </p>
            )}
          </div>
        </div>

        <div
          className="sticky bottom-0 z-10 -mx-5 flex items-center justify-between gap-3 px-5 py-3 sm:-mx-6 sm:px-6"
          style={{
            borderTop: "1px solid var(--border)",
            background: "color-mix(in srgb, var(--bg) 84%, transparent)",
            backdropFilter: "blur(10px)",
            WebkitBackdropFilter: "blur(10px)",
          }}
        >
          {step === 1 ? (
            <button
              type="button"
              onClick={onCancel}
              className="rounded-full px-4 py-2.5 text-base font-medium transition duration-200 active:scale-95"
              style={{ color: "var(--dim)" }}
            >
              {cancelLabel}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => go(step - 1)}
              className="rounded-full border px-5 py-2.5 text-base font-medium transition duration-200 hover:shadow-sm active:scale-95"
              style={{
                borderColor: "var(--border)",
                color: "var(--text)",
                background: "var(--surface)",
              }}
            >
              Back
            </button>
          )}
          {step < TOTAL_STEPS ? (
            <button
              type="button"
              onClick={continueFrom}
              className="rounded-full px-7 py-3 text-base font-semibold transition duration-200 hover:brightness-110 active:scale-95"
              style={{ background: "var(--accent)", color: "var(--on-accent)", boxShadow: "0 10px 30px var(--glow-1)" }}
            >
              Continue →
            </button>
          ) : (
            <button
              type="button"
              onClick={submit}
              disabled={create.isPending}
              className="rounded-full px-7 py-3 text-base font-semibold transition duration-200 hover:brightness-110 active:scale-95 disabled:opacity-50"
              style={{ background: "var(--accent)", color: "var(--on-accent)", boxShadow: "0 10px 30px var(--glow-1)" }}
            >
              {create.isPending ? <ThinkingLabel label="Creating" /> : "Create dashboard →"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
// ---------------- Add item ----------------

function AddItemForm({
  data,
  onClose,
}: {
  data: DashFull;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const dash = data.dashboard;
  const [name, setName] = useState("");
  const [detail, setDetail] = useState("");
  const [location, setLocation] = useState("");
  const [url, setUrl] = useState("");
  const [notes, setNotes] = useState("");
  const [scores, setScores] = useState<Record<number, number>>({});
  const [error, setError] = useState("");

  const add = useMutation({
    mutationFn: async () =>
      await api.addItem({
        dashboardId: dash.id,
        name: name.trim(),
        detail: detail.trim(),
        location: location.trim(),
        url: url.trim(),
        notes: notes.trim(),
        scores: Object.entries(scores).map(([signalId, value]) => ({
          signalId: Number(signalId),
          value,
        })),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["dashboard", dash.id] });
      void queryClient.invalidateQueries({ queryKey: ["dashboards"] });
      onClose();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Could not add it."),
  });

  return (
    <div
      className="rounded-xl border p-4 sm:p-5"
      style={{ borderColor: "var(--accent)", background: "var(--surface)" }}
    >
      <div className="flex items-center justify-between">
        <h3 className="font-display text-xl" style={{ color: "var(--text)" }}>
          Add a {dash.itemLabel.toLowerCase()}
        </h3>
        <button
          type="button"
          aria-label="Close add form"
          onClick={onClose}
          className="flex h-9 w-9 items-center justify-center rounded-lg border text-lg"
          style={{ borderColor: "var(--border)", color: "var(--dim)" }}
        >
          ×
        </button>
      </div>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <label htmlFor="item-name" className="text-sm font-semibold" style={{ color: "var(--text)" }}>
            Name
          </label>
          <input
            id="item-name"
            {...FIELDS.addItem.name}
            className={`${inputCls} mt-1`}
            style={inputStyle}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={`The ${dash.itemLabel.toLowerCase()} you found`}
          />
        </div>
        <div>
          <label htmlFor="item-detail" className="text-sm font-semibold" style={{ color: "var(--text)" }}>
            Detail
          </label>
          <input
            id="item-detail"
            {...FIELDS.addItem.detail}
            className={`${inputCls} mt-1`}
            style={inputStyle}
            value={detail}
            onChange={(e) => setDetail(e.target.value)}
            placeholder="Team, type, model, beat…"
          />
        </div>
        <div>
          <label htmlFor="item-location" className="text-sm font-semibold" style={{ color: "var(--text)" }}>
            Location
          </label>
          <input
            id="item-location"
            {...FIELDS.addItem.location}
            className={`${inputCls} mt-1`}
            style={inputStyle}
            value={location}
            onChange={(e) => setLocation(e.target.value)}
            placeholder="City, or Remote"
          />
        </div>
        <div className="sm:col-span-2">
          <label htmlFor="item-url" className="text-sm font-semibold" style={{ color: "var(--text)" }}>
            Link
          </label>
          <input
            id="item-url"
            {...FIELDS.addItem.url}
            className={`${inputCls} mt-1`}
            style={inputStyle}
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://… where you found it"
          />
        </div>
        <div className="sm:col-span-2">
          <label htmlFor="item-notes" className="text-sm font-semibold" style={{ color: "var(--text)" }}>
            Notes — why it caught your eye
          </label>
          <textarea
            id="item-notes"
            {...FIELDS.addItem.notes}
            className={`${inputCls} mt-1 min-h-20`}
            style={inputStyle}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="The trigger, the signal, the thing you noticed. Keywords here light up as matches."
          />
        </div>
      </div>

      {data.signals.length > 0 && (
        <div className="mt-5">
          <SectionLabel>Rate it on your signals (optional — you can do this later)</SectionLabel>
          <div className="mt-3 space-y-3">
            {data.signals.map((s) => (
              <div key={s.id} className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-40">
                  <p className="text-sm font-medium" style={{ color: "var(--text)" }}>
                    {s.name} <span className="font-mono2 text-xs" style={{ color: "var(--accent)" }}>×{s.weight}</span>
                  </p>
                  {s.description && (
                    <p className="text-xs" style={{ color: "var(--dim)" }}>{s.description}</p>
                  )}
                </div>
                <ScoreDots
                  label={s.name}
                  value={scores[s.id] ?? 0}
                  onChange={(v) => setScores({ ...scores, [s.id]: v })}
                />
              </div>
            ))}
          </div>
        </div>
      )}

      {error && (
        <p className="mt-3 text-sm font-medium" style={{ color: "var(--accent-text)" }}>{error}</p>
      )}
      <div className="mt-5 flex justify-end gap-2">
        <GhostButton onClick={onClose}>Cancel</GhostButton>
        <PrimaryButton
          disabled={add.isPending}
          onClick={() => {
            if (!name.trim()) {
              setError(`Give the ${dash.itemLabel.toLowerCase()} a name first.`);
              return;
            }
            setError("");
            add.mutate();
          }}
        >
          {add.isPending ? <ThinkingLabel label="Adding" /> : `Add ${dash.itemLabel.toLowerCase()}`}
        </PrimaryButton>
      </div>
    </div>
  );
}

// ---------------- Item detail / outreach ----------------

function buildDraft(
  angle: "trigger" | "credibility",
  item: DashItem,
  contactName: string,
  dashName: string,
  purpose: string,
  keywords: string[],
): string {
  const first = contactName.trim().split(/\s+/)[0] || "there";
  const hits = item.keywordHits.slice(0, 3).join(", ");
  if (angle === "trigger") {
    return [
      `Hi ${first} —`,
      ``,
      `${item.name}${item.detail ? ` (${item.detail})` : ""} caught my eye while I was tracking ${dashName.toLowerCase()}${hits ? ` — specifically the ${hits} angle` : ""}. ${item.notes ? `What stood out: ${item.notes}` : "It lines up closely with what I am looking for right now."}`,
      ``,
      `Would you be open to a short conversation this week? Happy to keep it brief and work around your schedule.`,
      ``,
      `[Your name]`,
    ].join("\n");
  }
  return [
    `Hi ${first} —`,
    ``,
    `I have been following ${item.name}${item.location ? ` in ${item.location}` : ""} as part of a focused search${purpose ? `: ${purpose.charAt(0).toLowerCase()}${purpose.slice(1)}` : ""}.`,
    ``,
    `My background is in [your relevant experience — two or three specifics], and ${item.name} looks like exactly the kind of ${keywords[0] ? `${keywords[0]} ` : ""}work I want to be part of. I would value a brief introduction and the chance to hear what the team is prioritising.`,
    ``,
    `Thanks for your time,`,
    `[Your name]`,
  ].join("\n");
}

function ItemDetail({
  data,
  item,
  onClose,
}: {
  data: DashFull & { dashboard: DashFull["dashboard"] & { advancedEnabled?: boolean } };
  item: DashItem;
  onClose: () => void;
}) {
  const isAdvancedItem = Boolean((data.dashboard as { advancedEnabled?: boolean }).advancedEnabled);
  const queryClient = useQueryClient();
  const dash = data.dashboard;
  const [contactName, setContactName] = useState("");
  const [contactRole, setContactRole] = useState("");
  const [contactTier, setContactTier] = useState(2);
  const [contactChannel, setContactChannel] = useState("LinkedIn");
  const [contactError, setContactError] = useState("");
  const [draftContactId, setDraftContactId] = useState<number | null>(
    item.contacts[0]?.id ?? null,
  );
  const [angle, setAngle] = useState<"trigger" | "credibility">("trigger");
  const [draftBody, setDraftBody] = useState("");
  const [copied, setCopied] = useState("");
  const [confirmDeleteItem, setConfirmDeleteItem] = useState(false);

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ["dashboard", dash.id] });
    void queryClient.invalidateQueries({ queryKey: ["dashboards"] });
  };

  const setScore = useMutation({
    mutationFn: async (v: { signalId: number; value: number }) =>
      await api.setItemScore({ itemId: item.id, dashboardId: dash.id, ...v }),
    onSuccess: invalidate,
  });
  const setStatus = useMutation({
    mutationFn: async (status: DashItem["status"]) =>
      await api.updateItem({ id: item.id, dashboardId: dash.id, status: status as never }),
    onSuccess: invalidate,
  });
  const addContact = useMutation({
    mutationFn: async () =>
      await api.addContact({
        itemId: item.id,
        dashboardId: dash.id,
        name: contactName.trim(),
        role: contactRole.trim(),
        tier: contactTier,
        channel: contactChannel,
      }),
    onSuccess: () => {
      setContactName("");
      setContactRole("");
      setContactError("");
      invalidate();
    },
    onError: (e) => setContactError(e instanceof Error ? e.message : "Could not add the contact."),
  });
  const updateContact = useMutation({
    mutationFn: async (v: { id: number; status?: string; tier?: number }) =>
      await api.updateContact({ dashboardId: dash.id, ...v, status: v.status as never }),
    onSuccess: invalidate,
  });
  const deleteContact = useMutation({
    mutationFn: async (id: number) => await api.deleteContact({ id, dashboardId: dash.id }),
    onSuccess: invalidate,
  });
  const saveDraft = useMutation({
    mutationFn: async () =>
      await api.saveDraft({
        itemId: item.id,
        dashboardId: dash.id,
        contactId: draftContactId,
        angle,
        body: draftBody.trim(),
      }),
    onSuccess: invalidate,
  });
  const deleteDraft = useMutation({
    mutationFn: async (id: number) => await api.deleteDraft({ id, dashboardId: dash.id }),
    onSuccess: invalidate,
  });
  const deleteItem = useMutation({
    mutationFn: async () => await api.deleteItem({ id: item.id, dashboardId: dash.id }),
    onSuccess: () => {
      invalidate();
      onClose();
    },
  });
  const enrich = useMutation({
    mutationFn: async (force: boolean) =>
      await api.enrichItem({ itemId: item.id, dashboardId: dash.id, force }),
    onSuccess: invalidate,
    onError: invalidate,
  });
  const clearDig = useMutation({
    mutationFn: async () => await api.clearItemDig({ itemId: item.id, dashboardId: dash.id }),
    onSuccess: invalidate,
  });
  const deleteEnrichment = useMutation({
    mutationFn: async (id: number) => await api.deleteEnrichment({ id, dashboardId: dash.id }),
    onSuccess: invalidate,
  });
  const setConfidence = useMutation({
    mutationFn: async (v: { kind: "contact" | "enrichment"; id: number; confidence: "high" | "medium" | "low" }) => await api.setEvidenceConfidence({ dashboardId: dash.id, kind: v.kind, id: v.id, confidence: v.confidence }),
    onSuccess: invalidate,
  });
  const digKind = dash.digKind || digForCategory(dash.category).kind;
  const digLabel = dash.digLabel || digForCategory(dash.category).label;
  const isContacts = digKind === "contacts";
  const digTriggered = useRef(false);
  useEffect(() => {
    if (digTriggered.current) return;
    if (item.digStatus === "idle") {
      digTriggered.current = true;
      enrich.mutate(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item.id, item.digStatus]);

  const draftContact = item.contacts.find((c) => c.id === draftContactId) ?? null;
  const scoreOf = (signalId: number) =>
    item.scores.find((s) => s.signalId === signalId)?.value ?? 0;

  const copyText = async (text: string, tag: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(tag);
      setTimeout(() => setCopied(""), 2000);
    } catch {
      setCopied("");
    }
  };

  return (
    <div className="fade-in fixed inset-0 z-40 overflow-y-auto" style={{ background: "var(--bg)" }}>
      <div className="view-enter mx-auto w-full max-w-2xl px-4 pb-16 pt-safe">
        <div className="flex items-center justify-between py-4">
          <button
            type="button"
            onClick={onClose}
            className="text-sm font-medium"
            style={{ color: "var(--accent)" }}
          >
            ← Back to the list
          </button>
          <button
            type="button"
            onClick={() => {
              if (confirmDeleteItem) {
                deleteItem.mutate();
              } else {
                setConfirmDeleteItem(true);
              }
            }}
            className="text-sm font-medium"
            style={{ color: confirmDeleteItem ? "var(--accent-text)" : "var(--dim)" }}
          >
            {confirmDeleteItem ? `Tap again to delete ${item.name}` : "Delete"}
          </button>
        </div>

        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="font-display text-3xl leading-tight" style={{ color: "var(--text)" }}>
              {item.name}
            </h2>
            {(item.detail || item.location) && (
              <p className="mt-1 text-base" style={{ color: "var(--dim)" }}>
                {[item.detail, item.location].filter(Boolean).join(" · ")}
              </p>
            )}
            {item.url && (
              <a
                href={item.url}
                target="_blank"
                rel="noreferrer"
                className="mt-1 inline-block text-sm font-medium underline"
                style={{ color: "var(--accent)" }}
              >
                Open the listing ↗
              </a>
            )}
          </div>
          <div className="text-right">
            <p
              key={item.score}
              className="pop-in font-mono2 text-4xl font-bold"
              style={{ color: scoreTone(item.score) }}
            >
              {item.score}
            </p>
            <p className="font-mono2 text-xs uppercase tracking-widest" style={{ color: "var(--dim)" }}>
              score · {item.coverage}% rated
            </p>
          </div>
        </div>

        {item.keywordHits.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-2">
            {item.keywordHits.map((k) => (
              <Chip key={k} tone="accent">✓ {k}</Chip>
            ))}
          </div>
        )}
        {item.notes && (
          <p className="mt-4 text-base leading-relaxed" style={{ color: "var(--text)" }}>
            {item.notes}
          </p>
        )}

        {isAdvancedItem && (() => { const flags = computeDisagreements(data as DashFull).filter((f) => f.itemId === item.id); const rig = rigorousInfo(item, item.score); return (<div className="mt-4 rounded-xl border-2 p-4" style={{ borderColor: "var(--accent)", background: "var(--surface)" }}><p className="font-mono2 text-xs font-bold uppercase tracking-widest" style={{ color: "var(--accent)" }}>Advanced — this item</p><p className="mt-1 text-sm" style={{ color: "var(--text)" }}>Evidence confidence: {rig.total === 0 ? "no evidence yet — dig deeper below, then tag each source high / medium / low." : `${rig.high} high · ${rig.medium} medium · ${rig.low} low${rig.untagged > 0 ? ` · ${rig.untagged} untagged` : ""}. Rigorous score (high-confidence only): ${rig.rigorousScore === null ? "unscored — no high-confidence evidence" : `${rig.rigorousScore} (standard ${item.score} × ${rig.high}/${rig.total})`} `}</p>{flags.length > 0 ? <ul className="mt-2 space-y-1">{flags.map((f, i) => <li key={i} className="text-sm" style={{ color: "var(--accent-text)" }}>⚑ {f.reason} — {f.detail}</li>)}</ul> : <p className="mt-1 text-sm" style={{ color: "var(--dim)" }}>No disagreement flags for this item right now.</p>}</div>); })()}

        <div className="mt-5 flex flex-wrap items-center gap-2">
          <span className="font-mono2 text-xs uppercase tracking-widest" style={{ color: "var(--dim)" }}>
            Status
          </span>
          {ITEM_STATUSES.map((s) => (
            <button
              key={s.value}
              type="button"
              aria-pressed={item.status === s.value}
              onClick={() => setStatus.mutate(s.value)}
              className="rounded-full border px-3 py-1.5 text-sm font-medium transition duration-200 active:scale-95"
              style={{
                borderColor: item.status === s.value ? "var(--accent)" : "var(--border)",
                background: item.status === s.value ? "var(--accent)" : "var(--surface)",
                color: item.status === s.value ? "var(--on-accent)" : "var(--text)",
                boxShadow: item.status === s.value ? "0 4px 14px var(--glow-1)" : "none",
              }}
            >
              {s.label}
            </button>
          ))}
        </div>

        <div className="mt-8">
          <SectionLabel>Score it — tap to rate each signal</SectionLabel>
          <div className="mt-3 space-y-3">
            {data.signals.map((s) => (
              <div
                key={s.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3"
                style={{ borderColor: "var(--border)", background: "var(--surface)" }}
              >
                <div className="min-w-40">
                  <p className="text-sm font-medium" style={{ color: "var(--text)" }}>
                    {s.name}{" "}
                    <span className="font-mono2 text-xs" style={{ color: "var(--accent)" }}>×{s.weight}</span>
                  </p>
                  {s.description && (
                    <p className="text-xs" style={{ color: "var(--dim)" }}>{s.description}</p>
                  )}
                </div>
                <ScoreDots
                  label={s.name}
                  value={scoreOf(s.id)}
                  onChange={(v) => setScore.mutate({ signalId: s.id, value: v })}
                />
              </div>
            ))}
            {data.signals.length === 0 && (
              <p className="text-sm" style={{ color: "var(--dim)" }}>
                This dashboard has no signals. Add some from “Edit setup” on the dashboard.
              </p>
            )}
          </div>
        </div>

        <div className="mt-10">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <SectionLabel>Dig deeper — {digLabel}</SectionLabel>
            {(item.digStatus === "done" || item.digStatus === "empty" || item.digStatus === "error") && (
              <div className="flex gap-2">
                <GhostButton onClick={() => enrich.mutate(true)}>{enrich.isPending ? <ThinkingLabel label="Finding" /> : `Re-run ${digLabel.toLowerCase()}`}</GhostButton>
                <GhostButton onClick={() => clearDig.mutate()}>Clear</GhostButton>
              </div>
            )}
          </div>
          <p className="mb-3 mt-1 text-sm" style={{ color: "var(--dim)" }}>
            {isContacts
              ? "Tier 1 is your best path in, tier 3 is a long shot. Found automatically on first open — nothing is messaged for you."
              : `${DIG_OPTIONS.find((d) => d.kind === digKind)?.hint ?? ""}. Found automatically on first open and cached after that.`}
          </p>
          {enrich.isPending && (
            <GeneratingPanel
              title={`Finding ${digLabel.toLowerCase()}`}
              detail="Searching the web and checking the sources — real results will replace these placeholders."
              rows={3}
            />
          )}
          {!enrich.isPending && item.digStatus === "empty" && (
            <p className="mb-3 text-sm" style={{ color: "var(--dim)" }} role="status">
              No {digLabel.toLowerCase()} found in the sources for this one yet — nothing was invented to fill the gap. Re-run to try again.
            </p>
          )}
          {!enrich.isPending && item.digStatus === "error" && (
            <p className="mb-3 text-sm font-medium" style={{ color: "var(--accent-text)" }} role="alert">
              Dig deeper hit a problem{item.digError ? `: ${item.digError}` : ""}. Re-run to try again.
            </p>
          )}
          {isContacts && (
          <div className="space-y-3">
            {item.contacts.map((c) => (
              <div
                key={c.id}
                className="rounded-xl border p-4"
                style={{ borderColor: "var(--border)", background: "var(--surface)" }}
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-base font-semibold" style={{ color: "var(--text)" }}>
                      {c.name}
                      <span
                        className="font-mono2 ml-2 rounded-full px-2 py-0.5 text-xs font-bold"
                        style={{ background: "var(--accent-soft)", color: "var(--accent-text)" }}
                      >
                        TIER {c.tier}
                      </span>
                      <span
                        className="font-mono2 ml-1.5 rounded-full px-2 py-0.5 text-xs font-bold"
                        style={{ background: c.verified ? "var(--good-soft)" : "var(--surface-alt)", color: c.verified ? "var(--good)" : "var(--dim)" }}
                      >
                        {c.verified ? "Verified" : "Unverified"}
                      </span>
                      {c.origin === "auto" && (
                        <span className="font-mono2 ml-1.5 rounded-full px-2 py-0.5 text-xs" style={{ background: "var(--surface-alt)", color: "var(--dim)" }}>
                          Auto-found
                        </span>
                      )}
                    </p>
                    <p className="text-sm" style={{ color: "var(--dim)" }}>
                      {[c.role, c.channel].filter(Boolean).join(" · ")}
                    </p>
                    {c.notes && (
                      <p className="mt-1 text-sm" style={{ color: "var(--text)" }}>{c.notes}</p>
                    )}
                    {c.sourceUrl && (
                      <a href={c.sourceUrl} target="_blank" rel="noreferrer" className="mt-1 inline-block text-sm font-medium underline" style={{ color: "var(--accent)" }}>
                        Source ↗
                      </a>
                    )}
                    {isAdvancedItem && <div className="mt-2"><ConfidenceSelect label="Confidence:" value={(c as { confidence?: string }).confidence ?? "medium"} onChange={(v) => setConfidence.mutate({ kind: "contact", id: c.id, confidence: v })} /></div>}
                  </div>
                  <button
                    type="button"
                    aria-label={`Remove contact ${c.name}`}
                    onClick={() => deleteContact.mutate(c.id)}
                    className="flex h-9 w-9 items-center justify-center rounded-lg border text-lg"
                    style={{ borderColor: "var(--border)", color: "var(--dim)" }}
                  >
                    ×
                  </button>
                </div>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {CONTACT_STATUSES.map((s) => (
                    <button
                      key={s.value}
                      type="button"
                      aria-pressed={c.status === s.value}
                      onClick={() => updateContact.mutate({ id: c.id, status: s.value })}
                      className="rounded-full border px-2.5 py-1 text-xs font-medium transition duration-200 active:scale-95"
                      style={{
                        borderColor: c.status === s.value ? "var(--accent)" : "var(--border)",
                        background: c.status === s.value ? "var(--accent)" : "transparent",
                        color: c.status === s.value ? "var(--on-accent)" : "var(--text)",
                      }}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
              </div>
            ))}
            {item.contacts.length === 0 && item.digStatus !== "idle" && !enrich.isPending && (
              <p className="text-sm" style={{ color: "var(--dim)" }}>
                No contacts cached yet. Re-run above, or add one by hand below.
              </p>
            )}
          </div>
          )}

          {!isContacts && (
            <div className="space-y-3">
              {item.enrichments.map((e) => (
                <div key={e.id} className="rounded-xl border p-4" style={{ borderColor: "var(--border)", background: "var(--surface)" }}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-base font-semibold" style={{ color: "var(--text)" }}>
                        {e.title}
                        <span className="font-mono2 ml-2 rounded-full px-2 py-0.5 text-xs font-bold" style={{ background: e.verified ? "var(--good-soft)" : "var(--surface-alt)", color: e.verified ? "var(--good)" : "var(--dim)" }}>
                          {e.verified ? "Verified" : "Unverified"}
                        </span>
                        {e.meta && <Chip>{e.meta}</Chip>}
                      </p>
                      {e.subtitle && <p className="text-sm font-medium" style={{ color: "var(--accent-text)" }}>{e.subtitle}</p>}
                      {e.detail && <p className="mt-1 text-sm leading-relaxed" style={{ color: "var(--text)" }}>{e.detail}</p>}
                      {e.url && (
                        <a href={e.url} target="_blank" rel="noreferrer" className="mt-1 inline-block text-sm font-medium underline" style={{ color: "var(--accent)" }}>
                          Open source ↗
                        </a>
                      )}
                      {isAdvancedItem && <div className="mt-2"><ConfidenceSelect label="Confidence:" value={(e as { confidence?: string }).confidence ?? "medium"} onChange={(v) => setConfidence.mutate({ kind: "enrichment", id: e.id, confidence: v })} /></div>}
                    </div>
                    <button type="button" aria-label={`Remove ${e.title}`} onClick={() => deleteEnrichment.mutate(e.id)} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border text-lg" style={{ borderColor: "var(--border)", color: "var(--dim)" }}>
                      ×
                    </button>
                  </div>
                </div>
              ))}
              {item.enrichments.length === 0 && item.digStatus !== "idle" && !enrich.isPending && (
                <p className="text-sm" style={{ color: "var(--dim)" }}>Nothing cached yet — Re-run above to search again.</p>
              )}
            </div>
          )}

          {isContacts && (
          <div
            className="mt-4 rounded-xl border p-4"
            style={{ borderColor: "var(--border)", background: "var(--surface)" }}
          >
            <p className="text-sm font-semibold" style={{ color: "var(--text)" }}>Add a contact by hand</p>
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              <input
                aria-label="Contact name"
                {...FIELDS.addContact.name}
                className={inputCls}
                style={inputStyle}
                value={contactName}
                onChange={(e) => setContactName(e.target.value)}
                placeholder="Name"
              />
              <input
                aria-label="Contact role"
                {...FIELDS.addContact.role}
                className={inputCls}
                style={inputStyle}
                value={contactRole}
                onChange={(e) => setContactRole(e.target.value)}
                placeholder="Role / title"
              />
              <select
                aria-label="Contact tier"
                className={inputCls}
                style={inputStyle}
                value={contactTier}
                onChange={(e) => setContactTier(Number(e.target.value))}
              >
                <option value={1}>Tier 1 — best path in</option>
                <option value={2}>Tier 2 — solid route</option>
                <option value={3}>Tier 3 — long shot</option>
              </select>
              <select
                aria-label="Contact channel"
                className={inputCls}
                style={inputStyle}
                value={contactChannel}
                onChange={(e) => setContactChannel(e.target.value)}
              >
                {CHANNELS.map((ch) => (
                  <option key={ch} value={ch}>{ch}</option>
                ))}
              </select>
            </div>
            {contactError && (
              <p className="mt-2 text-sm font-medium" style={{ color: "var(--accent-text)" }}>
                {contactError}
              </p>
            )}
            <div className="mt-3">
              <PrimaryButton
                disabled={addContact.isPending}
                onClick={() => {
                  if (!contactName.trim()) {
                    setContactError("The contact needs a name.");
                    return;
                  }
                  setContactError("");
                  addContact.mutate();
                }}
              >
                {addContact.isPending ? <ThinkingLabel label="Adding" /> : "Add contact"}
              </PrimaryButton>
            </div>
          </div>
          )}
        </div>

        {isContacts && (
        <div className="mt-10">
          <SectionLabel>Draft a message</SectionLabel>
          <p className="mb-3 mt-1 text-sm" style={{ color: "var(--dim)" }}>
            Two angles, like the team view: A leads with the trigger you spotted, B leads with
            your credibility. Edit freely — bracketed bits are yours to fill in — then copy or save.
          </p>
          <div className="flex flex-wrap gap-2">
            <select
              aria-label="Draft is for contact"
              className={inputCls}
              style={{ ...inputStyle, width: "auto" }}
              value={draftContactId ?? ""}
              onChange={(e) => setDraftContactId(e.target.value ? Number(e.target.value) : null)}
            >
              <option value="">No specific contact</option>
              {item.contacts.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
            <button
              type="button"
              aria-pressed={angle === "trigger"}
              onClick={() => setAngle("trigger")}
              className="rounded-lg border px-3 py-2 text-sm font-medium"
              style={{
                borderColor: angle === "trigger" ? "var(--accent)" : "var(--border)",
                background: angle === "trigger" ? "var(--accent)" : "var(--surface)",
                color: angle === "trigger" ? "var(--on-accent)" : "var(--text)",
              }}
            >
              A — trigger-led
            </button>
            <button
              type="button"
              aria-pressed={angle === "credibility"}
              onClick={() => setAngle("credibility")}
              className="rounded-lg border px-3 py-2 text-sm font-medium"
              style={{
                borderColor: angle === "credibility" ? "var(--accent)" : "var(--border)",
                background: angle === "credibility" ? "var(--accent)" : "var(--surface)",
                color: angle === "credibility" ? "var(--on-accent)" : "var(--text)",
              }}
            >
              B — credibility-led
            </button>
            <GhostButton
              onClick={() =>
                setDraftBody(
                  buildDraft(angle, item, draftContact?.name ?? "", dash.name, dash.purpose, dash.keywords),
                )
              }
            >
              Generate draft
            </GhostButton>
          </div>
          <textarea
            aria-label="Draft message"
            {...FIELDS.saveDraft.body}
            className={`${inputCls} mt-3 min-h-48`}
            style={inputStyle}
            value={draftBody}
            onChange={(e) => setDraftBody(e.target.value)}
            placeholder="Generate a draft, or write your own here…"
          />
          <div className="mt-3 flex flex-wrap gap-2">
            <PrimaryButton
              disabled={!draftBody.trim() || saveDraft.isPending}
              onClick={() => saveDraft.mutate()}
            >
              {saveDraft.isPending ? <ThinkingLabel label="Saving" /> : "Save draft"}
            </PrimaryButton>
            <GhostButton onClick={() => void copyText(draftBody, "current")}>
              {copied === "current" ? "Copied ✓" : "Copy draft"}
            </GhostButton>
          </div>

          {item.drafts.length > 0 && (
            <div className="mt-5 space-y-3">
              <SectionLabel>Saved drafts</SectionLabel>
              {item.drafts.map((d) => (
                <div
                  key={d.id}
                  className="rounded-xl border p-4"
                  style={{ borderColor: "var(--border)", background: "var(--surface)" }}
                >
                  <p className="font-mono2 text-xs uppercase tracking-widest" style={{ color: "var(--accent)" }}>
                    {d.angle === "trigger" ? "A — trigger-led" : "B — credibility-led"}
                    {d.contactId
                      ? ` · for ${item.contacts.find((c) => c.id === d.contactId)?.name ?? "a contact"}`
                      : ""}
                  </p>
                  <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed" style={{ color: "var(--text)" }}>
                    {d.body}
                  </p>
                  <div className="mt-3 flex gap-2">
                    <GhostButton onClick={() => void copyText(d.body, `draft-${d.id}`)}>
                      {copied === `draft-${d.id}` ? "Copied ✓" : "Copy"}
                    </GhostButton>
                    <GhostButton onClick={() => deleteDraft.mutate(d.id)}>Delete draft</GhostButton>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
        )}
      </div>
    </div>
  );
}

// ---------------- Fill / expand / refresh ----------------

function FillPanel({ data, autoFilling, autoError }: { data: DashFull; autoFilling?: boolean; autoError?: string }) {
  const queryClient = useQueryClient();
  const dash = data.dashboard;
  const [count, setCount] = useState(10);
  const [focus, setFocus] = useState("");
  const [result, setResult] = useState("");
  const [error, setError] = useState("");
  const [confirmClear, setConfirmClear] = useState(false);
  const isEmpty = data.items.length === 0;

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ["dashboard", dash.id] });
    void queryClient.invalidateQueries({ queryKey: ["dashboards"] });
  };

  const discover = useMutation({
    mutationFn: async () =>
      await api.discoverItems({ dashboardId: dash.id, count, focus: focus.trim() }),
    onSuccess: (r) => {
      setError("");
      setResult(
        `Added ${r.added} real ${dash.itemLabel.toLowerCase()}${r.added === 1 ? "" : "s"}${r.skipped > 0 ? ` · skipped ${r.skipped} duplicate${r.skipped === 1 ? "" : "s"}` : ""}: ${r.names.slice(0, 4).join(", ")}${r.names.length > 4 ? "…" : ""}`,
      );
      invalidate();
    },
    onError: (e) => {
      setResult("");
      setError(e instanceof Error ? e.message : "Search fill failed — try again.");
    },
  });
  const research = useMutation({
    mutationFn: async () =>
      await api.requestResearchFill({ dashboardId: dash.id, count, focus: focus.trim() }),
    onSuccess: (r) => {
      setError("");
      setResult(r.message);
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Could not start research."),
  });
  const clearAll = useMutation({
    mutationFn: async () => await api.clearDashboardItems({ dashboardId: dash.id }),
    onSuccess: (r) => {
      setConfirmClear(false);
      setResult(`Cleared ${r.removed} ${dash.itemLabel.toLowerCase()}s — ready to refill from scratch.`);
      invalidate();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Could not clear the list."),
  });

  const generating = Boolean(autoFilling || discover.isPending);
  return (
    <div
      className={`rounded-xl border p-4 sm:p-5 ${generating ? "thinking-panel" : ""}`}
      style={{
        borderColor: generating ? "var(--accent)" : "var(--border)",
        background: "var(--surface)",
        boxShadow: autoFilling ? "0 10px 32px var(--glow-2)" : "none",
      }}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-display text-xl" style={{ color: "var(--text)" }}>
          {autoFilling ? (
            <span className="inline-flex items-center gap-2">
              Finding your first 10
              <ThinkingDots />
            </span>
          ) : discover.isPending ? (
            <span className="inline-flex items-center gap-2">
              Searching the web
              <ThinkingDots />
            </span>
          ) : (
            "Expand or refresh this list"
          )}
        </h3>
        <span className="font-mono2 text-xs uppercase tracking-widest" style={{ color: "var(--accent)" }}>
          {dash.autoFillEnabled ? "Auto-fill on" : "Auto-fill off"} · real web results
        </span>
      </div>
      {generating && <ThinkingProgress className="mt-3" />}
      {autoFilling ? (
        <p className="mt-1.5 text-sm leading-relaxed" style={{ color: "var(--dim)" }} role="status">
          This dashboard fills itself — searching the web for real {dash.itemLabel.toLowerCase()}s matching “{dash.purpose || dash.name}” and scoring them against your signals. No button to press; keep this screen open, usually under a minute.
        </p>
      ) : autoError ? (
        <p className="mt-1.5 text-sm leading-relaxed" style={{ color: "var(--accent-text)" }} role="alert">
          Auto-fill tried and came up short: {autoError} Use Expand below to try again with a focus phrase.
        </p>
      ) : (
        <p className="mt-1.5 text-sm leading-relaxed" style={{ color: "var(--dim)" }}>
          Your first 10 arrive automatically on a new dashboard. From here you can expand the list or refresh it with newer finds — this searches the live web for real{" "}
          {dash.itemLabel.toLowerCase()}s matching “{dash.purpose || dash.name}”, scores each one against your signals, and skips anything already tracked.
        </p>
      )}
      <div className="mt-4 flex flex-col gap-2 sm:flex-row">
        <input
          aria-label="Optional focus for this fill"
          {...FIELDS.discoverItems.focus}
          className={`${inputCls} flex-1`}
          style={inputStyle}
          value={focus}
          onChange={(e) => setFocus(e.target.value)}
          placeholder="Optional focus — e.g. remote only, posted this week, Texas…"
        />
        <select
          aria-label="How many items to find"
          className={inputCls}
          style={{ ...inputStyle, width: "auto" }}
          value={count}
          onChange={(e) => setCount(Number(e.target.value))}
        >
          <option value={5}>Find 5</option>
          <option value={10}>Find 10</option>
          <option value={15}>Find 15</option>
        </select>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <PrimaryButton disabled={discover.isPending || autoFilling} onClick={() => discover.mutate()}>
          {discover.isPending ? (
            <ThinkingLabel label="Searching the web" />
          ) : autoFilling ? (
            <ThinkingLabel label="Finding your first 10" />
          ) : isEmpty ? (
            `Find ${count} real ${dash.itemLabel.toLowerCase()}s`
          ) : (
            `Find ${count} more`
          )}
        </PrimaryButton>
        <GhostButton onClick={() => research.mutate()}>
          {research.isPending ? <ThinkingLabel label="Starting" /> : "Deep research in background"}
        </GhostButton>
        {data.items.length > 0 && (
          <button
            type="button"
            onClick={() => {
              if (confirmClear) {
                clearAll.mutate();
              } else {
                setConfirmClear(true);
              }
            }}
            className="rounded-lg border px-3 py-2 text-sm font-medium"
            style={{
              borderColor: confirmClear ? "var(--accent)" : "var(--border)",
              color: confirmClear ? "var(--accent-text)" : "var(--dim)",
              background: confirmClear ? "var(--accent-soft)" : "transparent",
            }}
          >
            {confirmClear
              ? `Tap again to remove all ${data.items.length} and start over`
              : "Start over (clear all)"}
          </button>
        )}
      </div>
      {discover.isPending && (
        <div className="mt-3">
          <GeneratingPanel
            title="Generating your list"
            detail={`Searching, reading the results, and scoring against your ${data.signals.length} signals — this usually takes under a minute. Keep this screen open.`}
            rows={3}
          />
        </div>
      )}
      {autoFilling && !discover.isPending && (
        <div className="mt-3" aria-hidden="true">
          <div className="space-y-2">
            {[0, 1, 2].map((i) => (
              <div key={i} className="rounded-lg border p-3" style={{ borderColor: "var(--border)" }}>
                <div className="shimmer h-3.5 rounded-full" style={{ width: `${74 - i * 11}%` }} />
                <div className="shimmer mt-2 h-3 rounded-full" style={{ width: `${46 + i * 9}%` }} />
              </div>
            ))}
          </div>
        </div>
      )}
      {result && (
        <p className="pop-in mt-3 text-sm font-medium" style={{ color: "var(--good)" }} role="status">
          ✓ {result}
        </p>
      )}
      {error && (
        <p className="mt-3 text-sm font-medium" style={{ color: "var(--accent-text)" }} role="alert">
          {error}
        </p>
      )}
      <p className="mt-3 text-xs leading-relaxed" style={{ color: "var(--dim)" }}>
        Quick fill uses search snippets, so open each item's link to verify before you act on it.
        Deep research opens the full pages first and saves its finds here in the background —
        best for a bigger, more careful refresh.
      </p>
    </div>
  );
}

// ---------------- Dashboard view ----------------

function SetupEditor({ data, onClose }: { data: DashFull; onClose: () => void }) {
  const queryClient = useQueryClient();
  const dash = data.dashboard;
  const [name, setName] = useState(dash.name);
  const [purpose, setPurpose] = useState(dash.purpose);
  const [keywords, setKeywords] = useState<string[]>(dash.keywords);
  const [autoFillEnabled, setAutoFillEnabled] = useState(dash.autoFillEnabled);
  const [visibility, setVisibility] = useState<"sample" | "private">(
    (dash as { visibility?: string }).visibility === "sample" ? "sample" : "private",
  );
  const [digKind, setDigKind] = useState(dash.digKind || digForCategory(dash.category).kind);
  const [newSignal, setNewSignal] = useState("");
  const [error, setError] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ["dashboard", dash.id] });
    void queryClient.invalidateQueries({ queryKey: ["dashboards"] });
  };

  const save = useMutation({
    mutationFn: async () =>
      await api.updateDashboard({
        id: dash.id,
        name: name.trim(),
        purpose: purpose.trim(),
        keywords,
        autoFillEnabled,
        visibility,
        digKind,
        digLabel: DIG_OPTIONS.find((d) => d.kind === digKind)?.label ?? dash.digLabel,
      }),
    onSuccess: () => {
      invalidate();
      onClose();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Could not save."),
  });
  const updateSignal = useMutation({
    mutationFn: async (v: { id: number; weight?: number; name?: string }) =>
      await api.updateSignal({ dashboardId: dash.id, ...v }),
    onSuccess: invalidate,
  });
  const addSignal = useMutation({
    mutationFn: async () =>
      await api.addSignal({ dashboardId: dash.id, name: newSignal.trim(), weight: 3 }),
    onSuccess: () => {
      setNewSignal("");
      invalidate();
    },
  });
  const deleteSignal = useMutation({
    mutationFn: async (id: number) => await api.deleteSignal({ id, dashboardId: dash.id }),
    onSuccess: invalidate,
  });
  const deleteDash = useMutation({
    mutationFn: async () => await api.deleteDashboard({ id: dash.id }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["dashboards"] });
      onClose();
    },
  });

  return (
    <div
      className="rounded-xl border p-4 sm:p-5"
      style={{ borderColor: "var(--accent)", background: "var(--surface)" }}
    >
      <div className="flex items-center justify-between">
        <h3 className="font-display text-xl" style={{ color: "var(--text)" }}>Edit setup</h3>
        <button
          type="button"
          aria-label="Close setup editor"
          onClick={onClose}
          className="flex h-9 w-9 items-center justify-center rounded-lg border text-lg"
          style={{ borderColor: "var(--border)", color: "var(--dim)" }}
        >
          ×
        </button>
      </div>
      <div className="mt-4 space-y-4">
        <div>
          <label htmlFor="edit-name" className="text-sm font-semibold" style={{ color: "var(--text)" }}>
            Name
          </label>
          <input
            id="edit-name"
            {...FIELDS.updateDashboard.name}
            className={`${inputCls} mt-1`}
            style={inputStyle}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </div>
        <div>
          <label htmlFor="edit-purpose" className="text-sm font-semibold" style={{ color: "var(--text)" }}>
            What a great find looks like
          </label>
          <textarea
            id="edit-purpose"
            {...FIELDS.updateDashboard.purpose}
            className={`${inputCls} mt-1 min-h-20`}
            style={inputStyle}
            value={purpose}
            onChange={(e) => setPurpose(e.target.value)}
          />
        </div>
        <div>
          <SectionLabel>Automatic fill</SectionLabel>
          <label className="mt-2 flex cursor-pointer items-center justify-between gap-3 rounded-xl border p-3" style={{ borderColor: "var(--border)", background: "var(--surface-alt)" }}>
            <span>
              <span className="block text-sm font-semibold" style={{ color: "var(--text)" }}>Auto-fill on open</span>
              <span className="block text-xs" style={{ color: "var(--dim)" }}>A never-filled empty dashboard finds its first 10 by itself. It never re-runs on every open.</span>
            </span>
            <input type="checkbox" aria-label="Auto-fill on open" checked={autoFillEnabled} onChange={(e) => setAutoFillEnabled(e.target.checked)} className="h-6 w-6 shrink-0" style={{ accentColor: "var(--accent)" }} />
          </label>
        </div>
        <div>
          <SectionLabel>Visibility</SectionLabel>
          <div className="mt-2 grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Dashboard visibility">
            <button
              type="button"
              role="radio"
              aria-checked={visibility === "private"}
              onClick={() => setVisibility("private")}
              className="rounded-xl border p-3 text-left"
              style={{ borderColor: visibility === "private" ? "var(--accent)" : "var(--border)", background: visibility === "private" ? "var(--accent-soft)" : "var(--surface-alt)" }}
            >
              <span className="block text-sm font-semibold" style={{ color: "var(--text)" }}>🔒 Private - not in gallery</span>
              <span className="mt-0.5 block text-xs leading-relaxed" style={{ color: "var(--dim)" }}>Only in Your Dashboards. This is the default for every new dashboard.</span>
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={visibility === "sample"}
              onClick={() => setVisibility("sample")}
              className="rounded-xl border p-3 text-left"
              style={{ borderColor: visibility === "sample" ? "var(--accent)" : "var(--border)", background: visibility === "sample" ? "var(--accent-soft)" : "var(--surface-alt)" }}
            >
              <span className="block text-sm font-semibold" style={{ color: "var(--text)" }}>✦ Sample - in gallery</span>
              <span className="mt-0.5 block text-xs leading-relaxed" style={{ color: "var(--dim)" }}>Shown in the public Dashboardify for anyone to explore read-only. No editing from the gallery.</span>
            </button>
          </div>
          <p className="mt-1 text-xs" style={{ color: "var(--dim)" }}>Switching to Sample does not change any items or scores — it only controls whether this dashboard appears in the gallery.</p>
        </div>
        <div>
          <label htmlFor="edit-dig" className="text-sm font-semibold" style={{ color: "var(--text)" }}>
            Dig deeper finds… (when you open a {dash.itemLabel.toLowerCase()})
          </label>
          <select id="edit-dig" aria-label="Dig deeper type" className={`${inputCls} mt-1`} style={inputStyle} value={digKind} onChange={(e) => setDigKind(e.target.value)}>
            {DIG_OPTIONS.map((d) => (
              <option key={d.kind} value={d.kind}>{d.label} — {d.hint}</option>
            ))}
          </select>
          <p className="mt-1 text-xs" style={{ color: "var(--dim)" }}>Set from the category at setup; change it here if this dashboard needs a different second search. Existing cached results stay until you clear them on an item.</p>
        </div>
        <div>
          <SectionLabel>Keywords</SectionLabel>
          <div className="mt-2">
            <KeywordEditor keywords={keywords} setKeywords={setKeywords} label="New keyword" />
          </div>
        </div>
        <div>
          <SectionLabel>Signals &amp; weights</SectionLabel>
          <div className="mt-2 space-y-2">
            {data.signals.map((s) => (
              <div key={s.id} className="flex items-center gap-3">
                <span className="min-w-28 flex-1 text-sm font-medium" style={{ color: "var(--text)" }}>
                  {s.name}
                </span>
                <input
                  type="range"
                  min={1}
                  max={5}
                  step={1}
                  aria-label={`Weight for ${s.name}`}
                  className="weight-slider w-28 sm:w-40"
                  value={s.weight}
                  onChange={(e) => updateSignal.mutate({ id: s.id, weight: Number(e.target.value) })}
                />
                <span className="font-mono2 w-5 text-center font-bold" style={{ color: "var(--accent)" }}>
                  {s.weight}
                </span>
                <button
                  type="button"
                  aria-label={`Remove signal ${s.name}`}
                  onClick={() => deleteSignal.mutate(s.id)}
                  className="flex h-9 w-9 items-center justify-center rounded-lg border text-lg"
                  style={{ borderColor: "var(--border)", color: "var(--dim)" }}
                >
                  ×
                </button>
              </div>
            ))}
          </div>
          <div className="mt-3 flex gap-2">
            <input
              aria-label="New signal name"
              {...FIELDS.addSignal.name}
              className={inputCls}
              style={inputStyle}
              value={newSignal}
              onChange={(e) => setNewSignal(e.target.value)}
              placeholder="New signal name"
            />
            <PrimaryButton
              disabled={!newSignal.trim() || addSignal.isPending}
              onClick={() => addSignal.mutate()}
            >
              Add
            </PrimaryButton>
          </div>
        </div>
      </div>
      {error && (
        <p className="mt-3 text-sm font-medium" style={{ color: "var(--accent-text)" }}>{error}</p>
      )}
      <div className="mt-5 flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => {
            if (confirmDelete) {
              deleteDash.mutate();
            } else {
              setConfirmDelete(true);
            }
          }}
          className="rounded-lg border px-3 py-2 text-sm font-medium"
          style={{
            borderColor: confirmDelete ? "var(--accent)" : "var(--border)",
            color: confirmDelete ? "var(--accent-text)" : "var(--dim)",
            background: confirmDelete ? "var(--accent-soft)" : "transparent",
          }}
        >
          {confirmDelete ? "Tap again to delete this dashboard" : "Delete dashboard"}
        </button>
        <div className="flex gap-2">
          <GhostButton onClick={onClose}>Cancel</GhostButton>
          <PrimaryButton
            disabled={save.isPending}
            onClick={() => {
              if (!name.trim()) {
                setError("The dashboard needs a name.");
                return;
              }
              setError("");
              save.mutate();
            }}
          >
            {save.isPending ? <ThinkingLabel label="Saving" /> : "Save setup"}
          </PrimaryButton>
        </div>
      </div>
    </div>
  );
}

// ---------------- Advanced Mode panel ----------------
function AdvancedPanel({ data, activeWeights, rigorousOn, setRigorousOn, onOpenItem }: { data: DashFull; activeWeights: Record<number, number>; rigorousOn: boolean; setRigorousOn: (v: boolean) => void; onOpenItem: (id: number) => void }) {
  const queryClient = useQueryClient();
  const dash = data.dashboard;
  const [tab, setTab] = useState<"sensitivity" | "disagreements" | "drift" | "devil">("sensitivity");
  const advQ = useQuery({ queryKey: ["advanced", dash.id], queryFn: () => api.getAdvancedData({ dashboardId: dash.id }), enabled: dash.advancedEnabled });
  const sensitivity = computeSensitivity(data.items, data.signals, activeWeights);
  const disagreements = computeDisagreements(data);
  const queuedIds = new Set((advQ.data?.reviewQueue ?? []).filter((r) => r.status === "queued").map((r) => `${r.itemId}:${r.reason}`));
  const queueMut = useMutation({ mutationFn: async (f: AdvFlag) => await api.addToReviewQueue({ dashboardId: dash.id, itemId: f.itemId, reason: f.reason, detail: f.detail }), onSuccess: () => { void queryClient.invalidateQueries({ queryKey: ["advanced", dash.id] }); } });
  const queueUpdate = useMutation({ mutationFn: async (v: { id: number; status: "dismissed" | "resolved" }) => await api.updateReviewQueue({ id: v.id, dashboardId: dash.id, status: v.status }), onSuccess: () => { void queryClient.invalidateQueries({ queryKey: ["advanced", dash.id] }); } });
  const devil = useMutation({ mutationFn: async () => await api.suggestMissingCriteria({ dashboardId: dash.id }) });
  const addSignalMut = useMutation({ mutationFn: async (s: { name: string; description: string; weight: number }) => await api.addSignal({ dashboardId: dash.id, name: s.name, description: s.description, weight: s.weight }), onSuccess: () => { void queryClient.invalidateQueries({ queryKey: ["dashboard", dash.id] }); void queryClient.invalidateQueries({ queryKey: ["advanced", dash.id] }); } });
  const history = advQ.data?.history ?? [];
  const realChanges = history.filter((h) => h.oldWeight !== h.newWeight);
  const tabs = [
    { id: "sensitivity" as const, label: "Sensitivity" },
    { id: "disagreements" as const, label: `Disagreements${disagreements.length ? ` (${disagreements.length})` : ""}` },
    { id: "drift" as const, label: "Drift timeline" },
    { id: "devil" as const, label: "Devil's advocate" },
  ];
  return (
    <div className="mt-6 rounded-2xl border-2 p-4 sm:p-5" style={{ borderColor: "var(--accent)", background: "var(--surface)" }} data-testid="advanced-panel">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="font-mono2 text-xs font-bold uppercase tracking-widest" style={{ color: "var(--accent)" }}>Advanced Mode — experimental</p>
          <h3 className="font-display mt-1 text-2xl" style={{ color: "var(--text)" }}>Try the new decision tools</h3>
          <p className="mt-1 max-w-xl text-sm leading-relaxed" style={{ color: "var(--dim)" }}>Standard mode is untouched underneath. Everything here is computed from your real scores and evidence in this dashboard — turn Advanced off above and it all disappears.</p>
        </div>
        <label className="flex cursor-pointer items-center gap-2 rounded-full border px-3 py-2 text-sm font-semibold" style={{ borderColor: "var(--border)", background: rigorousOn ? "var(--accent)" : "var(--surface-alt)", color: rigorousOn ? "var(--on-accent)" : "var(--text)" }}>
          <input type="checkbox" aria-label="Rigorous mode — only high-confidence evidence counts" checked={rigorousOn} onChange={(e) => setRigorousOn(e.target.checked)} className="h-4 w-4" style={{ accentColor: "var(--accent)" }} />
          Rigorous mode {rigorousOn ? "ON" : "off"}
        </label>
      </div>
      {rigorousOn && <p className="mt-3 rounded-lg px-3 py-2 text-sm" style={{ background: "var(--accent-soft)", color: "var(--accent-text)" }} role="status">Rigorous is on: each score below is recomputed from high-confidence evidence only — standard score × (high-confidence evidence ÷ all evidence). Medium, low and untagged evidence count for nothing. Items with no high-confidence evidence are shown as unscored (—) and sort to the bottom. Tag evidence confidence by opening an item.</p>}
      <div className="mt-4 flex flex-wrap gap-1.5" role="tablist" aria-label="Advanced tools">
        {tabs.map((t) => (
          <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)} className="rounded-full border px-3 py-1.5 text-sm font-medium" style={{ borderColor: tab === t.id ? "var(--accent)" : "var(--border)", background: tab === t.id ? "var(--accent)" : "transparent", color: tab === t.id ? "var(--on-accent)" : "var(--text)" }}>{t.label}</button>
        ))}
      </div>

      {tab === "sensitivity" && (
        <div className="mt-4">
          <SectionLabel>Which criteria are volatile?</SectionLabel>
          <p className="mt-1 text-sm" style={{ color: "var(--dim)" }}>We nudge each weight ±1 and watch the top 5. A volatile criterion reshuffles the leaders with a small nudge — handle it with care in What-if above.</p>
          <div className="mt-3 space-y-2">
            {sensitivity.perSignal.map((s) => (
              <div key={s.signalId} className="flex items-center gap-3 rounded-lg border p-3" style={{ borderColor: s.label === "High" ? "var(--accent)" : "var(--border)", background: s.label === "High" ? "var(--accent-soft)" : "var(--surface-alt)" }}>
                <span className="min-w-28 flex-1 text-sm font-semibold" style={{ color: "var(--text)" }}>{s.name}</span>
                <span className="hidden h-2 flex-1 overflow-hidden rounded-full sm:block" style={{ background: "var(--border)" }}><span className="block h-full rounded-full" style={{ width: `${Math.min(100, s.changes * 22)}%`, background: s.label === "High" ? "var(--accent)" : s.label === "Medium" ? "var(--glow-2)" : "var(--good)" }} /></span>
                <span className="font-mono2 rounded-full px-2 py-0.5 text-xs font-bold" style={{ background: s.label === "High" ? "var(--accent)" : "var(--surface)", color: s.label === "High" ? "var(--on-accent)" : "var(--text)" }}>{s.label} volatility · {s.changes} top-5 change{s.changes === 1 ? "" : "s"}</span>
              </div>
            ))}
            {data.signals.length === 0 && <p className="text-sm" style={{ color: "var(--dim)" }}>No signals yet — add signals in Edit setup to see sensitivity.</p>}
          </div>
          {sensitivity.unstableItems.length > 0 && (
            <div className="mt-4"><SectionLabel>Rank-unstable items</SectionLabel><div className="mt-2 flex flex-wrap gap-2">{sensitivity.unstableItems.map((u) => (<button key={u.id} type="button" onClick={() => onOpenItem(u.id)} className="rounded-full border px-3 py-1.5 text-sm font-medium" style={{ borderColor: "var(--accent)", color: "var(--accent-text)", background: "var(--accent-soft)" }}>⚠ {u.name} — rank shifts easily</button>))}</div></div>
          )}
        </div>
      )}

      {tab === "disagreements" && (
        <div className="mt-4">
          <SectionLabel>Flags from your own evidence &amp; scoring pattern</SectionLabel>
          <p className="mt-1 text-sm" style={{ color: "var(--dim)" }}>Computed live from this dashboard: mixed verification, conflicting confidence, outliers versus how you usually score, split profiles, and strong scores on thin evidence. Queue anything worth a human second look.</p>
          <div className="mt-3 space-y-2">
            {disagreements.map((f, i) => {
              const key = `${f.itemId}:${f.reason}`;
              const queued = queuedIds.has(key);
              return (<div key={i} className="rounded-lg border p-3" style={{ borderColor: f.severity === "high" ? "var(--accent)" : "var(--border)", background: "var(--surface)" }}><div className="flex flex-wrap items-start justify-between gap-2"><div className="min-w-0"><p className="text-sm font-semibold" style={{ color: "var(--text)" }}>{f.itemName} — {f.reason}</p><p className="mt-0.5 text-sm" style={{ color: "var(--dim)" }}>{f.detail}</p></div><div className="flex gap-1.5"><button type="button" onClick={() => onOpenItem(f.itemId)} className="rounded-lg border px-2.5 py-1.5 text-xs font-medium" style={{ borderColor: "var(--border)" }}>Open</button><button type="button" disabled={queued || queueMut.isPending} onClick={() => queueMut.mutate(f)} className="rounded-lg px-2.5 py-1.5 text-xs font-semibold disabled:opacity-50" style={{ background: queued ? "var(--good-soft)" : "var(--accent)", color: queued ? "var(--good)" : "var(--on-accent)" }}>{queued ? "In queue ✓" : "Queue for review"}</button></div></div></div>);
            })}
            {disagreements.length === 0 && <p className="text-sm" style={{ color: "var(--dim)" }}>No disagreements detected in the current scores and evidence. As you add more items and evidence, conflicts will surface here automatically.</p>}
          </div>
          <div className="mt-5"><SectionLabel>Review queue ({(advQ.data?.reviewQueue ?? []).filter((r) => r.status === "queued").length} waiting)</SectionLabel><div className="mt-2 space-y-2">{(advQ.data?.reviewQueue ?? []).filter((r) => r.status === "queued").map((r) => (<div key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3" style={{ borderColor: "var(--border)", background: "var(--surface-alt)" }}><div><p className="text-sm font-semibold" style={{ color: "var(--text)" }}>{r.itemName} — {r.reason}</p>{r.detail && <p className="text-xs" style={{ color: "var(--dim)" }}>{r.detail}</p>}<p className="text-xs" style={{ color: "var(--dim)" }}>{new Date(r.createdAt).toLocaleDateString()}</p></div><div className="flex gap-1.5"><button type="button" onClick={() => onOpenItem(r.itemId)} className="rounded-lg border px-2.5 py-1.5 text-xs font-medium" style={{ borderColor: "var(--border)", background: "var(--surface)" }}>Review</button><button type="button" onClick={() => queueUpdate.mutate({ id: r.id, status: "resolved" })} className="rounded-lg border px-2.5 py-1.5 text-xs font-medium" style={{ borderColor: "var(--border)", background: "var(--surface)" }}>Resolve</button><button type="button" onClick={() => queueUpdate.mutate({ id: r.id, status: "dismissed" })} className="rounded-lg border px-2.5 py-1.5 text-xs font-medium" style={{ borderColor: "var(--border)", background: "var(--surface)" }}>Dismiss</button></div></div>))}{(advQ.data?.reviewQueue ?? []).filter((r) => r.status === "queued").length === 0 && <p className="text-sm" style={{ color: "var(--dim)" }}>Queue is empty — queue a flag above and it will wait for you here.</p>}</div></div>
        </div>
      )}

      {tab === "drift" && (
        <div className="mt-4">
          <SectionLabel>How your rubric has drifted</SectionLabel>
          <p className="mt-1 text-sm" style={{ color: "var(--dim)" }}>Every time you keep new What-if weights or edit a signal in Setup, the change is logged here. This is your criteria-drift timeline for this dashboard.</p>
          {advQ.isPending ? <p className="mt-3 text-sm" style={{ color: "var(--dim)" }}>Loading history…</p> : realChanges.length === 0 ? (<div className="mt-3 rounded-lg border border-dashed p-4" style={{ borderColor: "var(--border)" }}><p className="text-sm font-medium" style={{ color: "var(--text)" }}>Baseline recorded — no weight changes yet</p><p className="mt-1 text-sm" style={{ color: "var(--dim)" }}>Current weights are your starting point: {data.signals.map((s) => `${s.name} ×${s.weight}`).join(" · ") || "no signals"}. Drag What-if above and tap “Keep these weights” — the drift will appear here.</p></div>) : (<ol className="mt-3 space-y-0 border-l-2 pl-4" style={{ borderColor: "var(--accent)" }}>{realChanges.map((h) => (<li key={h.id} className="relative pb-4"><span aria-hidden className="absolute -left-[21px] top-1 h-2.5 w-2.5 rounded-full" style={{ background: "var(--accent)" }} /><p className="text-sm font-semibold" style={{ color: "var(--text)" }}>{h.signalName}: ×{h.oldWeight} → ×{h.newWeight} <span style={{ color: h.newWeight > h.oldWeight ? "var(--good)" : "var(--accent-text)" }}>{h.newWeight > h.oldWeight ? "↑ weighted more" : "↓ weighted less"}</span></p><p className="text-xs" style={{ color: "var(--dim)" }}>{new Date(h.createdAt).toLocaleString()}</p></li>))}</ol>)}
          {history.length > 0 && <p className="mt-2 text-xs" style={{ color: "var(--dim)" }}>{history.length} entr{history.length === 1 ? "y" : "ies"} including the baseline snapshot.</p>}
        </div>
      )}

      {tab === "devil" && (
        <div className="mt-4">
          <SectionLabel>Devil&apos;s advocate — criteria you haven&apos;t defined</SectionLabel>
          <p className="mt-1 text-sm" style={{ color: "var(--dim)" }}>Derived from the actual items in this dashboard, not a generic list. Add one and it becomes a real signal you can score against.</p>
          <div className="mt-3"><PrimaryButton disabled={devil.isPending || data.items.length === 0} onClick={() => devil.mutate()}>{devil.isPending ? <ThinkingLabel label="Thinking like a sceptic" /> : devil.data ? "Suggest again" : "Ask the devil's advocate"}</PrimaryButton>{data.items.length === 0 && <p className="mt-2 text-sm" style={{ color: "var(--dim)" }}>Add items first — the suggestions are derived from them.</p>}{devil.error && <p className="mt-2 text-sm" style={{ color: "var(--accent-text)" }}>{devil.error instanceof Error ? devil.error.message : "Could not suggest right now."}</p>}</div>
          {devil.isPending && <div className="mt-3"><GeneratingPanel title="Reading your items for blind spots" detail="Comparing what you track against the signals you defined — looking for the missing angle." rows={2} /></div>}
          {devil.data && (<div className="mt-3 space-y-2">{devil.data.suggestions.map((s, i) => (<div key={i} className="rounded-lg border p-3" style={{ borderColor: "var(--border)", background: "var(--surface)" }}><div className="flex flex-wrap items-start justify-between gap-2"><div><p className="text-sm font-semibold" style={{ color: "var(--text)" }}>{s.name} <span className="font-mono2 text-xs" style={{ color: "var(--accent)" }}>suggested ×{s.weight}</span></p><p className="mt-0.5 text-sm" style={{ color: "var(--text)" }}>{s.description}</p><p className="mt-0.5 text-xs italic" style={{ color: "var(--dim)" }}>Why: {s.rationale}</p></div><PrimaryButton disabled={addSignalMut.isPending} onClick={() => addSignalMut.mutate(s)}>Add as signal</PrimaryButton></div></div>))}{addSignalMut.isSuccess && <p className="text-sm font-medium" style={{ color: "var(--good)" }} role="status">✓ Added — find it in Edit setup and in every item&apos;s scoring.</p>}</div>)}
        </div>
      )}
    </div>
  );
}

function DashboardView({ id, onBack }: { id: number; onBack: () => void }) {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [sort, setSort] = useState("score");
  const [showAdd, setShowAdd] = useState(false);
  const [showSetup, setShowSetup] = useState(false);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [weights, setWeights] = useState<Record<number, number> | null>(null);
  const [rigorousOn, setRigorousOn] = useState(false);

  const q = useQuery({
    queryKey: ["dashboard", id],
    queryFn: () => api.getDashboard({ id }),
  });

  const saveWeights = useMutation({
    mutationFn: async (w: Record<number, number>) => {
      for (const [sid, weight] of Object.entries(w)) {
        await api.updateSignal({ id: Number(sid), dashboardId: id, weight });
      }
      return { ok: true as const };
    },
    onSuccess: () => {
      setWeights(null);
      void queryClient.invalidateQueries({ queryKey: ["dashboard", id] });
      void queryClient.invalidateQueries({ queryKey: ["advanced", id] });
    },
  });

  const [autoError, setAutoError] = useState("");
  const autoTriggered = useRef(false);
  const autoDiscover = useMutation({
    mutationFn: async () => await api.discoverItems({ dashboardId: id, count: 10, focus: "" }),
    onSuccess: () => {
      setAutoError("");
      void queryClient.invalidateQueries({ queryKey: ["dashboard", id] });
      void queryClient.invalidateQueries({ queryKey: ["dashboards"] });
    },
    onError: (e) => {
      setAutoError(e instanceof Error ? e.message : "Auto-fill failed.");
      void queryClient.invalidateQueries({ queryKey: ["dashboard", id] });
    },
  });
  const setAutoFill = useMutation({
    mutationFn: async (enabled: boolean) => await api.setAutoFill({ id, enabled }),
    onSuccess: () => {
      autoTriggered.current = false;
      void queryClient.invalidateQueries({ queryKey: ["dashboard", id] });
      void queryClient.invalidateQueries({ queryKey: ["dashboards"] });
    },
  });
  const setAdvanced = useMutation({
    mutationFn: async (enabled: boolean) => await api.setAdvancedMode({ id, enabled }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["dashboard", id] });
      void queryClient.invalidateQueries({ queryKey: ["dashboards"] });
      void queryClient.invalidateQueries({ queryKey: ["advanced", id] });
    },
  });
  const setVisibility = useMutation({
    mutationFn: async (visibility: "sample" | "private") => await api.setVisibility({ id, visibility }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["dashboard", id] });
      void queryClient.invalidateQueries({ queryKey: ["dashboards"] });
      void queryClient.invalidateQueries({ queryKey: ["samples"] });
    },
  });

  useEffect(() => {
    if (!q.data || autoTriggered.current) return;
    const d = q.data.dashboard;
    if (d.autoFillEnabled && !d.hasAutoFilled && q.data.items.length === 0) {
      autoTriggered.current = true;
      autoDiscover.mutate();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q.data?.dashboard.id, q.data?.dashboard.hasAutoFilled, q.data?.dashboard.autoFillEnabled, q.data?.items.length]);

  if (q.isPending) {
    return (
      <div className="mx-auto w-full max-w-3xl px-4 py-10">
        <div className="flex flex-col items-center text-center" role="status" aria-live="polite">
          <span
            aria-hidden="true"
            className="flex h-14 w-14 items-center justify-center rounded-full"
            style={{ background: "var(--accent-soft)", color: "var(--accent-text)" }}
          >
            <ThinkingSpinner size={28} />
          </span>
          <p className="mt-4 flex items-center text-base font-medium" style={{ color: "var(--text)" }}>
            Loading your dashboard
            <ThinkingDots />
          </p>
          <p className="mt-1 text-sm" style={{ color: "var(--dim)" }}>
            Pulling your list, scores and signals together.
          </p>
        </div>
        <div className="mt-8 space-y-3" aria-hidden="true">
          <div className="shimmer h-8 w-2/5 rounded-lg" />
          <div className="shimmer h-4 w-3/5 rounded-full" />
          <ThinkingProgress className="mt-4" />
          {[0, 1, 2].map((i) => (
            <div key={i} className="rounded-xl border p-4" style={{ borderColor: "var(--border)", background: "var(--surface)" }}>
              <div className="shimmer h-4 rounded-full" style={{ width: `${68 - i * 9}%` }} />
              <div className="shimmer mt-2 h-3.5 rounded-full" style={{ width: `${44 + i * 10}%` }} />
            </div>
          ))}
        </div>
      </div>
    );
  }
  if (q.error || !q.data) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16 text-center">
        <p style={{ color: "var(--accent-text)" }}>
          {q.error instanceof Error ? q.error.message : "This dashboard could not be loaded."}
        </p>
        <div className="mt-4">
          <GhostButton onClick={onBack}>← Your Dashboards</GhostButton>
        </div>
      </div>
    );
  }

  const data = q.data;
  const dash = data.dashboard;
  const activeWeights: Record<number, number> =
    weights ?? Object.fromEntries(data.signals.map((s) => [s.id, s.weight]));
  const weightsDirty =
    weights !== null &&
    data.signals.some((s) => (weights[s.id] ?? s.weight) !== s.weight);

  const isAdvanced = dash.advancedEnabled;
  const sensitivityForList = isAdvanced ? computeSensitivity(data.items, data.signals, activeWeights) : null;
  const disagreementsForList = isAdvanced ? computeDisagreements(data) : [];
  const disagreementItemIds = new Set(disagreementsForList.map((f) => f.itemId));
  const scored = data.items.map((it) => {
    const base = previewScore(it, data.signals, activeWeights);
    const rig = rigorousInfo(it, base);
    const rigScore = rig.rigorousScore; // number | null — null = unscored in rigorous mode
    return {
      item: it,
      displayScore: (isAdvanced && rigorousOn ? rigScore : base) as number | null,
      sortScore: isAdvanced && rigorousOn ? (rigScore ?? -1) : base,
      baseScore: base,
      rig,
    };
  });
  const filtered = scored.filter(({ item }) => {
    if (statusFilter !== "all" && item.status !== statusFilter) return false;
    if (search.trim()) {
      const hay = `${item.name} ${item.detail} ${item.location} ${item.notes}`.toLowerCase();
      if (!hay.includes(search.trim().toLowerCase())) return false;
    }
    return true;
  });
  filtered.sort((a, b) => {
    if (sort === "name") return a.item.name.localeCompare(b.item.name);
    if (sort === "newest") return b.item.id - a.item.id;
    return b.sortScore - a.sortScore || b.item.id - a.item.id;
  });

  const totalContacts = data.items.reduce((n, i) => n + i.contacts.length, 0);
  const totalDig = data.items.reduce((n, i) => n + i.contacts.length + i.enrichments.length, 0);
  const digLabel = dash.digLabel || digForCategory(dash.category).label;
  const isContactsDash = (dash.digKind || digForCategory(dash.category).kind) === "contacts";
  const awaiting = data.items.reduce(
    (n, i) => n + i.contacts.filter((c) => c.status === "sent").length,
    0,
  );
  const avg =
    data.items.length > 0
      ? Math.round(data.items.reduce((n, i) => n + i.score, 0) / data.items.length)
      : 0;
  const selected = selectedId !== null ? data.items.find((i) => i.id === selectedId) ?? null : null;

  return (
    <div className="view-enter mx-auto w-full max-w-3xl px-4 pb-16">
      <button
        type="button"
        onClick={onBack}
        className="mt-4 text-sm font-medium transition duration-200 active:scale-95"
        style={{ color: "var(--accent)" }}
      >
        ← Your Dashboards
      </button>
      <p className="font-mono2 mt-4 text-xs uppercase tracking-widest" style={{ color: "var(--accent)" }}>
        {dash.category} · {(dash as { visibility?: string }).visibility === "sample" ? "sample dashboard - shown in the gallery" : "private dashboard - not in gallery"}
      </p>
      <h2 className="font-display mt-1 text-3xl leading-tight sm:text-4xl" style={{ color: "var(--text)" }}>
        {dash.name}
      </h2>
      {dash.purpose && (
        <p className="mt-2 max-w-xl text-base leading-relaxed" style={{ color: "var(--dim)" }}>
          {dash.purpose}
        </p>
      )}
      {dash.keywords.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-2">
          {dash.keywords.map((k) => (
            <Chip key={k}>{k}</Chip>
          ))}
        </div>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Chip tone="accent">Dig deeper: {digLabel}</Chip>
        <label className="inline-flex cursor-pointer items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-medium" style={{ borderColor: (dash as { visibility?: string }).visibility === "sample" ? "var(--accent)" : "var(--border)", background: (dash as { visibility?: string }).visibility === "sample" ? "var(--accent-soft)" : "var(--surface)", color: "var(--text)" }}>
          <input
            type="checkbox"
            aria-label="Show in public Dashboardify"
            checked={(dash as { visibility?: string }).visibility === "sample"}
            onChange={(e) => setVisibility.mutate(e.target.checked ? "sample" : "private")}
            className="h-4 w-4"
            style={{ accentColor: "var(--accent)" }}
          />
          {(dash as { visibility?: string }).visibility === "sample" ? "Sample - in gallery" : "Private - not in gallery"}
        </label>
        <label className="inline-flex cursor-pointer items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-medium" style={{ borderColor: "var(--border)", background: "var(--surface)", color: "var(--text)" }}>
          <input type="checkbox" aria-label="Auto-fill first 10 on open" checked={dash.autoFillEnabled} onChange={(e) => setAutoFill.mutate(e.target.checked)} className="h-4 w-4" style={{ accentColor: "var(--accent)" }} />
          Auto-fill first 10 {dash.autoFillEnabled ? "on" : "off"}
        </label>
        <label className="inline-flex cursor-pointer items-center gap-2 rounded-full border-2 px-3 py-1.5 text-xs font-bold" style={{ borderColor: isAdvanced ? "var(--accent)" : "var(--border)", background: isAdvanced ? "var(--accent)" : "var(--surface)", color: isAdvanced ? "var(--on-accent)" : "var(--text)" }}>
          <input type="checkbox" aria-label="Advanced Mode" checked={isAdvanced} onChange={(e) => setAdvanced.mutate(e.target.checked)} className="h-4 w-4" style={{ accentColor: "var(--accent)" }} />
          Advanced Mode {isAdvanced ? "ON" : "off"}
        </label>
        {isAdvanced && <span className="text-xs font-medium" style={{ color: "var(--accent-text)" }}>Experimental tools below — standard view unchanged when off</span>}
        {autoDiscover.isPending && (
          <span
            className="thinking-chip inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-semibold"
            style={{ background: "var(--accent-soft)", color: "var(--accent-text)" }}
            role="status"
          >
            <ThinkingSpinner size={12} />
            Finding your first 10
            <ThinkingDots />
          </span>
        )}
      </div>

      <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { label: `${dash.itemLabel}s tracked`, value: String(data.items.length) },
          { label: "Average score", value: data.items.length ? String(avg) : "—" },
          { label: digLabel, value: String(totalDig) },
          { label: isContactsDash ? "Awaiting reply" : "Contacts", value: String(isContactsDash ? awaiting : totalContacts) },
        ].map((s, i) => (
          <div
            key={s.label}
            className="rise-in rounded-xl border p-3 text-center transition duration-200 hover:shadow-md"
            style={{
              borderColor: "var(--border)",
              background: "var(--surface)",
              animationDelay: `${i * 70}ms`,
            }}
          >
            <p className="font-mono2 text-2xl font-bold" style={{ color: "var(--text)" }}>{s.value}</p>
            <p className="font-mono2 mt-0.5 text-xs uppercase tracking-wide" style={{ color: "var(--dim)" }}>
              {s.label}
            </p>
          </div>
        ))}
      </div>

      <div className="mt-5 flex flex-wrap gap-2">
        <PrimaryButton onClick={() => { setShowAdd(!showAdd); setShowSetup(false); }}>
          {showAdd ? "Close" : `+ Add a ${dash.itemLabel.toLowerCase()}`}
        </PrimaryButton>
        <GhostButton
          onClick={() => { setShowSetup(!showSetup); setShowAdd(false); }}
        >
          Edit setup
        </GhostButton>
      </div>

      {showAdd && (
        <div className="rise-in mt-4">
          <AddItemForm data={data} onClose={() => setShowAdd(false)} />
        </div>
      )}
      {showSetup && (
        <div className="rise-in mt-4">
          <SetupEditor data={data} onClose={() => setShowSetup(false)} />
        </div>
      )}

      <div className="mt-4">
        <FillPanel data={data} autoFilling={autoDiscover.isPending} autoError={autoError} />
      </div>

      {data.signals.length > 0 && (
        <div
          className="mt-6 rounded-xl border p-4"
          style={{ borderColor: "var(--border)", background: "var(--surface)" }}
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <SectionLabel>What-if — drag the weights, watch the list re-score</SectionLabel>
            {weightsDirty && (
              <div className="flex gap-2">
                <GhostButton onClick={() => setWeights(null)}>Reset</GhostButton>
                <PrimaryButton
                  disabled={saveWeights.isPending}
                  onClick={() => weights && saveWeights.mutate(weights)}
                >
                  {saveWeights.isPending ? <ThinkingLabel label="Saving" /> : "Keep these weights"}
                </PrimaryButton>
              </div>
            )}
          </div>
          <div className="mt-3 grid gap-x-6 gap-y-2 sm:grid-cols-2">
            {data.signals.map((s) => (
              <div key={s.id} className="flex items-center gap-3">
                <span className="w-32 shrink-0 truncate text-sm font-medium" style={{ color: "var(--text)" }}>
                  {s.name}
                </span>
                <input
                  type="range"
                  min={1}
                  max={5}
                  step={1}
                  aria-label={`Preview weight for ${s.name}`}
                  className="weight-slider flex-1"
                  value={activeWeights[s.id] ?? s.weight}
                  onChange={(e) =>
                    setWeights({ ...activeWeights, [s.id]: Number(e.target.value) })
                  }
                />
                <span className="font-mono2 w-5 text-center font-bold" style={{ color: "var(--accent)" }}>
                  {activeWeights[s.id] ?? s.weight}
                </span>
              </div>
            ))}
          </div>
          {weightsDirty && (
            <p className="mt-2 text-sm" style={{ color: "var(--accent-text)" }}>
              Previewing — scores below use these weights until you keep or reset them.
            </p>
          )}
          {isAdvanced && sensitivityForList && sensitivityForList.perSignal.some((s) => s.label === "High") && (
            <p className="mt-2 rounded-lg px-3 py-2 text-sm font-medium" style={{ background: "var(--accent-soft)", color: "var(--accent-text)" }}>Advanced: {sensitivityForList.perSignal.filter((s) => s.label === "High").map((s) => s.name).join(", ")} {sensitivityForList.perSignal.filter((s) => s.label === "High").length === 1 ? "is" : "are"} highly volatile — small weight changes reshuffle your top 5. See Sensitivity in Advanced below.</p>
          )}
        </div>
      )}

      {isAdvanced && (
        <AdvancedPanel data={data} activeWeights={activeWeights} rigorousOn={rigorousOn} setRigorousOn={setRigorousOn} onOpenItem={(itemId) => setSelectedId(itemId)} />
      )}

      <div className="mt-6 flex flex-col gap-2 sm:flex-row">
        <input
          aria-label={`Search ${dash.itemLabel.toLowerCase()}s`}
          className={`${inputCls} flex-1`}
          style={inputStyle}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={`Search ${dash.itemLabel.toLowerCase()}s…`}
        />
        <select
          aria-label="Sort the list"
          className={inputCls}
          style={{ ...inputStyle, width: "auto" }}
          value={sort}
          onChange={(e) => setSort(e.target.value)}
        >
          <option value="score">Sort: highest score</option>
          <option value="newest">Sort: newest first</option>
          <option value="name">Sort: name A–Z</option>
        </select>
      </div>
      <div className="mt-3 flex flex-wrap gap-1.5">
        {[{ value: "all", label: "All" }, ...ITEM_STATUSES].map((s) => (
          <button
            key={s.value}
            type="button"
            aria-pressed={statusFilter === s.value}
            onClick={() => setStatusFilter(s.value)}
            className="rounded-full border px-3 py-1.5 text-sm font-medium transition duration-200 active:scale-95"
            style={{
              borderColor: statusFilter === s.value ? "var(--accent)" : "var(--border)",
              background: statusFilter === s.value ? "var(--accent)" : "var(--surface)",
              color: statusFilter === s.value ? "var(--on-accent)" : "var(--text)",
              boxShadow: statusFilter === s.value ? "0 4px 14px var(--glow-1)" : "none",
            }}
          >
            {s.label}
          </button>
        ))}
      </div>

      <div className="mt-5 space-y-3">
        {filtered.map(({ item, displayScore, baseScore, rig }, idx) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setSelectedId(item.id)}
            className="rise-in block w-full rounded-xl border p-4 text-left transition duration-200 hover:-translate-y-0.5 hover:shadow-lg active:scale-[0.99]"
            style={{
              borderColor: isAdvanced && sensitivityForList && (sensitivityForList.itemInstability.get(item.id) ?? 0) >= 2 ? "var(--accent)" : "var(--border)",
              background: "var(--surface)",
              animationDelay: `${Math.min(idx, 8) * 50}ms`,
            }}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="font-display truncate text-xl" style={{ color: "var(--text)" }}>
                  {item.name}
                </p>
                {(item.detail || item.location) && (
                  <p className="truncate text-sm" style={{ color: "var(--dim)" }}>
                    {[item.detail, item.location].filter(Boolean).join(" · ")}
                  </p>
                )}
              </div>
              <div className="shrink-0 text-right">
                <p
                  key={String(displayScore)}
                  className="pop-in font-mono2 text-3xl font-bold leading-none"
                  style={{ color: scoreTone(displayScore ?? 0) }}
                >
                  {displayScore === null ? "—" : displayScore}
                </p>
                <p className="font-mono2 mt-1 text-xs uppercase tracking-wide" style={{ color: "var(--dim)" }}>
                  {displayScore === null ? "Unscored · rigorous" : ITEM_STATUSES.find((s) => s.value === item.status)?.label}
                </p>
              </div>
            </div>
            <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
              {item.keywordHits.map((k) => (
                <Chip key={k} tone="accent">✓ {k}</Chip>
              ))}
              {item.contacts.length > 0 && (
                <Chip>
                  {item.contacts.length} contact{item.contacts.length === 1 ? "" : "s"}
                  {item.contacts.some((c) => c.status === "replied")
                    ? " · replied"
                    : item.contacts.some((c) => c.status === "sent")
                      ? " · awaiting reply"
                      : ""}
                </Chip>
              )}
              {item.enrichments.length > 0 && (
                <Chip>{item.enrichments.length} {digLabel.toLowerCase()}</Chip>
              )}
              {item.digStatus === "idle" && (
                <span className="text-xs" style={{ color: "var(--dim)" }}>Open to dig for {digLabel.toLowerCase()}</span>
              )}
              {item.digStatus === "done" && item.contacts.length === 0 && item.enrichments.length === 0 && (
                <span className="text-xs" style={{ color: "var(--dim)" }}>{digLabel} checked</span>
              )}
              {item.coverage < 100 && item.coverage > 0 && (
                <span className="text-xs" style={{ color: "var(--dim)" }}>
                  rated on {item.coverage}% of signals
                </span>
              )}
              {item.coverage === 0 && (
                <span className="text-xs font-medium" style={{ color: "var(--accent-text)" }}>
                  Not rated yet — tap to score it
                </span>
              )}
              {isAdvanced && sensitivityForList && (sensitivityForList.itemInstability.get(item.id) ?? 0) >= 2 && <Chip tone="accent">⚠ Rank unstable</Chip>}
              {isAdvanced && disagreementItemIds.has(item.id) && <Chip>⚑ Needs review — disagreement</Chip>}
              {isAdvanced && rig && rig.total > 0 && <Chip tone={rig.hasHigh ? "good" : undefined}>{rig.high} high · {rig.medium} med · {rig.low} low{rig.untagged > 0 ? ` · ${rig.untagged} untagged` : ""} confidence</Chip>}
              {isAdvanced && rigorousOn && displayScore === null && <span className="text-xs font-medium" style={{ color: "var(--accent-text)" }}>Rigorous: unscored (standard {baseScore}) — no high-confidence evidence counts</span>}
              {isAdvanced && rigorousOn && displayScore !== null && baseScore !== displayScore && <span className="text-xs font-medium" style={{ color: "var(--accent-text)" }}>Rigorous: {displayScore} (standard {baseScore}) — only {rig.high}/{rig.total} evidence is high-confidence</span>}
              {isAdvanced && rigorousOn && rig && <span className="text-xs" style={{ color: "var(--dim)" }}>{rig.label}</span>}
            </div>
          </button>
        ))}
        {data.items.length === 0 && (
          <div
            className={`rounded-xl border border-dashed p-8 text-center ${autoDiscover.isPending ? "thinking-panel" : ""}`}
            style={{ borderColor: autoDiscover.isPending ? "var(--accent)" : "var(--border)" }}
          >
            {autoDiscover.isPending ? (
              <>
                <span
                  aria-hidden="true"
                  className="mx-auto flex h-12 w-12 items-center justify-center rounded-full"
                  style={{ background: "var(--accent-soft)", color: "var(--accent-text)" }}
                >
                  <ThinkingSpinner size={24} />
                </span>
                <p className="font-display mt-3 flex flex-wrap items-center justify-center text-xl" style={{ color: "var(--text)" }} role="status">
                  Finding your first 10
                  <ThinkingDots />
                </p>
                <p className="mx-auto mt-2 max-w-sm text-sm" style={{ color: "var(--dim)" }}>
                  Searching the web and scoring real {dash.itemLabel.toLowerCase()}s against your signals — no button to press.
                </p>
                <ThinkingProgress className="mx-auto mt-4 max-w-sm" />
                <div className="mx-auto mt-4 max-w-sm space-y-2 text-left" aria-hidden="true">
                  {[0, 1, 2].map((i) => (
                    <div key={i} className="rounded-lg border p-3" style={{ borderColor: "var(--border)", background: "var(--surface)" }}>
                      <div className="shimmer h-3.5 rounded-full" style={{ width: `${72 - i * 10}%` }} />
                      <div className="shimmer mt-2 h-3 rounded-full" style={{ width: `${48 + i * 8}%` }} />
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <>
                <p className="font-display text-xl" style={{ color: "var(--text)" }}>
                  Nothing tracked yet
                </p>
                <p className="mx-auto mt-2 max-w-sm text-sm" style={{ color: "var(--dim)" }}>
                  {dash.autoFillEnabled
                    ? `Auto-fill is on but this dashboard has already had its first fill attempt. Use Expand above to find more, or add one by hand.`
                    : `Auto-fill is off for this dashboard. Turn it on above, use Expand to search, or add one by hand when you spot it yourself.`}
                </p>
                <div className="mt-4">
                  <PrimaryButton onClick={() => setShowAdd(true)}>
                    Add your first {dash.itemLabel.toLowerCase()} by hand
                  </PrimaryButton>
                </div>
              </>
            )}
          </div>
        )}
        {data.items.length > 0 && filtered.length === 0 && (
          <p className="py-8 text-center text-sm" style={{ color: "var(--dim)" }}>
            Nothing matches that search and filter. Try clearing one of them.
          </p>
        )}
      </div>

      {selected && (
        <ItemDetail data={data} item={selected} onClose={() => setSelectedId(null)} />
      )}
    </div>
  );
}

// ---------------- Public Dashboardify gallery (read-only) ----------------

function SampleItemDetail({ data, item, onClose }: { data: DashFull; item: DashItem; onClose: () => void }) {
  const dash = data.dashboard;
  const digLabel = dash.digLabel || digForCategory(dash.category).label;
  const scoreOf = (signalId: number) => item.scores.find((s) => s.signalId === signalId)?.value ?? 0;
  return (
    <div className="fade-in fixed inset-0 z-40 overflow-y-auto" style={{ background: "var(--bg)" }}>
      <div className="view-enter mx-auto w-full max-w-2xl px-4 pb-16 pt-safe">
        <div className="flex items-center justify-between py-4">
          <button type="button" onClick={onClose} className="text-sm font-medium" style={{ color: "var(--accent)" }}>← Back to the sample</button>
          <Chip tone="accent">Read-only sample</Chip>
        </div>
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="font-display text-3xl leading-tight" style={{ color: "var(--text)" }}>{item.name}</h2>
            {(item.detail || item.location) && <p className="mt-1 text-base" style={{ color: "var(--dim)" }}>{[item.detail, item.location].filter(Boolean).join(" · ")}</p>}
            {item.url && <a href={item.url} target="_blank" rel="noreferrer" className="mt-1 inline-block text-sm font-medium underline" style={{ color: "var(--accent)" }}>Open the listing ↗</a>}
          </div>
          <div className="text-right">
            <p className="pop-in font-mono2 text-4xl font-bold" style={{ color: scoreTone(item.score) }}>{item.score}</p>
            <p className="font-mono2 text-xs uppercase tracking-widest" style={{ color: "var(--dim)" }}>score · {item.coverage}% rated</p>
          </div>
        </div>
        <p className="mt-2 text-sm font-medium" style={{ color: "var(--dim)" }}>Status: {ITEM_STATUSES.find((s) => s.value === item.status)?.label ?? item.status}</p>
        {item.keywordHits.length > 0 && <div className="mt-3 flex flex-wrap gap-2">{item.keywordHits.map((k) => <Chip key={k} tone="accent">✓ {k}</Chip>)}</div>}
        {item.notes && <p className="mt-4 text-base leading-relaxed" style={{ color: "var(--text)" }}>{item.notes}</p>}
        <div className="mt-8">
          <SectionLabel>Scores — how this sample rates it</SectionLabel>
          <div className="mt-3 space-y-3">
            {data.signals.map((s) => (
              <div key={s.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3" style={{ borderColor: "var(--border)", background: "var(--surface)" }}>
                <div className="min-w-40">
                  <p className="text-sm font-medium" style={{ color: "var(--text)" }}>{s.name} <span className="font-mono2 text-xs" style={{ color: "var(--accent)" }}>×{s.weight}</span></p>
                  {s.description && <p className="text-xs" style={{ color: "var(--dim)" }}>{s.description}</p>}
                </div>
                <div className="flex items-center gap-1" aria-label={`${s.name}: ${scoreOf(s.id)} of 5`}>
                  {[1, 2, 3, 4, 5].map((n) => (
                    <span key={n} className="flex h-9 w-9 items-center justify-center rounded-full border text-sm font-semibold" style={{ borderColor: n <= scoreOf(s.id) ? "var(--accent)" : "var(--border)", background: n <= scoreOf(s.id) ? "var(--accent)" : "var(--surface)", color: n <= scoreOf(s.id) ? "var(--on-accent)" : "var(--dim)" }}>{n}</span>
                  ))}
                </div>
              </div>
            ))}
            {data.signals.length === 0 && <p className="text-sm" style={{ color: "var(--dim)" }}>This sample has no signals.</p>}
          </div>
        </div>
        {(item.contacts.length > 0 || item.enrichments.length > 0) && (
          <div className="mt-10">
            <SectionLabel>Dig deeper — {digLabel}</SectionLabel>
            <div className="mt-3 space-y-3">
              {item.contacts.map((c) => (
                <div key={c.id} className="rounded-xl border p-4" style={{ borderColor: "var(--border)", background: "var(--surface)" }}>
                  <p className="text-base font-semibold" style={{ color: "var(--text)" }}>{c.name}<span className="font-mono2 ml-2 rounded-full px-2 py-0.5 text-xs font-bold" style={{ background: "var(--accent-soft)", color: "var(--accent-text)" }}>TIER {c.tier}</span><span className="font-mono2 ml-1.5 rounded-full px-2 py-0.5 text-xs font-bold" style={{ background: c.verified ? "var(--good-soft)" : "var(--surface-alt)", color: c.verified ? "var(--good)" : "var(--dim)" }}>{c.verified ? "Verified" : "Unverified"}</span></p>
                  <p className="text-sm" style={{ color: "var(--dim)" }}>{[c.role, c.channel].filter(Boolean).join(" · ")}</p>
                  {c.notes && <p className="mt-1 text-sm" style={{ color: "var(--text)" }}>{c.notes}</p>}
                  {c.sourceUrl && <a href={c.sourceUrl} target="_blank" rel="noreferrer" className="mt-1 inline-block text-sm font-medium underline" style={{ color: "var(--accent)" }}>Source ↗</a>}
                </div>
              ))}
              {item.enrichments.map((e) => (
                <div key={e.id} className="rounded-xl border p-4" style={{ borderColor: "var(--border)", background: "var(--surface)" }}>
                  <p className="text-base font-semibold" style={{ color: "var(--text)" }}>{e.title}<span className="font-mono2 ml-2 rounded-full px-2 py-0.5 text-xs font-bold" style={{ background: e.verified ? "var(--good-soft)" : "var(--surface-alt)", color: e.verified ? "var(--good)" : "var(--dim)" }}>{e.verified ? "Verified" : "Unverified"}</span></p>
                  {e.subtitle && <p className="text-sm font-medium" style={{ color: "var(--accent-text)" }}>{e.subtitle}</p>}
                  {e.detail && <p className="mt-1 text-sm leading-relaxed" style={{ color: "var(--text)" }}>{e.detail}</p>}
                  {e.url && <a href={e.url} target="_blank" rel="noreferrer" className="mt-1 inline-block text-sm font-medium underline" style={{ color: "var(--accent)" }}>Open source ↗</a>}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function SampleDashboardView({ id, onBack, onYourDashboards, onNewDashboard }: { id: number; onBack: () => void; onYourDashboards: () => void; onNewDashboard: () => void }) {
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [sort, setSort] = useState("score");
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [weights, setWeights] = useState<Record<number, number> | null>(null);
  const q = useQuery({ queryKey: ["sample-dashboard", id], queryFn: () => api.getSampleDashboard({ id }) });
  if (q.isPending) {
    return (
      <div className="mx-auto w-full max-w-3xl px-4 py-10">
        <p className="flex items-center gap-2 text-base font-medium" role="status" style={{ color: "var(--text)" }}><ThinkingSpinner size={16} /> Loading this sample<ThinkingDots /></p>
        <ThinkingProgress className="mt-4 max-w-sm" />
      </div>
    );
  }
  if (q.error || !q.data) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16 text-center">
        <p style={{ color: "var(--accent-text)" }}>{q.error instanceof Error ? q.error.message : "This sample could not be loaded. It may be private or no longer a sample."}</p>
        <div className="mt-4"><GhostButton onClick={onBack}>← Dashboardify</GhostButton></div>
      </div>
    );
  }
  const data = q.data as DashFull;
  const dash = data.dashboard;
  const activeWeights: Record<number, number> = weights ?? Object.fromEntries(data.signals.map((s) => [s.id, s.weight]));
  const weightsDirty = weights !== null && data.signals.some((s) => (weights[s.id] ?? s.weight) !== s.weight);
  const scored = data.items.map((it) => ({ item: it, displayScore: previewScore(it, data.signals, activeWeights) }));
  const filtered = scored.filter(({ item }) => {
    if (statusFilter !== "all" && item.status !== statusFilter) return false;
    if (search.trim()) {
      const hay = `${item.name} ${item.detail} ${item.location} ${item.notes}`.toLowerCase();
      if (!hay.includes(search.trim().toLowerCase())) return false;
    }
    return true;
  });
  filtered.sort((a, b) => {
    if (sort === "name") return a.item.name.localeCompare(b.item.name);
    if (sort === "newest") return b.item.id - a.item.id;
    return b.displayScore - a.displayScore || b.item.id - a.item.id;
  });
  const avg = data.items.length > 0 ? Math.round(data.items.reduce((n, i) => n + i.score, 0) / data.items.length) : 0;
  const totalDig = data.items.reduce((n, i) => n + i.contacts.length + i.enrichments.length, 0);
  const digLabel = dash.digLabel || digForCategory(dash.category).label;
  const selected = selectedId !== null ? data.items.find((i) => i.id === selectedId) ?? null : null;
  return (
    <div className="view-enter mx-auto w-full max-w-3xl px-4 pb-16">
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
        <button type="button" onClick={onBack} className="text-sm font-medium" style={{ color: "var(--accent)" }}>← Dashboardify</button>
        <div className="flex flex-wrap gap-2">
          <GhostButton onClick={onYourDashboards}>▦ Your Dashboards</GhostButton>
          <GhostButton onClick={onNewDashboard}>+ New Dashboard</GhostButton>
        </div>
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <p className="font-mono2 text-xs uppercase tracking-widest" style={{ color: "var(--accent)" }}>{dash.category} · sample dashboard</p>
        <Chip tone="accent">Read-only — exploring only</Chip>
      </div>
      <h2 className="font-display mt-1 text-3xl leading-tight sm:text-4xl" style={{ color: "var(--text)" }}>{dash.name}</h2>
      {dash.purpose && <p className="mt-2 max-w-xl text-base leading-relaxed" style={{ color: "var(--dim)" }}>{dash.purpose}</p>}
      {dash.keywords.length > 0 && <div className="mt-3 flex flex-wrap gap-2">{dash.keywords.map((k) => <Chip key={k}>{k}</Chip>)}</div>}
      <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { label: `${dash.itemLabel}s tracked`, value: String(data.items.length) },
          { label: "Average score", value: data.items.length ? String(avg) : "—" },
          { label: digLabel, value: String(totalDig) },
          { label: "Signals", value: String(data.signals.length) },
        ].map((s, i) => (
          <div key={s.label} className="rise-in rounded-xl border p-3 text-center" style={{ borderColor: "var(--border)", background: "var(--surface)", animationDelay: `${i * 70}ms` }}>
            <p className="font-mono2 text-2xl font-bold" style={{ color: "var(--text)" }}>{s.value}</p>
            <p className="font-mono2 mt-0.5 text-xs uppercase tracking-wide" style={{ color: "var(--dim)" }}>{s.label}</p>
          </div>
        ))}
      </div>
      {data.signals.length > 0 && (
        <div className="mt-6 rounded-xl border p-4" style={{ borderColor: "var(--border)", background: "var(--surface)" }}>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <SectionLabel>What-if — drag the weights, watch the list re-score (preview only, nothing is saved)</SectionLabel>
            {weightsDirty && <GhostButton onClick={() => setWeights(null)}>Reset preview</GhostButton>}
          </div>
          <div className="mt-3 grid gap-x-6 gap-y-2 sm:grid-cols-2">
            {data.signals.map((s) => (
              <div key={s.id} className="flex items-center gap-3">
                <span className="w-32 shrink-0 truncate text-sm font-medium" style={{ color: "var(--text)" }}>{s.name}</span>
                <input type="range" min={1} max={5} step={1} aria-label={`Preview weight for ${s.name}`} className="weight-slider flex-1" value={activeWeights[s.id] ?? s.weight} onChange={(e) => setWeights({ ...activeWeights, [s.id]: Number(e.target.value) })} />
                <span className="font-mono2 w-5 text-center font-bold" style={{ color: "var(--accent)" }}>{activeWeights[s.id] ?? s.weight}</span>
              </div>
            ))}
          </div>
          {weightsDirty && <p className="mt-2 text-sm" style={{ color: "var(--accent-text)" }}>Previewing — this only changes what you see here. The sample itself is unchanged.</p>}
        </div>
      )}
      <div className="mt-6 flex flex-col gap-2 sm:flex-row">
        <input aria-label={`Search ${dash.itemLabel.toLowerCase()}s`} className={`${inputCls} flex-1`} style={inputStyle} value={search} onChange={(e) => setSearch(e.target.value)} placeholder={`Search ${dash.itemLabel.toLowerCase()}s…`} />
        <select aria-label="Sort the list" className={inputCls} style={{ ...inputStyle, width: "auto" }} value={sort} onChange={(e) => setSort(e.target.value)}>
          <option value="score">Sort: highest score</option>
          <option value="newest">Sort: newest first</option>
          <option value="name">Sort: name A–Z</option>
        </select>
      </div>
      <div className="mt-3 flex flex-wrap gap-1.5">
        {[{ value: "all", label: "All" }, ...ITEM_STATUSES].map((s) => (
          <button key={s.value} type="button" aria-pressed={statusFilter === s.value} onClick={() => setStatusFilter(s.value)} className="rounded-full border px-3 py-1.5 text-sm font-medium" style={{ borderColor: statusFilter === s.value ? "var(--accent)" : "var(--border)", background: statusFilter === s.value ? "var(--accent)" : "var(--surface)", color: statusFilter === s.value ? "var(--on-accent)" : "var(--text)" }}>{s.label}</button>
        ))}
      </div>
      <div className="mt-5 space-y-3">
        {filtered.map(({ item, displayScore }, idx) => (
          <button key={item.id} type="button" onClick={() => setSelectedId(item.id)} className="rise-in block w-full rounded-xl border p-4 text-left transition duration-200 hover:-translate-y-0.5 hover:shadow-lg active:scale-[0.99]" style={{ borderColor: "var(--border)", background: "var(--surface)", animationDelay: `${Math.min(idx, 8) * 50}ms` }}>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="font-display truncate text-xl" style={{ color: "var(--text)" }}>{item.name}</p>
                {(item.detail || item.location) && <p className="truncate text-sm" style={{ color: "var(--dim)" }}>{[item.detail, item.location].filter(Boolean).join(" · ")}</p>}
              </div>
              <div className="shrink-0 text-right">
                <p className="pop-in font-mono2 text-3xl font-bold leading-none" style={{ color: scoreTone(displayScore) }}>{displayScore}</p>
                <p className="font-mono2 mt-1 text-xs uppercase tracking-wide" style={{ color: "var(--dim)" }}>{ITEM_STATUSES.find((s) => s.value === item.status)?.label}</p>
              </div>
            </div>
            <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
              {item.keywordHits.map((k) => <Chip key={k} tone="accent">✓ {k}</Chip>)}
              {item.contacts.length > 0 && <Chip>{item.contacts.length} contact{item.contacts.length === 1 ? "" : "s"}</Chip>}
              {item.enrichments.length > 0 && <Chip>{item.enrichments.length} {digLabel.toLowerCase()}</Chip>}
              {item.coverage < 100 && item.coverage > 0 && <span className="text-xs" style={{ color: "var(--dim)" }}>rated on {item.coverage}% of signals</span>}
              {item.coverage === 0 && <span className="text-xs font-medium" style={{ color: "var(--accent-text)" }}>Not rated yet</span>}
            </div>
          </button>
        ))}
        {data.items.length === 0 && <div className="rounded-xl border border-dashed p-8 text-center" style={{ borderColor: "var(--border)" }}><p className="font-display text-xl" style={{ color: "var(--text)" }}>Nothing tracked in this sample yet</p></div>}
        {data.items.length > 0 && filtered.length === 0 && <p className="py-8 text-center text-sm" style={{ color: "var(--dim)" }}>Nothing matches that search and filter. Try clearing one of them.</p>}
      </div>
      {selected && <SampleItemDetail data={data} item={selected} onClose={() => setSelectedId(null)} />}
    </div>
  );
}

function GalleryView({ onYourDashboards, onNewDashboard, onOpen }: { onYourDashboards: () => void; onNewDashboard: () => void; onOpen: (id: number) => void }) {
  const list = useQuery({ queryKey: ["samples"], queryFn: () => api.listSampleDashboards({}) });
  return (
    <main className="view-enter mx-auto w-full max-w-3xl px-4 pb-16">
      <p className="font-mono2 mt-6 text-xs uppercase tracking-widest" style={{ color: "var(--accent)" }}>Public gallery · read-only</p>
      <h1 className="font-display mt-2 text-4xl leading-tight sm:text-5xl" style={{ color: "var(--text)" }}>Dashboardify</h1>
      <p className="mt-3 max-w-xl text-base leading-relaxed" style={{ color: "var(--dim)" }}>Curated examples you can open and explore — scores, signals, what-if preview, and dig-deeper evidence. Nothing here can be edited, and dashboards set to Private - not in gallery never appear here.</p>
      <div className="mt-6 flex flex-wrap gap-2">
        <PrimaryButton onClick={onYourDashboards}>▦ Your Dashboards</PrimaryButton>
        <GhostButton onClick={onNewDashboard}>+ New Dashboard</GhostButton>
      </div>
      <p className="mt-2 text-sm" style={{ color: "var(--dim)" }}>New dashboards start as Private - not in gallery by default.</p>
      <div className="mt-8">
        <SectionLabel>Samples</SectionLabel>
        {list.isPending && (
          <div className="mt-4" role="status" aria-live="polite">
            <p className="flex items-center gap-2 text-sm font-medium" style={{ color: "var(--text)" }}><ThinkingSpinner size={16} /> Loading samples<ThinkingDots /></p>
            <ThinkingProgress className="mt-3 max-w-sm" />
          </div>
        )}
        {list.error && <p className="mt-4 text-sm" style={{ color: "var(--accent-text)" }}>{list.error instanceof Error ? list.error.message : "Could not load Dashboardify."}</p>}
        {list.data && list.data.dashboards.length === 0 && (
          <div className="mt-4 rounded-xl border border-dashed p-8 text-center" style={{ borderColor: "var(--border)" }}>
            <p className="font-display text-xl" style={{ color: "var(--text)" }}>No samples yet</p>
            <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed" style={{ color: "var(--dim)" }}>No dashboard is marked as a sample right now. Open one of your dashboards and switch it to Sample - in gallery, or use Edit setup → Visibility.</p>
            <div className="mt-4 flex flex-wrap justify-center gap-2"><PrimaryButton onClick={onYourDashboards}>▦ Your Dashboards</PrimaryButton><GhostButton onClick={onNewDashboard}>+ New Dashboard</GhostButton></div>
          </div>
        )}
        <div className="mt-4 space-y-3">
          {(list.data?.dashboards ?? []).map((d) => (
            <button key={d.id} type="button" onClick={() => onOpen(d.id)} className="block w-full rounded-xl border p-5 text-left transition duration-200 hover:-translate-y-0.5 hover:shadow-lg active:scale-[0.99]" style={{ borderColor: "var(--border)", background: "var(--surface)" }}>
              <p className="font-mono2 text-xs uppercase tracking-widest" style={{ color: "var(--accent)" }}>{d.category} · {d.itemLabel}s · Sample</p>
              <p className="font-display mt-1 text-2xl leading-snug" style={{ color: "var(--text)" }}>{d.name}</p>
              {d.purpose && <p className="mt-1 line-clamp-2 text-sm" style={{ color: "var(--dim)" }}>{d.purpose}</p>}
              <div className="mt-3 flex flex-wrap gap-1.5">
                <Chip>{d.itemCount} tracked</Chip>
                <Chip>{d.enrichmentCount} {d.digLabel.toLowerCase()}</Chip>
                <Chip tone="accent">Read-only</Chip>
                {d.itemCount > 0 && <Chip tone="good">Top score {d.topScore}</Chip>}
                {d.keywords.slice(0, 3).map((k) => <Chip key={k}>{k}</Chip>)}
              </div>
            </button>
          ))}
        </div>
      </div>
    </main>
  );
}

// ---------------- App / home ----------------

export function App() {
  const [view, setView] = useState<
    | { kind: "home" }
    | { kind: "wizard" }
    | { kind: "dashboard"; id: number }
    | { kind: "gallery" }
    | { kind: "sample"; id: number }
  >({ kind: "gallery" });
  const [wizardReturn, setWizardReturn] = useState<"gallery" | "home">("gallery");
  const openWizard = (from: "gallery" | "home") => {
    setWizardReturn(from);
    setView({ kind: "wizard" });
  };

  const list = useQuery({
    queryKey: ["dashboards"],
    queryFn: () => api.listDashboards({}),
    enabled: view.kind === "home",
  });

  return (
    <div className="min-h-screen" style={{ background: "var(--bg)" }}>
      <SafeAreaTopScrim backgroundColor="var(--bg)" />
      {view.kind === "wizard" && (
        <Wizard
          onDone={(id) => setView({ kind: "dashboard", id })}
          onCancel={() => setView({ kind: wizardReturn })}
          cancelLabel={wizardReturn === "gallery" ? "← Dashboardify" : "← Your Dashboards"}
        />
      )}
      {view.kind === "dashboard" && (
        <DashboardView id={view.id} onBack={() => setView({ kind: "home" })} />
      )}
      {view.kind === "gallery" && (
        <GalleryView onYourDashboards={() => setView({ kind: "home" })} onNewDashboard={() => openWizard("gallery")} onOpen={(id) => setView({ kind: "sample", id })} />
      )}
      {view.kind === "sample" && (
        <SampleDashboardView id={view.id} onBack={() => setView({ kind: "gallery" })} onYourDashboards={() => setView({ kind: "home" })} onNewDashboard={() => openWizard("gallery")} />
      )}
      {view.kind === "home" && (
        <main className="mx-auto w-full max-w-3xl px-4 pb-16">
          <button type="button" onClick={() => setView({ kind: "gallery" })} className="mt-4 text-sm font-medium" style={{ color: "var(--accent)" }}>← Dashboardify</button>
          <p className="font-mono2 pt-6 text-xs uppercase tracking-widest" style={{ color: "var(--accent)" }}>
            A personal project — yours, not EON
          </p>
          <h1 className="font-display mt-2 text-4xl leading-tight sm:text-5xl" style={{ color: "var(--text)" }}>
            Build a dashboard for anything you want to track.
          </h1>
          <p className="mt-3 max-w-xl text-base leading-relaxed" style={{ color: "var(--dim)" }}>
            Pick what you are hunting, the keywords you search by, and the signals that separate a
            great find from noise. New dashboards fill their first 10 automatically, and opening
            any find digs deeper for you — contacts for jobs and prospects, offers for products,
            practicals for places, sources for policy and news.
          </p>
          <div className="mt-6 flex flex-wrap gap-2">
            <PrimaryButton onClick={() => openWizard("home")}>
              + New Dashboard
            </PrimaryButton>
            <GhostButton onClick={() => setView({ kind: "gallery" })}>
              ✦ Dashboardify
            </GhostButton>
          </div>
          <p className="mt-2 text-sm" style={{ color: "var(--dim)" }}>
            New dashboards start as Private - not in gallery. Mark one as a Sample from its header or Edit setup to show it in the public read-only Dashboardify.
          </p>

          <div className="mt-10">
            <SectionLabel>Your Dashboards</SectionLabel>
            {list.isPending && (
              <div className="mt-4" role="status" aria-live="polite">
                <p className="flex items-center gap-2 text-sm font-medium" style={{ color: "var(--text)" }}>
                  <ThinkingSpinner size={16} />
                  Loading your dashboards
                  <ThinkingDots />
                </p>
                <ThinkingProgress className="mt-3 max-w-sm" />
                <div className="mt-4 space-y-3" aria-hidden="true">
                  {[0, 1].map((i) => (
                    <div key={i} className="rounded-xl border p-5" style={{ borderColor: "var(--border)", background: "var(--surface)" }}>
                      <div className="shimmer h-3 w-1/4 rounded-full" />
                      <div className="shimmer mt-3 h-5 rounded-full" style={{ width: `${62 - i * 12}%` }} />
                      <div className="shimmer mt-2 h-3.5 rounded-full" style={{ width: `${48 + i * 8}%` }} />
                    </div>
                  ))}
                </div>
              </div>
            )}
            {list.error && (
              <p className="mt-4 text-sm" style={{ color: "var(--accent-text)" }}>
                {list.error instanceof Error ? list.error.message : "Could not load your dashboards."}
              </p>
            )}
            {list.data && list.data.dashboards.length === 0 && (
              <div
                className="mt-4 rounded-xl border border-dashed p-8 text-center"
                style={{ borderColor: "var(--border)" }}
              >
                <p className="font-display text-xl" style={{ color: "var(--text)" }}>
                  No dashboards yet
                </p>
                <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed" style={{ color: "var(--dim)" }}>
                  Your job search is the obvious first one — industry, keywords like “content
                  operations” and “posted in the last 24 hours”, signals like freshness and
                  keyword fit. But it works for anything: companies to watch, clients, products,
                  places.
                </p>
                <div className="mt-4">
                  <PrimaryButton onClick={() => openWizard("home")}>
                    + New Dashboard
                  </PrimaryButton>
                </div>
              </div>
            )}
            <div className="mt-4 space-y-3">
              {(list.data?.dashboards ?? []).map((d: DashSummary) => (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => setView({ kind: "dashboard", id: d.id })}
                  className="block w-full rounded-xl border p-5 text-left transition duration-200 hover:-translate-y-0.5 hover:shadow-lg active:scale-[0.99]"
                  style={{ borderColor: "var(--border)", background: "var(--surface)" }}
                >
                  <p className="font-mono2 text-xs uppercase tracking-widest" style={{ color: "var(--accent)" }}>
                    {d.category} · {d.itemLabel}s · {(d as { visibility?: string }).visibility === "sample" ? "Sample - in gallery" : "Private - not in gallery"}
                  </p>
                  <p className="font-display mt-1 text-2xl leading-snug" style={{ color: "var(--text)" }}>
                    {d.name}
                  </p>
                  {d.purpose && (
                    <p className="mt-1 line-clamp-2 text-sm" style={{ color: "var(--dim)" }}>
                      {d.purpose}
                    </p>
                  )}
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    <Chip>{d.itemCount} tracked</Chip>
                    <Chip>{d.enrichmentCount} {d.digLabel.toLowerCase()}</Chip>
                    {(d as { visibility?: string }).visibility === "sample" ? <Chip tone="accent">✦ Sample - in gallery</Chip> : <Chip>🔒 Private - not in gallery</Chip>}
                    <Chip>{d.autoFillEnabled ? "Auto-fill on" : "Auto-fill off"}</Chip>
                    {d.itemCount === 0 && d.autoFillEnabled && !d.hasAutoFilled && <Chip tone="accent">Empty — open it to auto-fill 10</Chip>}
                    {d.itemCount === 0 && (!d.autoFillEnabled || d.hasAutoFilled) && <Chip tone="accent">Empty</Chip>}
                    {d.itemCount > 0 && <Chip tone="good">Top score {d.topScore}</Chip>}
                    {d.keywords.slice(0, 3).map((k) => (
                      <Chip key={k}>{k}</Chip>
                    ))}
                  </div>
                </button>
              ))}
            </div>
          </div>

          <div className="mt-12 grid gap-3 sm:grid-cols-3">
            {[
              {
                n: "1",
                t: "Set it up like a wizard",
                d: "Category, keywords, and the signals you prioritise — six short steps, one question at a time, nothing locked in.",
              },
              {
                n: "2",
                t: "Score everything the same way",
                d: "Rate each find 0–5 per signal. Weights turn that into one score, and the what-if sliders let you re-rank the list live.",
              },
              {
                n: "3",
                t: "Dig deeper is attached",
                d: "Open a find and it finds its own next layer — contacts, offers, practicals, provider detail, or sources, depending on the dashboard. Cached, re-runnable, never auto-sent.",
              },
            ].map((c) => (
              <div
                key={c.n}
                className="rounded-xl border p-4"
                style={{ borderColor: "var(--border)", background: "var(--surface)" }}
              >
                <p className="font-mono2 text-lg font-bold" style={{ color: "var(--accent)" }}>{c.n}</p>
                <p className="mt-1 text-base font-semibold" style={{ color: "var(--text)" }}>{c.t}</p>
                <p className="mt-1 text-sm leading-relaxed" style={{ color: "var(--dim)" }}>{c.d}</p>
              </div>
            ))}
          </div>
        </main>
      )}
    </div>
  );
}
