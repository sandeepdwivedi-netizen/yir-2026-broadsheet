import React, { useEffect, useMemo, useRef, useState } from "react";

type ScriptHint = "Auto" | "HI" | "EN" | "Bilingual";

interface MemoryItem {
  id: string;
  text: string;
  chapterId: number | null;
  author: string;
  script: ScriptHint;
  createdAt: string;
}

interface PersistedState {
  activeChapter: number;
  votedShiftId: number | null;
  edgeCaseVote: "pass" | "flag" | null;
  bookmarkedLine: number | null;
  memories: MemoryItem[];
  voterSessionId: string;
}

const STORAGE_KEY = "yir_2026_v1";

const BASE_POLL_COUNTS: Record<number, number> = {
  1: 14,
  2: 19,
  3: 16,
  4: 22,
  5: 13,
  6: 24,
};

const CHAPTERS = [
  {
    id: 1,
    code: "01",
    shortLabel: "01 · 5,000 steps in Varanasi",
    title: "The Quiet Cadence",
    titleHi: "रोज़ के पाँच हज़ार क़दम",
    hook: "A year measured less in sprints than in daily walks through Varanasi—where most tangled drafts untangled themselves before reaching a keyboard.",
    accent: "#C65D3B",
    stats: ["5,000 steps / day", "Varanasi, India", "0 productivity podcasts required"],
  },
  {
    id: 2,
    code: "02",
    shortLabel: "02 · Multilingual red-teaming",
    title: "Testing the Edges",
    titleHi: "भाषा और सीमाओं की परख",
    hook: "Evaluating and red-teaming multilingual AI outputs across Hindi, Urdu, Bhojpuri, and English—catching where fluent prose quietly misses cultural intent.",
    accent: "#E44D2E",
    stats: ["4 languages in play", "Pass / Flag rigor", "Fluency != accuracy"],
  },
  {
    id: 3,
    code: "03",
    shortLabel: "03 · अष्टाध्यायी & अमरकोश schema",
    title: "अष्टाध्यायी और अमरकोश: Old Rules, Unruly Schemas",
    titleHi: "पाणिनी और अमरसिंह की पाठशाला",
    hook: "Teaching a 2,500-year-old grammar and a synonym treasury to behave inside a modern dataset—without flattening either into a spreadsheet.",
    accent: "#243B8A",
    stats: [
      "2 classical pillars -> 1 human schema",
      '0 "AI-ready" buzzwords survived',
      "100% of edge cases arrived late",
    ],
  },
  {
    id: 4,
    code: "04",
    shortLabel: "04 · जागृत अंतर्वासी (CC BY-NC 4.0)",
    title: "जागृत अंतर्वासी: Field Notes on Staying Awake",
    titleHi: "खुले शोध का पन्ना",
    hook: "Put a CC BY-NC 4.0 working paper on Zenodo and Academia.edu—mostly to leave a paper trail for readers who prefer footnotes over fireworks.",
    accent: "#2E3A46",
    stats: [
      "2 repositories (Zenodo + Academia.edu)",
      "Episode 1 · bilingual prose",
      "1 honest credit line kept",
    ],
  },
  {
    id: 5,
    code: "05",
    shortLabel: "05 · VoicePrompter PRO pre-release",
    title: "Building the Instrument",
    titleHi: "आवाज़ के साथ चलने वाला शब्द",
    hook: "Published pre-release code for VoicePrompter PRO on GitHub—a client-side teleprompter built to keep pace with a live voice instead of rushing it.",
    accent: "#6B861D",
    stats: ["Client-side React + Vite", "GitHub pre-release", "0 servers listening in"],
  },
  {
    id: 6,
    code: "06",
    shortLabel: "06 · अतिथि बन आया संकट है (video)",
    title: "अतिथि बन आया संकट है",
    titleHi: "ग़ज़ल से परदे तक",
    hook: "Adapted an original Hindi–Urdu ghazal into an AI-generated video—testing whether classical meter and satirical wit survive frame-by-frame direction.",
    accent: "#E44D2E",
    stats: ["1 original ghazal", "Multi-beat AI video", "Meter kept intact"],
  },
] as const;

const SEED_MEMORIES: MemoryItem[] = [
  {
    id: "seed-1",
    text: "Footnote from Chapter 03: treating अष्टाध्यायी like a living rule engine instead of static trivia is the right instinct.",
    chapterId: 3,
    author: "Reader note",
    script: "Bilingual",
    createdAt: "2026-12-10T09:00:00Z",
  },
  {
    id: "seed-2",
    text: "5,000 steps beats every complicated workflow I tried this year.",
    chapterId: 1,
    author: "Anonymous reader",
    script: "EN",
    createdAt: "2026-12-12T18:30:00Z",
  },
];

const DEFAULT_STATE: PersistedState = {
  activeChapter: 1,
  votedShiftId: null,
  edgeCaseVote: null,
  bookmarkedLine: null,
  memories: SEED_MEMORIES,
  voterSessionId: `local-${Math.random().toString(36).slice(2, 10)}`,
};

function computePollTotals(votedShiftId: number | null) {
  const totals: Record<number, number> = { ...BASE_POLL_COUNTS };
  if (votedShiftId && totals[votedShiftId] !== undefined) {
    totals[votedShiftId] += 1;
  }
  const sum = Object.values(totals).reduce((a, b) => a + b, 0);
  return { totals, sum };
}

function normalizeNFC(value: string): string {
  return value.normalize("NFC");
}

function sanitizeText(raw: string): string {
  return normalizeNFC(raw)
    .replace(/<[^>]*>/g, "")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .trim();
}

function hasSpamLinks(raw: string): boolean {
  const matches = raw.match(/(https?:\/\/|t\.me\/)/gi);
  return (matches?.length ?? 0) > 1;
}

function parseHash(): { ch?: number; vote?: number } {
  try {
    const hash = window.location.hash.replace(/^#/, "");
    const params = new URLSearchParams(hash);
    const chRaw = Number(params.get("ch"));
    const voteRaw = Number(params.get("vote")?.replace(/^ch0?/i, ""));
    return {
      ch: chRaw >= 1 && chRaw <= 6 ? chRaw : undefined,
      vote: voteRaw >= 1 && voteRaw <= 6 ? voteRaw : undefined,
    };
  } catch {
    return {};
  }
}

function loadInitialState(): PersistedState {
  const hashData = parseHash();
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved) {
      const parsed = JSON.parse(saved) as Partial<PersistedState>;
      return {
        ...DEFAULT_STATE,
        ...parsed,
        activeChapter: hashData.ch ?? parsed.activeChapter ?? 1,
        votedShiftId: hashData.vote ?? parsed.votedShiftId ?? null,
        memories: Array.isArray(parsed.memories) ? parsed.memories : SEED_MEMORIES,
      };
    }
  } catch {
    // Fallback cleanly in restricted/private storage environments
  }
  return {
    ...DEFAULT_STATE,
    activeChapter: hashData.ch ?? 1,
    votedShiftId: hashData.vote ?? null,
  };
}

export default function YearInReview2026() {
  const [state, setState] = useState<PersistedState>(loadInitialState);
  const [steps, setSteps] = useState<number>(2500);
  const [rootExpanded, setRootExpanded] = useState<boolean>(false);
  const [copiedCitation, setCopiedCitation] = useState<boolean>(false);
  const [promptSpeed, setPromptSpeed] = useState<"slow" | "reading" | "live">("reading");
  const [beatIndex, setBeatIndex] = useState<number>(0);

  // Drawer state
  const [drawerOpen, setDrawerOpen] = useState<boolean>(false);
  const [memoryText, setMemoryText] = useState<string>("");
  const [memoryChapter, setMemoryChapter] = useState<number | "">("");
  const [memoryAuthor, setMemoryAuthor] = useState<string>("");
  const [memoryScript, setMemoryScript] = useState<ScriptHint>("Auto");
  const [ccAgreed, setCcAgreed] = useState<boolean>(false);
  const [honeypot, setHoneypot] = useState<string>("");
  const [formError, setFormError] = useState<string>("");
  const [statusMessage, setStatusMessage] = useState<string>("");
  const [undoMemoryId, setUndoMemoryId] = useState<string | null>(null);
  const [submitTimestamps, setSubmitTimestamps] = useState<number[]>([]);

  const drawerTriggerRef = useRef<HTMLButtonElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const drawerRef = useRef<HTMLDivElement | null>(null);
  const undoTimerRef = useRef<number | null>(null);
  const wasDrawerOpenRef = useRef<boolean>(false);

  const chapter = CHAPTERS.find((c) => c.id === state.activeChapter) ?? CHAPTERS[0];

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore storage quota / privacy mode errors
    }
    const params = new URLSearchParams();
    params.set("ch", String(state.activeChapter));
    if (state.votedShiftId) {
      params.set("vote", `ch0${state.votedShiftId}`);
    }
    const nextHash = `#${params.toString()}`;
    if (window.location.hash !== nextHash) {
      window.history.replaceState(null, "", nextHash);
    }
  }, [state]);

  useEffect(() => {
    if (drawerOpen) {
      wasDrawerOpenRef.current = true;
      const raf = window.requestAnimationFrame(() => {
        textareaRef.current?.focus();
      });

      const onKeyDown = (e: KeyboardEvent) => {
        if (e.key === "Escape") {
          e.preventDefault();
          setDrawerOpen(false);
          return;
        }
        if (e.key !== "Tab" || !drawerRef.current) return;
        const focusables = drawerRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        );
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      };

      document.addEventListener("keydown", onKeyDown);
      return () => {
        window.cancelAnimationFrame(raf);
        document.removeEventListener("keydown", onKeyDown);
      };
    }

    if (wasDrawerOpenRef.current) {
      wasDrawerOpenRef.current = false;
      window.requestAnimationFrame(() => {
        drawerTriggerRef.current?.focus();
      });
    }
  }, [drawerOpen]);

  const pollTotals = useMemo(() => computePollTotals(state.votedShiftId), [state.votedShiftId]);
  const nfcLength = useMemo(() => normalizeNFC(memoryText).length, [memoryText]);

  function openDrawer() {
    setMemoryChapter(state.activeChapter);
    setFormError("");
    setDrawerOpen(true);
  }

  function closeDrawer() {
    setDrawerOpen(false);
  }

  function handleVote(chapterId: number) {
    const nextTotals = computePollTotals(chapterId);
    const pct = Math.round((nextTotals.totals[chapterId] / nextTotals.sum) * 100);
    setState((prev) => ({ ...prev, votedShiftId: chapterId }));
    setStatusMessage(`Vote recorded for Chapter 0${chapterId} (${pct}%).`);
  }

  function handleResetVote() {
    setState((prev) => ({ ...prev, votedShiftId: null }));
    setStatusMessage("Your vote was reset locally.");
  }

  function handleSubmitMemory(e: React.FormEvent) {
    e.preventDefault();
    if (honeypot) return;

    const now = Date.now();
    const recent = submitTimestamps.filter((t) => now - t < 10 * 60 * 1000);
    if (recent.length >= 3) {
      setFormError("Give the margin a minute—try again shortly.");
      return;
    }

    const cleaned = sanitizeText(memoryText);
    if (!cleaned || /^[\p{Emoji}\s]+$/u.test(cleaned)) {
      setFormError("Write a short line in Hindi, English, or both before pinning.");
      return;
    }
    if (cleaned.length > 280) {
      setFormError("Keep your memory within 280 characters.");
      return;
    }
    if (hasSpamLinks(cleaned)) {
      setFormError("Limit notes to at most one link.");
      return;
    }
    if (!ccAgreed) {
      setFormError("Please confirm the CC BY-NC 4.0 display checkbox.");
      return;
    }

    const newItem: MemoryItem = {
      id: `mem-${now}`,
      text: cleaned,
      chapterId: memoryChapter === "" ? null : Number(memoryChapter),
      author: sanitizeText(memoryAuthor).slice(0, 40) || "Anonymous reader",
      script: memoryScript,
      createdAt: new Date(now).toISOString(),
    };

    setState((prev) => ({ ...prev, memories: [newItem, ...prev.memories] }));
    setSubmitTimestamps([...recent, now]);
    setMemoryText("");
    setMemoryAuthor("");
    setCcAgreed(false);
    setFormError("");
    setDrawerOpen(false);
    setUndoMemoryId(newItem.id);
    setStatusMessage("Memory pinned to the edition.");

    if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
    undoTimerRef.current = window.setTimeout(() => setUndoMemoryId(null), 5000);
  }

  function handleUndoMemory() {
    if (!undoMemoryId) return;
    setState((prev) => ({
      ...prev,
      memories: prev.memories.filter((m) => m.id !== undoMemoryId),
    }));
    setUndoMemoryId(null);
    setStatusMessage("Memory removed.");
  }

  const citationText =
    "Dwivedi, S. (2026). Jagrit Antarvasi (Working Paper, Episode 1). Zenodo / Academia.edu. CC BY-NC 4.0.";

  function copyCitation() {
    navigator.clipboard?.writeText(citationText).catch(() => {});
    setCopiedCitation(true);
    setStatusMessage("Citation copied.");
    window.setTimeout(() => setCopiedCitation(false), 2000);
  }

  const ghazalBeats = [
    { label: "Beat 01", line: "अतिथि बन आया संकट है", note: "Opening framing: uninvited guest, steady meter." },
    { label: "Beat 02", line: "दहलीज़ पर खड़ी मुस्कान", note: "Satirical tension between warmth and friction." },
    { label: "Beat 03", line: "हर फ़्रेम में बहर का पहरा", note: "AI video pacing synced to classical rhythm." },
  ];

  return (
    <div
      className="kb-shell"
      style={{ ["--chapter-accent" as string]: chapter.accent }}
    >
      <style>{`
        @font-face { font-family: "Fraunces"; src: url("/fonts/Fraunces-Variable.woff2") format("woff2"); font-display: swap; }
        @font-face { font-family: "Noto Serif Devanagari"; src: url("/fonts/NotoSerifDevanagari-Regular.woff2") format("woff2"); font-display: swap; }
        @font-face { font-family: "IBM Plex Sans"; src: url("/fonts/IBMPlexSans-Regular.woff2") format("woff2"); font-display: swap; }
        @font-face { font-family: "IBM Plex Sans Devanagari"; src: url("/fonts/IBMPlexSansDevanagari-Regular.woff2") format("woff2"); font-display: swap; }

        .kb-shell {
          --kb-bg: #F7F4EE;
          --kb-card: #FFFFFF;
          --kb-ink: #16161A;
          --kb-muted: #52525B;
          --kb-rule: rgba(22, 22, 26, 0.22);
          background: var(--kb-bg);
          color: var(--kb-ink);
          min-height: 100vh;
          font-family: "IBM Plex Sans", "IBM Plex Sans Devanagari", system-ui, sans-serif;
          line-height: 1.55;
          padding: 1rem;
        }
        .kb-wrap { max-width: 860px; margin: 0 auto; }
        .kb-hi { font-family: "IBM Plex Sans Devanagari", "IBM Plex Sans", sans-serif; line-height: 1.72; }
        .kb-display {
          font-family: "Fraunces", "Noto Serif Devanagari", Georgia, serif;
          line-height: 1.28;
          margin: 0;
        }
        .kb-rule { border: 0; border-top: 1px solid var(--kb-rule); margin: 1.25rem 0; }
        .kb-topbar {
          display: flex; flex-wrap: wrap; gap: 0.75rem;
          justify-content: space-between; align-items: center;
          padding-bottom: 0.75rem; border-bottom: 1px solid var(--kb-rule);
        }
        .kb-badge {
          font-size: 0.75rem; letter-spacing: 0.04em; text-transform: uppercase;
          border: 1px solid var(--kb-rule); padding: 0.35rem 0.65rem; background: var(--kb-card);
          min-height: 44px; display: inline-flex; align-items: center;
        }
        .kb-progress {
          display: grid; grid-template-columns: repeat(6, minmax(44px, 1fr)); gap: 8px;
          margin: 0.75rem 0 1.25rem;
        }
        .kb-tick {
          min-height: 44px; min-width: 44px; padding: 0.5rem 0.25rem;
          background: transparent; border: 0; cursor: pointer;
          display: flex; flex-direction: column; justify-content: center; gap: 6px;
        }
        .kb-tick-bar { height: 4px; width: 100%; background: var(--kb-rule); transition: background 0.2s; }
        .kb-tick[aria-current="step"] .kb-tick-bar { background: var(--chapter-accent); }
        .kb-tick-num { font-size: 0.75rem; color: var(--kb-muted); }
        .kb-card {
          background: var(--kb-card); border: 1px solid var(--kb-rule);
          border-top: 4px solid var(--chapter-accent); padding: 1.25rem;
        }
        .kb-stats {
          display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
          gap: 0.75rem; margin: 1.25rem 0;
        }
        .kb-stat { border: 1px solid var(--kb-rule); padding: 0.75rem; font-size: 0.9rem; }
        .kb-btn {
          min-height: 44px; min-width: 44px; padding: 0.55rem 1rem;
          border: 1px solid var(--kb-ink); background: var(--kb-card); color: var(--kb-ink);
          font: inherit; font-weight: 500; cursor: pointer; line-height: 1.72;
          display: inline-flex; align-items: center; justify-content: center;
        }
        .kb-btn-primary {
          background: var(--kb-ink); color: #F7F4EE;
        }
        .kb-btn:focus-visible, .kb-tick:focus-visible, input:focus-visible, textarea:focus-visible, select:focus-visible {
          outline: 2px solid var(--chapter-accent); outline-offset: 2px;
        }
        .kb-poll-grid { display: grid; gap: 0.5rem; margin-top: 0.75rem; }
        .kb-radio-row {
          min-height: 44px; display: flex; align-items: center; justify-content: space-between; gap: 0.75rem;
          border: 1px solid var(--kb-rule); padding: 0.55rem 0.75rem; cursor: pointer; background: var(--kb-card);
        }
        .kb-radio-row input[type="radio"] {
          min-width: 22px; min-height: 22px; margin: 0;
        }
        .kb-radio-row[data-selected="true"] { border-color: var(--chapter-accent); box-shadow: inset 3px 0 0 var(--chapter-accent); }
        .kb-drawer-backdrop {
          position: fixed; inset: 0; background: rgba(22, 22, 26, 0.48);
          display: flex; justify-content: flex-end; z-index: 40;
        }
        .kb-drawer {
          width: min(100%, 440px); height: 100%; background: var(--kb-bg);
          border-left: 1px solid var(--kb-ink); padding: 1.25rem; overflow-y: auto;
        }
        .kb-field { display: flex; flex-direction: column; gap: 0.35rem; margin-bottom: 1rem; }
        .kb-input {
          min-height: 44px; padding: 0.6rem 0.75rem; border: 1px solid var(--kb-rule);
          background: var(--kb-card); font: inherit; color: var(--kb-ink); line-height: 1.72;
        }
        .kb-scrubber { width: 100%; min-height: 44px; touch-action: pan-y; accent-color: var(--chapter-accent); }
        .kb-mem-list { display: grid; gap: 0.75rem; margin-top: 1rem; }
        .kb-mem { border: 1px solid var(--kb-rule); background: var(--kb-card); padding: 0.9rem 1rem; }
        .kb-toast {
          position: fixed; bottom: 1rem; left: 50%; transform: translateX(-50%);
          background: var(--kb-ink); color: #F7F4EE; padding: 0.65rem 1rem;
          display: flex; align-items: center; gap: 0.75rem; z-index: 50;
        }
        .sr-only {
          position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px;
          overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0;
        }
        @media (max-width: 420px) {
          .kb-progress { gap: 4px; }
          .kb-tick { min-width: 0; padding: 0.5rem 0.1rem; }
        }
      `}</style>

      <div className="kb-wrap">
        <header className="kb-topbar">
          <div>
            <strong style={{ fontSize: "0.95rem" }}>2026 Year in Review</strong>
            <span style={{ color: "var(--kb-muted)", marginLeft: "0.5rem", fontSize: "0.85rem" }}>
              Bilingual Edition · CC BY-NC 4.0
            </span>
          </div>
          <span className="kb-badge">Saved locally (demo mode)</span>
        </header>

        <nav aria-label="Chapter progress" className="kb-progress">
          {CHAPTERS.map((c) => (
            <button
              key={c.id}
              type="button"
              className="kb-tick"
              aria-current={state.activeChapter === c.id ? "step" : undefined}
              aria-label={`Chapter ${c.code}: ${c.title}`}
              onClick={() => setState((prev) => ({ ...prev, activeChapter: c.id }))}
            >
              <span className="kb-tick-bar" />
              <span className="kb-tick-num">{c.code}</span>
            </button>
          ))}
        </nav>

        <main className="kb-card">
          <div style={{ fontSize: "0.8rem", color: "var(--chapter-accent)", fontWeight: 600 }}>
            CHAPTER {chapter.code} / 06
          </div>
          <h1 className="kb-display" style={{ fontSize: "clamp(1.5rem, 4vw, 2.2rem)", marginTop: "0.25rem" }}>
            {chapter.title}
          </h1>
          <p className="kb-hi" style={{ margin: "0.25rem 0 0.75rem", color: "var(--kb-muted)" }}>
            {chapter.titleHi}
          </p>
          <p className="kb-hi" style={{ margin: 0, fontSize: "1.02rem" }}>{chapter.hook}</p>

          <div className="kb-stats">
            {chapter.stats.map((s) => (
              <div key={s} className="kb-stat kb-hi">{s}</div>
            ))}
          </div>

          <hr className="kb-rule" />

          {chapter.id === 1 && (
            <section aria-label="Daily steps scrubber">
              <label htmlFor="step-slider" style={{ display: "block", fontWeight: 600 }}>
                Daily walk scrubber: {steps.toLocaleString()} / 5,000 steps
              </label>
              <input
                id="step-slider"
                type="range"
                min={0}
                max={5000}
                step={250}
                value={steps}
                onChange={(e) => setSteps(Number(e.target.value))}
                className="kb-scrubber"
              />
              <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
                {[0, 2500, 5000].map((v) => (
                  <button key={v} type="button" className="kb-btn" onClick={() => setSteps(v)}>
                    {v.toLocaleString()}
                  </button>
                ))}
              </div>
              <p className="kb-hi" style={{ marginTop: "0.75rem", color: "var(--kb-muted)" }}>
                {steps < 1500
                  ? "Morning light—leaving the desk before checking messages."
                  : steps < 4000
                  ? "Mid-walk—testing a couplet or argument out loud."
                  : "5,000 steps logged. Enough air to write cleanly."}
              </p>
            </section>
          )}

          {chapter.id === 2 && (
            <section aria-label="Catch the edge case">
              <p className="kb-hi" style={{ marginTop: 0 }}>
                <strong>Prompt check:</strong> A model translates a warm Hindi idiom literally and loses the irony. Your call?
              </p>
              <div style={{ display: "flex", gap: "0.75rem", flexWrap: "wrap" }}>
                <button
                  type="button"
                  className={state.edgeCaseVote === "pass" ? "kb-btn kb-btn-primary" : "kb-btn"}
                  onClick={() => setState((prev) => ({ ...prev, edgeCaseVote: "pass" }))}
                >
                  Pass
                </button>
                <button
                  type="button"
                  className={state.edgeCaseVote === "flag" ? "kb-btn kb-btn-primary" : "kb-btn"}
                  onClick={() => setState((prev) => ({ ...prev, edgeCaseVote: "flag" }))}
                >
                  Flag edge case
                </button>
              </div>
              {state.edgeCaseVote && (
                <p style={{ marginTop: "0.75rem", color: "var(--kb-muted)" }}>
                  {state.edgeCaseVote === "flag"
                    ? "Matches reviewer consensus: literal phrasing drops pragmatic intent."
                    : "Fair try—reviewers flagged this one for pragmatic drift."}
                </p>
              )}
            </section>
          )}

          {chapter.id === 3 && (
            <section aria-label="Root-to-Node toggle">
              <button
                type="button"
                className="kb-btn"
                aria-expanded={rootExpanded}
                onClick={() => setRootExpanded((v) => !v)}
              >
                {rootExpanded ? "Hide schema mapping" : "Inspect Root-to-Node mapping"}
              </button>
              {rootExpanded && (
                <div className="kb-stat kb-hi" style={{ marginTop: "0.75rem" }}>
                  <strong>अष्टाध्यायी rule -&gt;</strong> structured constraint tag · <strong>अमरकोश cluster -&gt;</strong> cultural synonym edge (preserves register &amp; phonetic context).
                </div>
              )}
            </section>
          )}

          {chapter.id === 4 && (
            <section aria-label="Marginalia bookmark and citation">
              <div style={{ display: "grid", gap: "0.5rem" }}>
                {[
                  "Open access keeps scholarship accountable to more than one room.",
                  "Bilingual prose bridges senior readers and younger collaborators.",
                ].map((line, i) => (
                  <button
                    key={line}
                    type="button"
                    className={state.bookmarkedLine === i ? "kb-btn kb-btn-primary kb-hi" : "kb-btn kb-hi"}
                    style={{ textAlign: "left", justifyContent: "flex-start" }}
                    onClick={() => setState((prev) => ({ ...prev, bookmarkedLine: i }))}
                  >
                    {state.bookmarkedLine === i ? "★ Bookmarked: " : "☆ Bookmark: "}
                    {line}
                  </button>
                ))}
              </div>
              <div style={{ marginTop: "0.75rem" }}>
                <button type="button" className="kb-btn" onClick={copyCitation}>
                  {copiedCitation ? "Citation copied" : "Copy CC BY-NC 4.0 citation"}
                </button>
              </div>
            </section>
          )}

          {chapter.id === 5 && (
            <section aria-label="VoicePrompter scroll speed preview">
              <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", marginBottom: "0.75rem" }}>
                {(["slow", "reading", "live"] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    className={promptSpeed === mode ? "kb-btn kb-btn-primary" : "kb-btn"}
                    onClick={() => setPromptSpeed(mode)}
                  >
                    {mode[0].toUpperCase() + mode.slice(1)}
                  </button>
                ))}
              </div>
              <div className="kb-stat kb-hi" style={{ overflowX: "auto", whiteSpace: "nowrap" }}>
                <span>
                  Preview ({promptSpeed} pace): शब्द वही जो सांस की रफ़्तार से चलें · Words that wait for your voice.
                </span>
              </div>
            </section>
          )}

          {chapter.id === 6 && (
            <section aria-label="Ghazal verse-to-frame scrubber">
              <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", marginBottom: "0.75rem" }}>
                {ghazalBeats.map((b, i) => (
                  <button
                    key={b.label}
                    type="button"
                    className={beatIndex === i ? "kb-btn kb-btn-primary" : "kb-btn"}
                    onClick={() => setBeatIndex(i)}
                  >
                    {b.label}
                  </button>
                ))}
              </div>
              <div className="kb-stat kb-hi">
                <strong>{ghazalBeats[beatIndex].line}</strong> — {ghazalBeats[beatIndex].note}
              </div>
            </section>
          )}

          <div style={{ display: "flex", justifyContent: "space-between", marginTop: "1.25rem", gap: "0.75rem", flexWrap: "wrap" }}>
            <button
              type="button"
              className="kb-btn"
              disabled={chapter.id === 1}
              onClick={() => setState((prev) => ({ ...prev, activeChapter: Math.max(1, prev.activeChapter - 1) }))}
            >
              Previous
            </button>
            <button
              type="button"
              className="kb-btn kb-btn-primary"
              disabled={chapter.id === 6}
              onClick={() => setState((prev) => ({ ...prev, activeChapter: Math.min(6, prev.activeChapter + 1) }))}
            >
              Next chapter
            </button>
          </div>
        </main>

        <section style={{ marginTop: "1.5rem" }}>
          <fieldset style={{ border: "1px solid var(--kb-rule)", padding: "1.25rem", background: "var(--kb-card)" }}>
            <legend className="kb-hi" style={{ fontWeight: 700, padding: "0 0.4rem" }}>
              Most memorable 2026 shift / 2026 का सबसे यादगार मोड़
            </legend>
            <p style={{ margin: "0 0 0.75rem", fontSize: "0.85rem", color: "var(--kb-muted)" }}>
              One vote per visitor · updates immediately
            </p>
            <div className="kb-poll-grid">
              {CHAPTERS.map((c) => {
                const count = pollTotals.totals[c.id];
                const pct = Math.round((count / pollTotals.sum) * 100);
                const selected = state.votedShiftId === c.id;
                return (
                  <label key={c.id} className="kb-radio-row kb-hi" data-selected={selected}>
                    <span style={{ display: "flex", alignItems: "center", gap: "0.6rem" }}>
                      <input
                        type="radio"
                        name="memorable-shift"
                        checked={selected}
                        onChange={() => handleVote(c.id)}
                      />
                      <span>{c.shortLabel}</span>
                    </span>
                    <span style={{ fontVariantNumeric: "tabular-nums", fontSize: "0.85rem", flexShrink: 0 }}>
                      {pct}% ({count})
                    </span>
                  </label>
                );
              })}
            </div>
            <div style={{ marginTop: "0.9rem", display: "flex", gap: "0.75rem", flexWrap: "wrap", alignItems: "center" }}>
              <button type="button" className="kb-btn" onClick={handleResetVote} disabled={!state.votedShiftId}>
                Reset my vote
              </button>
              <button
                ref={drawerTriggerRef}
                type="button"
                className="kb-btn kb-btn-primary"
                onClick={openDrawer}
              >
                Add a memory
              </button>
            </div>
          </fieldset>
        </section>

        <section style={{ marginTop: "1.5rem" }} aria-label="Pinned memories">
          <h2 className="kb-display" style={{ fontSize: "1.25rem" }}>Marginalia &amp; Memories ({state.memories.length})</h2>
          <div className="kb-mem-list">
            {state.memories.map((m) => (
              <article key={m.id} className="kb-mem">
                <p className="kb-hi" style={{ margin: "0 0 0.4rem" }}>{m.text}</p>
                <div style={{ fontSize: "0.8rem", color: "var(--kb-muted)" }}>
                  {m.author} · {m.chapterId ? `Chapter 0${m.chapterId}` : "General 2026"} · {m.script}
                </div>
              </article>
            ))}
          </div>
        </section>

        <div role="status" aria-live="polite" className="sr-only">
          {statusMessage}
          {nfcLength >= 260 ? ` ${280 - nfcLength} characters remaining.` : ""}
        </div>

        {undoMemoryId && (
          <div className="kb-toast" role="status" aria-live="polite">
            <span>Memory pinned.</span>
            <button type="button" className="kb-btn" onClick={handleUndoMemory}>
              Undo
            </button>
          </div>
        )}

        {drawerOpen && (
          <div
            className="kb-drawer-backdrop"
            onClick={(e) => {
              if (e.target === e.currentTarget) closeDrawer();
            }}
          >
            <div
              ref={drawerRef}
              className="kb-drawer"
              role="dialog"
              aria-modal="true"
              aria-labelledby="memory-drawer-title"
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1rem" }}>
                <h2 id="memory-drawer-title" className="kb-display" style={{ fontSize: "1.3rem" }}>
                  Add a memory
                </h2>
                <button type="button" className="kb-btn" onClick={closeDrawer}>
                  Close
                </button>
              </div>

              <form onSubmit={handleSubmitMemory} noValidate>
                <input
                  type="text"
                  name="website"
                  value={honeypot}
                  onChange={(e) => setHoneypot(e.target.value)}
                  tabIndex={-1}
                  autoComplete="off"
                  className="sr-only"
                  aria-hidden="true"
                />

                <div className="kb-field">
                  <label htmlFor="memory-text">Your memory or marginalia ({nfcLength}/280)</label>
                  <textarea
                    ref={textareaRef}
                    id="memory-text"
                    rows={4}
                    className="kb-input kb-hi"
                    value={memoryText}
                    onChange={(e) => setMemoryText(e.target.value)}
                    placeholder="A line, a footnote, or a moment from 2026—in Hindi, English, or both."
                    required
                  />
                </div>

                <div className="kb-field">
                  <label htmlFor="memory-chapter">Tie to a chapter</label>
                  <select
                    id="memory-chapter"
                    className="kb-input"
                    value={memoryChapter}
                    onChange={(e) => setMemoryChapter(e.target.value === "" ? "" : Number(e.target.value))}
                  >
                    <option value="">General 2026</option>
                    {CHAPTERS.map((c) => (
                      <option key={c.id} value={c.id}>{c.shortLabel}</option>
                    ))}
                  </select>
                </div>

                <div className="kb-field">
                  <label htmlFor="memory-author">Name or handle</label>
                  <input
                    id="memory-author"
                    type="text"
                    maxLength={40}
                    className="kb-input kb-hi"
                    value={memoryAuthor}
                    onChange={(e) => setMemoryAuthor(e.target.value)}
                    placeholder="Anonymous reader"
                  />
                </div>

                <div className="kb-field">
                  <label htmlFor="memory-script">Script</label>
                  <select
                    id="memory-script"
                    className="kb-input"
                    value={memoryScript}
                    onChange={(e) => setMemoryScript(e.target.value as ScriptHint)}
                  >
                    <option value="Auto">Auto-detect</option>
                    <option value="HI">HI</option>
                    <option value="EN">EN</option>
                    <option value="Bilingual">Bilingual</option>
                  </select>
                </div>

                <label style={{ display: "flex", gap: "0.6rem", alignItems: "flex-start", marginBottom: "1rem", minHeight: "44px" }}>
                  <input
                    type="checkbox"
                    checked={ccAgreed}
                    onChange={(e) => setCcAgreed(e.target.checked)}
                    style={{ marginTop: "0.25rem", width: "22px", height: "22px" }}
                  />
                  <span style={{ fontSize: "0.9rem" }}>
                    CC BY-NC 4.0 friendly — okay to display in this review feed.
                  </span>
                </label>

                {formError && (
                  <p role="alert" style={{ color: "#B91C1C", margin: "0 0 0.75rem", fontSize: "0.9rem" }}>
                    {formError}
                  </p>
                )}

                <button type="submit" className="kb-btn kb-btn-primary" style={{ width: "100%" }}>
                  Pin to the edition
                </button>
              </form>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}