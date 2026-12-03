import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { deleteFile, getFile, putFile } from '../lib/storage';
import { ACCEPTED, fileToSource, loadPdfjs } from '../resume/load';
import {
  checkIntegrity,
  listFields,
  reviewStats,
  sourceCoverage,
  textOfSpans,
  toApplicationProfile,
  updateField,
  type Field,
  type FieldRef,
  type ParsedResume,
  type Span,
} from '../resume/model';
import { parseResume } from '../resume/parse';
import { count } from './controls';
import { groupKind, outlineOf, tickOf, type GroupKind } from './resumeOutline';

interface Props {
  resume: ParsedResume | null;
  setResume: (r: ParsedResume | null) => void;
}

export function ResumePage({ resume, setResume }: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const onFile = async (file: File) => {
    setBusy(true);
    setError(null);
    try {
      const { source, bytes } = await fileToSource(file);
      if (resume) await deleteFile(resume.source.sha256);
      await putFile(source.sha256, bytes);
      setResume(parseResume(source));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (!resume) return <Dropzone onFile={onFile} busy={busy} error={error} />;
  return (
    <Review
      resume={resume}
      setResume={setResume}
      onReplace={onFile}
      onRemove={() => {
        void deleteFile(resume.source.sha256);
        setResume(null);
      }}
      error={error}
    />
  );
}

function Dropzone({ onFile, busy, error }: { onFile: (f: File) => void; busy: boolean; error: string | null }) {
  const [drag, setDrag] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  return (
    <main>
      <div
        className={`dropzone${drag ? ' drag' : ''}`}
        onDragOver={(e) => {
          e.preventDefault();
          setDrag(true);
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          const f = e.dataTransfer.files[0];
          if (f) onFile(f);
        }}
      >
        <h2>Add your resume</h2>
        <p className="muted" style={{ margin: 0, maxWidth: 460 }}>
          We break it into contact details, experience, education and skills, then show you exactly where each piece came from so you can confirm
          it. Applications only ever use your own words, exactly as written.
        </p>
        <button className="btn primary" onClick={() => input.current?.click()} disabled={busy}>
          {busy ? 'Reading…' : 'Choose a file'}
        </button>
        <span className="small muted">PDF, DOCX or TXT. It stays in this browser and is never uploaded.</span>
        {error && <div className="notice bad">{error}</div>}
        <input ref={input} type="file" accept={ACCEPTED} hidden onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])} />
      </div>
    </main>
  );
}

const DOT: Record<GroupKind, string> = {
  contact: 'var(--contact-strong)',
  experience: 'var(--exp-strong)',
  education: 'var(--edu-strong)',
  skills: 'var(--skill-strong)',
  other: 'var(--other-strong)',
};

const HEADING = -2;
const NONE = -1;

/** Below this the parser is guessing which slot the words belong in, and the field is marked for a look. */
const UNSURE = 0.6;
const SURE = 0.85;

function Review(props: { resume: ParsedResume; setResume: (r: ParsedResume) => void; onReplace: (f: File) => void; onRemove: () => void; error: string | null }) {
  const { resume, setResume, onReplace, onRemove, error } = props;
  const refs = useMemo(() => listFields(resume), [resume]);
  const outline = useMemo(() => outlineOf(refs), [refs]);
  const [activeId, setActiveId] = useState<string | null>(refs[0]?.field.id ?? null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [view, setView] = useState<'page' | 'text'>(resume.source.kind === 'pdf' ? 'page' : 'text');
  const [bytes, setBytes] = useState<ArrayBuffer | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let live = true;
    setBytes(null);
    if (resume.source.kind === 'pdf') void getFile(resume.source.sha256).then((b) => live && setBytes(b ?? null));
    return () => {
      live = false;
    };
  }, [resume.source.sha256, resume.source.kind]);

  const stats = useMemo(() => reviewStats(resume), [resume]);
  const coverage = useMemo(() => sourceCoverage(resume), [resume]);
  const problems = useMemo(() => checkIntegrity(resume), [resume]);

  /** For each source character: index into refs, HEADING, or NONE. */
  const owner = useMemo(() => {
    const o = new Int32Array(resume.source.text.length).fill(NONE);
    resume.sections.forEach((s) => s.heading?.spans.forEach((sp) => o.fill(HEADING, sp.start, sp.end)));
    refs.forEach((r, i) => r.field.spans.forEach((sp) => o.fill(i, sp.start, sp.end)));
    return o;
  }, [resume, refs]);

  const patch = useCallback((ref: FieldRef, p: Partial<Field>) => setResume(updateField(resume, ref.path, p)), [resume, setResume]);

  const move = useCallback(
    (delta: number, onlyPending = false) => {
      const i = refs.findIndex((r) => r.field.id === activeId);
      for (let k = 1; k <= refs.length; k++) {
        const next = refs[(i + delta * k + refs.length * k) % refs.length];
        if (!onlyPending || next.field.status === 'pending') {
          setActiveId(next.field.id);
          return;
        }
      }
    },
    [refs, activeId],
  );

  const setStatus = useCallback(
    (ref: FieldRef, status: Field['status'], advance = false) => {
      patch(ref, { status: ref.field.status === status ? 'pending' : status });
      if (advance) move(1);
    },
    [patch, move],
  );

  /**
   * The tick of a line or of a section. It confirms what is still to review there. Once everything is confirmed,
   * it takes the confirmations back. What was removed stays removed either way.
   */
  const tick = (ticked: FieldRef[]) => {
    const [from, to]: Field['status'][] = tickOf(ticked) === 'on' ? ['verified', 'pending'] : ['pending', 'verified'];
    let next = resume;
    for (const r of ticked) if (r.field.status === from) next = updateField(next, r.path, { status: to });
    setResume(next);
  };

  // Keyboard review: j/k move, v verify, x reject, e edit, n next unreviewed.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      // A tick is an input too, and the keys go on working from it. A box that is typed in keeps its keys.
      if (t.closest('input:not([type="checkbox"]), textarea, select') || e.metaKey || e.ctrlKey || e.altKey) return;
      const ref = refs.find((r) => r.field.id === activeId);
      const k = e.key.toLowerCase();
      // Enter and the space bar belong to a button or a tick that has the focus. Anywhere else they confirm.
      const onControl = !!t.closest('button, input, a');
      const press = (e.key === 'Enter' && !onControl) || (e.key === ' ' && !!t.closest('.field'));
      if (k === 'j' || e.key === 'ArrowDown') move(1);
      else if (k === 'k' || e.key === 'ArrowUp') move(-1);
      else if (k === 'n') move(1, true);
      else if (ref && (k === 'v' || press)) setStatus(ref, 'verified', ref.field.status !== 'verified');
      else if (ref && k === 'x') setStatus(ref, 'rejected', ref.field.status !== 'rejected');
      else if (ref && k === 'e') setEditingId(ref.field.id);
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [refs, activeId, move, setStatus]);

  // Keep the active field visible in both panes. If the focus was on a field, it goes along.
  useEffect(() => {
    if (!activeId || !root.current) return;
    root.current.querySelectorAll<HTMLElement>(`[data-field="${CSS.escape(activeId)}"]`).forEach((el) => {
      el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      const focused = document.activeElement;
      if (el.matches('.field') && focused !== el && focused?.matches('.field')) el.focus({ preventScroll: true });
    });
  }, [activeId, view]);

  const useSelection = (span: Span) => {
    const ref = refs.find((r) => r.field.id === activeId);
    if (!ref) return;
    const text = resume.source.text;
    let { start, end } = span;
    while (start < end && /\s/.test(text[start])) start++;
    while (end > start && /\s/.test(text[end - 1])) end--;
    if (end <= start) return;
    // One span per line, so wrapped selections stay verbatim line by line.
    const spans = resume.source.lines
      .map((l) => ({ start: Math.max(l.start, start), end: Math.min(l.end, end) }))
      .filter((s) => s.end > s.start);
    patch(ref, { spans, value: textOfSpans(text, spans), origin: 'source', status: 'verified' });
  };

  const exportProfile = () => {
    const blob = new Blob([JSON.stringify(toApplicationProfile(resume), null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${resume.label}-verified.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const save = (r: FieldRef, value: string | null) => {
    setEditingId(null);
    if (value !== null && value.trim() && value.trim() !== r.field.value) {
      patch(r, { value: value.trim(), origin: 'user', spans: [], status: 'verified' });
    }
  };

  const activeRef = refs.find((r) => r.field.id === activeId);
  const pct = (n: number) => `${stats.total ? (n / stats.total) * 100 : 0}%`;
  const isPdf = resume.source.kind === 'pdf';

  return (
    <main className="review" ref={root}>
      {error && <div className="notice bad">{error}</div>}
      <div className="review-body">
        <section className="pane" aria-label="Original resume">
          <div className="pane-head">
            <strong className="file-name">{resume.source.fileName}</strong>
            <span className="grow" />
            {isPdf && (
              <span className="switch" role="group" aria-label="Show the resume as">
                <button aria-pressed={view === 'page'} onClick={() => setView('page')}>
                  Page
                </button>
                <button aria-pressed={view === 'text'} onClick={() => setView('text')}>
                  Text
                </button>
              </span>
            )}
            <button className="btn small" onClick={() => fileInput.current?.click()}>
              Replace
            </button>
            <button className="btn small" onClick={() => confirm('Remove this resume from this browser?') && onRemove()}>
              Remove
            </button>
            <input ref={fileInput} type="file" accept={ACCEPTED} hidden onChange={(e) => e.target.files?.[0] && onReplace(e.target.files[0])} />
          </div>
          <div className="pane-body">
            {view === 'page' && isPdf ? (
              bytes ? (
                <PdfView resume={resume} bytes={bytes} refs={refs} owner={owner} activeId={activeId} setActiveId={setActiveId} />
              ) : (
                <div className="empty">
                  The original file isn't stored in this browser any more.
                  <br />
                  <button className="btn small" onClick={() => setView('text')}>
                    Show text view
                  </button>
                </div>
              )
            ) : (
              <TextView resume={resume} refs={refs} owner={owner} activeId={activeId} setActiveId={setActiveId} activeLabel={activeRef?.label} onUseSelection={useSelection} />
            )}
          </div>
          <div className="pane-foot">
            <span title="Share of the resume's text that ended up in a field. Underlined text was not captured.">{Math.round(coverage * 100)}% of text captured</span>
            <span className={problems.length ? 'bad' : undefined} title={problems.map((p) => `${p.label}: ${p.reason}`).join('\n')}>
              {problems.length ? `${count(problems.length, 'field differs', 'fields differ')} from the source` : 'Every field matches the source word for word'}
            </span>
          </div>
        </section>

        <section className="pane" aria-label="Extracted fields">
          <div className="pane-head">
            <strong>What we read</strong>
            <span className="small muted" title={`${stats.verified} confirmed, ${stats.rejected} removed, ${stats.pending} to review`}>
              {stats.verified + stats.rejected} of {stats.total} reviewed
            </span>
            <span className="grow" />
            <button className="btn small" onClick={() => move(1, true)} disabled={!stats.pending}>
              Next to review <Key>N</Key>
            </button>
            <button className="btn small" onClick={exportProfile} disabled={problems.length > 0} title="Download the confirmed fields as JSON">
              Export confirmed
            </button>
            <span className="progress" aria-hidden="true">
              <span style={{ width: pct(stats.verified), background: 'var(--ok)' }} />
              <span style={{ width: pct(stats.rejected), background: 'var(--bad)' }} />
            </span>
          </div>
          <div className="pane-body fields">
            {refs.length > 0 && (
              <p className="intro">
                Tick what was read correctly. An application uses only what is ticked, word for word. Press any text to see where it came from, or to
                change or remove it.
              </p>
            )}
            {outline.map((s) => (
              <div className="group" key={s.key} style={{ ['--dot' as string]: DOT[s.kind] }}>
                <div className="group-head">
                  <Tick refs={s.refs} label={`Confirm all of ${s.title}`} onToggle={() => tick(s.refs)} />
                  <h3>{s.title}</h3>
                </div>
                {s.entries.map((entry) => (
                  <div className="entry" key={entry.key}>
                    {entry.lines.map((l) => (
                      <div className={`line ${l.shape}${tickOf(l.refs) === 'mixed' ? ' mixed' : ''}`} key={l.key}>
                        <Tick
                          refs={l.refs}
                          label={`Confirm ${l.name}`}
                          onToggle={() => {
                            setActiveId((l.refs.find((r) => r.field.status !== 'rejected') ?? l.refs[0]).field.id);
                            tick(l.refs);
                          }}
                        />
                        {l.label && <span className="line-label">{l.label}</span>}
                        <div className="line-body">
                          {l.refs.map((r, i) => (
                            <Fragment key={r.field.id}>
                              {i > 0 && <span className="sep">{between(l.refs[i - 1], r)}</span>}
                              <FieldText r={r} active={r.field.id === activeId} editing={r.field.id === editingId} onFocus={() => setActiveId(r.field.id)} onSave={(value) => save(r, value)} />
                            </Fragment>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            ))}
            {!refs.length && <div className="empty">Nothing could be read from this file. Try the Text view to see what was extracted.</div>}
          </div>
          {activeRef && <FieldBar r={activeRef} onStatus={(s) => setStatus(activeRef, s)} onEdit={() => setEditingId(activeRef.field.id)} />}
        </section>
      </div>
    </main>
  );
}

/** A key that does what the button beside it does. It is for the eye only: the button is named without it. */
const Key = ({ children }: { children: string }) => (
  <span className="kbd" aria-hidden="true">
    {children}
  </span>
);

/** What stands between two fields on one line. None of it belongs to a field. */
function between(before: FieldRef, after: FieldRef): string {
  if (before.path[2] === 'category') return ' ';
  if (before.path[0] === 'experience' && before.path[2] === 'title' && after.path[2] === 'company') return ' at ';
  return ' · ';
}

function Tick({ refs, label, onToggle }: { refs: FieldRef[]; label: string; onToggle: () => void }) {
  const state = tickOf(refs);
  return (
    <input
      type="checkbox"
      className="tick"
      aria-label={label}
      title={state === 'mixed' ? 'Partly confirmed. Tick to confirm the rest.' : state === 'none' ? 'Removed' : label}
      checked={state === 'on'}
      disabled={state === 'none'}
      ref={(el) => {
        if (el) el.indeterminate = state === 'mixed';
      }}
      onChange={onToggle}
    />
  );
}

/** One field in the outline: its words, which can be pressed to choose it. */
function FieldText(props: { r: FieldRef; active: boolean; editing: boolean; onFocus: () => void; onSave: (value: string | null) => void }) {
  const { r, active, editing, onFocus, onSave } = props;
  const f = r.field;
  const unsure = f.status === 'pending' && f.origin === 'source' && f.confidence < UNSURE;
  const cls = ['field', f.status, active && 'active', editing && 'editing', r.path[2] === 'category' && 'cat'].filter(Boolean).join(' ');
  return (
    <span className={cls} data-field={f.id} title={editing ? undefined : r.label} onClick={onFocus} {...(editing ? {} : { role: 'button', tabIndex: 0, 'aria-current': active || undefined, onFocus })}>
      {unsure && <span className="conf" title="Check this one" />}
      <span className="value">
        {editing ? (
          <textarea
            autoFocus
            aria-label={r.label}
            defaultValue={f.value}
            onBlur={(e) => onSave(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') onSave(null);
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                onSave((e.target as HTMLTextAreaElement).value);
              }
            }}
          />
        ) : (
          f.value
        )}
      </span>
      {f.origin === 'user' && (
        <span className="tag-user" title="You typed this; it doesn't come from the file">
          typed
        </span>
      )}
    </span>
  );
}

/** Under the outline: which field is chosen, how it stands, and what can be done with it. */
function FieldBar({ r, onStatus, onEdit }: { r: FieldRef; onStatus: (s: Field['status']) => void; onEdit: () => void }) {
  const f = r.field;
  const stands = f.status === 'verified' ? 'Confirmed' : f.status === 'rejected' ? 'Removed' : 'To review';
  const note = f.origin === 'user' ? 'You typed this' : f.status !== 'pending' || f.confidence >= SURE ? null : f.confidence < UNSURE ? 'Check this one' : 'Worth a look';
  return (
    <div className="pane-foot field-bar" role="group" aria-label="Chosen field">
      <span className="field-bar-what" aria-live="polite">
        <strong>{r.label}</strong>
        <span className={f.status}>{stands}</span>
        {note && <span className={f.origin === 'user' ? undefined : 'warn'}>{note}</span>}
      </span>
      <span className="field-bar-actions">
        <span className="keys">
          <Key>J</Key> <Key>K</Key> move
        </span>
        <button className="btn small v" aria-pressed={f.status === 'verified'} onClick={() => onStatus('verified')}>
          Confirm <Key>V</Key>
        </button>
        <button className="btn small r" aria-pressed={f.status === 'rejected'} onClick={() => onStatus('rejected')}>
          Remove <Key>X</Key>
        </button>
        <button className="btn small" onClick={onEdit}>
          Edit <Key>E</Key>
        </button>
      </span>
    </div>
  );
}

interface ViewProps {
  resume: ParsedResume;
  refs: FieldRef[];
  owner: Int32Array;
  activeId: string | null;
  setActiveId: (id: string) => void;
}

function TextView(props: ViewProps & { activeLabel?: string; onUseSelection: (s: Span) => void }) {
  const { resume, refs, owner, activeId, setActiveId, activeLabel, onUseSelection } = props;
  const text = resume.source.text;
  const pre = useRef<HTMLPreElement>(null);
  const [sel, setSel] = useState<{ span: Span; x: number; y: number } | null>(null);

  const segments = useMemo(() => {
    const out: { start: number; end: number; o: number }[] = [];
    let start = 0;
    for (let i = 1; i <= text.length; i++) {
      if (i === text.length || owner[i] !== owner[start]) {
        out.push({ start, end: i, o: owner[start] });
        start = i;
      }
    }
    return out;
  }, [text, owner]);

  const onMouseUp = () => {
    const s = window.getSelection();
    if (!s || s.isCollapsed || !pre.current || !s.rangeCount) return setSel(null);
    const range = s.getRangeAt(0);
    const a = offsetOf(range.startContainer, range.startOffset);
    const b = offsetOf(range.endContainer, range.endOffset);
    if (a === undefined || b === undefined || b <= a) return setSel(null);
    const rect = range.getBoundingClientRect();
    setSel({ span: { start: a, end: b }, x: rect.left, y: rect.bottom + 6 });
  };

  return (
    <>
      <pre className="source-text" ref={pre} onMouseUp={onMouseUp}>
        {segments.map((s) => {
          const str = text.slice(s.start, s.end);
          if (s.o === HEADING) {
            return (
              <span key={s.start} data-start={s.start} className="heading">
                {str}
              </span>
            );
          }
          if (s.o === NONE) {
            const blank = !/[A-Za-z0-9]/.test(str);
            return (
              <span key={s.start} data-start={s.start} className={blank ? undefined : 'unassigned'} title={blank ? undefined : 'Not captured in any field'}>
                {str}
              </span>
            );
          }
          const r = refs[s.o];
          return (
            <span
              key={s.start}
              data-start={s.start}
              data-field={r.field.id}
              className={`seg g-${groupKind(r.path)}${r.field.id === activeId ? ' active' : ''}${r.field.status === 'rejected' ? ' rejected' : ''}`}
              title={r.label}
              onClick={() => window.getSelection()?.isCollapsed !== false && setActiveId(r.field.id)}
            >
              {str}
            </span>
          );
        })}
      </pre>
      {sel && activeLabel && (
        <div className="selection-pop" style={{ left: Math.max(8, sel.x), top: sel.y }}>
          Use this text for <strong>{activeLabel}</strong>
          <button
            onMouseDown={(e) => {
              e.preventDefault();
              onUseSelection(sel.span);
              window.getSelection()?.removeAllRanges();
              setSel(null);
            }}
          >
            Use
          </button>
        </div>
      )}
    </>
  );
}

/** Document offset of a DOM selection endpoint inside the text view. */
function offsetOf(node: Node, offset: number): number | undefined {
  const el = (node.nodeType === Node.TEXT_NODE ? node.parentElement : (node as Element))?.closest('[data-start]') as HTMLElement | null;
  if (!el) return undefined;
  const base = Number(el.dataset.start);
  return node.nodeType === Node.TEXT_NODE ? base + offset : base + (offset > 0 ? (el.textContent?.length ?? 0) : 0);
}

function PdfView({ resume, bytes, refs, owner, activeId, setActiveId }: ViewProps & { bytes: ArrayBuffer }) {
  const pages = resume.source.pages ?? [];
  const items = resume.source.items ?? [];
  const canvases = useRef<(HTMLCanvasElement | null)[]>([]);

  /**
   * One highlight per run of characters with the same owner. A single PDF
   * text run can hold several fields ("Title, Company"), so runs are split
   * proportionally by character position.
   */
  const rects = useMemo(() => {
    const text = resume.source.text;
    const out: { key: string; page: number; o: number; x: number; y: number; w: number; h: number }[] = [];
    for (const it of items) {
      const len = it.end - it.start;
      let runStart = it.start;
      for (let i = it.start + 1; i <= it.end; i++) {
        if (i < it.end && owner[i] === owner[runStart]) continue;
        const o = owner[runStart];
        const hasText = /[A-Za-z0-9]/.test(text.slice(runStart, i));
        if (o !== HEADING && (o >= 0 || hasText)) {
          out.push({
            key: `${it.start}:${runStart}`,
            page: it.page,
            o,
            x: it.box.x + (it.box.w * (runStart - it.start)) / len,
            y: it.box.y,
            w: (it.box.w * (i - runStart)) / len,
            h: it.box.h,
          });
        }
        runStart = i;
      }
    }
    return out;
  }, [items, owner, resume.source.text]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const pdfjs = await loadPdfjs();
      const doc = await pdfjs.getDocument({ data: bytes.slice(0) }).promise;
      for (let p = 1; p <= doc.numPages && !cancelled; p++) {
        const canvas = canvases.current[p - 1];
        if (!canvas) continue;
        const page = await doc.getPage(p);
        const viewport = page.getViewport({ scale: 2 });
        canvas.width = viewport.width;
        canvas.height = viewport.height;
        await page.render({ canvasContext: canvas.getContext('2d')!, viewport }).promise;
      }
    })().catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [bytes]);

  return (
    <div className="pdf-pages">
      {pages.map((pg, pi) => (
        <div key={pi} className="pdf-page" style={{ width: '100%', maxWidth: 820, aspectRatio: `${pg.width} / ${pg.height}` }}>
          <canvas ref={(el) => void (canvases.current[pi] = el)} />
          {rects
            .filter((it) => it.page === pi)
            .map((it) => {
              const r = it.o >= 0 ? refs[it.o] : undefined;
              const style = {
                left: `${(it.x / pg.width) * 100}%`,
                top: `${(it.y / pg.height) * 100}%`,
                width: `${(it.w / pg.width) * 100}%`,
                height: `${((it.h * 1.15) / pg.height) * 100}%`,
              };
              if (!r) return <div key={it.key} className="hl unassigned" style={style} title="Not captured in any field" />;
              if (r.field.status === 'rejected') return null;
              return (
                <div
                  key={it.key}
                  className={`hl g-${groupKind(r.path)}${r.field.id === activeId ? ' active' : ''}`}
                  data-field={r.field.id}
                  style={style}
                  title={r.label}
                  onClick={() => setActiveId(r.field.id)}
                />
              );
            })}
        </div>
      ))}
    </div>
  );
}
