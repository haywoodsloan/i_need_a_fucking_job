/**
 * How the fields of a resume are laid out for review: as an outline that reads like the resume itself.
 *
 * `listFields` gives every field in order, one after another. Shown that way, a one-page resume is a list of fifty
 * rows. Here the same fields, in the same order, are put on lines the way a resume puts them: a job is its title
 * and employer on one line, where and when on the next, then its bullets. A line holds one field or a few that are
 * read together, and it is confirmed with one tick.
 *
 * Nothing here changes a field or its words. It only says which fields sit together.
 */
import type { FieldRef } from '../resume/model';

/** Which colour a field has in the original beside the outline. */
export type GroupKind = 'contact' | 'experience' | 'education' | 'skills' | 'other';

export const groupKind = (path: (string | number)[]): GroupKind => {
  const head = path[0];
  return head === 'contact' || head === 'experience' || head === 'education' || head === 'skills' ? head : 'other';
};

/**
 * What a line looks like:
 * - `row`: a name for the line, then its value ("Email", then the address);
 * - `head`: the first line of a job or a school, in bold;
 * - `meta`: the where and when under it;
 * - `text`: a sentence or a bullet;
 * - `list`: short things one after another, such as skills.
 */
export type LineShape = 'row' | 'head' | 'meta' | 'text' | 'list';

export interface OutlineLine {
  key: string;
  shape: LineShape;
  /** What the line is, for its tick: "Email", "Experience 1 · Title and Company". */
  name: string;
  /** Shown in front of a `row`. */
  label?: string;
  /** The fields on the line, in the order `listFields` has them. Never empty. */
  refs: FieldRef[];
}

/** One job, one school, or the whole of a section that has no entries of its own. */
export interface OutlineEntry {
  key: string;
  lines: OutlineLine[];
}

export interface OutlineSection {
  key: string;
  title: string;
  kind: GroupKind;
  entries: OutlineEntry[];
  /** Every field of the section. */
  refs: FieldRef[];
}

const TITLES: Record<string, string> = { contact: 'Contact', summary: 'Summary', experience: 'Experience', education: 'Education', skills: 'Skills' };

/** "Experience 1 · Title" is "Title" inside its own entry. */
const short = (r: FieldRef) => (r.label.includes(' · ') ? r.label.split(' · ').slice(1).join(' · ') : r.label);

const sentence = (words: string[]) => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`);

/** The first line of an entry, and what stands under it. Anything else is a line of its own. */
const HEAD: Record<string, string[]> = { experience: ['title', 'company'], education: ['institution'] };
const META: Record<string, string[]> = { experience: ['location', 'dates'], education: ['degree', 'fieldOfStudy', 'location', 'dates', 'gpa'] };

export function outlineOf(refs: FieldRef[]): OutlineSection[] {
  const sections: OutlineSection[] = [];
  const section = (key: string, title: string, kind: GroupKind) => {
    let s = sections.find((x) => x.key === key);
    if (!s) sections.push((s = { key, title, kind, entries: [], refs: [] }));
    return s;
  };
  const entry = (s: OutlineSection, key: string) => {
    let e = s.entries.find((x) => x.key === key);
    if (!e) s.entries.push((e = { key, lines: [] }));
    return e;
  };
  /** Adds the field to the line with this key, which is started if it is not there yet. */
  const put = (e: OutlineEntry, key: string, shape: LineShape, r: FieldRef, label?: string) => {
    let l = e.lines.find((x) => x.key === key);
    if (!l) e.lines.push((l = { key, shape, name: '', label, refs: [] }));
    l.refs.push(r);
    return l;
  };

  for (const r of refs) {
    const [top, second, third] = r.path;
    if (top === 'contact') {
      const s = section('contact', TITLES.contact, 'contact');
      s.refs.push(r);
      const e = entry(s, 'contact');
      if (second === 'links') {
        // Every link is on the one line, however many there are.
        const l = put(e, 'contact.links', 'row', r);
        l.label = l.name = l.refs.length > 1 ? 'Links' : 'Link';
      } else put(e, `contact.${second}`, 'row', r, r.label);
    } else if (top === 'summary') {
      const s = section('summary', TITLES.summary, 'other');
      s.refs.push(r);
      put(entry(s, 'summary'), r.field.id, 'text', r);
    } else if (top === 'experience' || top === 'education') {
      const s = section(top, TITLES[top], top);
      s.refs.push(r);
      const e = entry(s, `${top}.${second}`);
      const slot = String(third);
      if (HEAD[top].includes(slot)) put(e, `${e.key}.head`, 'head', r);
      else if (META[top].includes(slot)) put(e, `${e.key}.meta`, 'meta', r);
      else put(e, r.field.id, 'text', r);
    } else if (top === 'skills') {
      const s = section('skills', TITLES.skills, 'skills');
      s.refs.push(r);
      // A group of skills is one line: what it is called, if anything, and then each skill.
      put(entry(s, 'skills'), `skills.${second}`, 'list', r).name = r.group;
    } else {
      // A section the parser has no shape for, such as certifications. Its lines are kept as they are.
      const s = section(`sections.${second}`, r.group, 'other');
      s.refs.push(r);
      put(entry(s, s.key), r.field.id, 'text', r);
    }
  }

  for (const s of sections) {
    for (const e of s.entries) {
      for (const l of e.lines) {
        if (l.name) continue;
        if (l.refs.length === 1) l.name = l.refs[0].label;
        else l.name = `${l.refs[0].group} · ${sentence(l.refs.map(short))}`;
      }
    }
  }
  return sections;
}

/**
 * What the tick of a line or a section shows. A field that was removed is left out of the count: a line is done
 * when everything that is still in it is confirmed.
 */
export type TickState = 'on' | 'off' | 'mixed' | 'none';

export function tickOf(refs: FieldRef[]): TickState {
  const kept = refs.filter((r) => r.field.status !== 'rejected');
  if (!kept.length) return 'none';
  const confirmed = kept.filter((r) => r.field.status === 'verified').length;
  return confirmed === kept.length ? 'on' : confirmed ? 'mixed' : 'off';
}
