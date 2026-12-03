/**
 * The outline the review screen shows: which fields of a resume stand together on a line, and what the tick of a
 * line says. The page that draws it is tested in ResumePage.test.tsx.
 */
import { describe, expect, it } from 'vitest';
import basicResume from '../../test/fixtures/resumes/basic.txt?raw';
import { buildTextSource } from '../resume/extract';
import { listFields, updateField, type FieldRef, type ParsedResume } from '../resume/model';
import { parseResume } from '../resume/parse';
import { groupKind, outlineOf, tickOf, type OutlineLine } from './resumeOutline';

const parse = (text: string) => parseResume(buildTextSource(text, { fileName: 'r.txt', mimeType: 'text/plain', kind: 'text', sha256: 'abc123' }));
const lines = (resume: ParsedResume) => outlineOf(listFields(resume)).flatMap((s) => s.entries.flatMap((e) => e.lines));
/** A line as a person would read it out: "head: Senior Software Engineer | Globex Corporation". */
const said = (l: OutlineLine) => `${l.shape}: ${l.label ? `${l.label} = ` : ''}${l.refs.map((r) => r.field.value).join(' | ')}`;
const section = (resume: ParsedResume, title: string) => outlineOf(listFields(resume)).find((s) => s.title === title)!;

describe('the outline of a resume', () => {
  const resume = parse(basicResume);

  it('keeps every field, once, in the order the keyboard goes through them', () => {
    const fields = listFields(resume);
    expect(lines(resume).flatMap((l) => l.refs)).toEqual(fields);
    // A section holds the same fields as its lines do.
    for (const s of outlineOf(fields)) expect(s.refs, s.title).toEqual(s.entries.flatMap((e) => e.lines.flatMap((l) => l.refs)));
  });

  it('has a section for each part of the resume, in the colour that part has in the file', () => {
    expect(outlineOf(listFields(resume)).map((s) => [s.title, s.kind])).toEqual([
      ['Contact', 'contact'],
      ['Summary', 'other'],
      ['Experience', 'experience'],
      ['Education', 'education'],
      ['Skills', 'skills'],
      ['CERTIFICATIONS', 'other'],
    ]);
    for (const s of outlineOf(listFields(resume))) for (const r of s.refs) expect(groupKind(r.path), r.label).toBe(s.kind);
  });

  it('gives each contact detail a line with its name in front, and all the links one line', () => {
    expect(section(resume, 'Contact').entries[0].lines.map(said)).toEqual([
      'row: Name = Jordan A. Rivera',
      'row: Headline = Senior Software Engineer',
      'row: Email = jordan.rivera@example.com',
      'row: Phone = (512) 555-0142',
      'row: Location = Austin, TX',
      'row: Links = linkedin.com/in/jordanrivera | github.com/jrivera',
    ]);
  });

  it('says "Link" where there is one', () => {
    const one = parse('Sam Okafor\nsam.okafor@example.com | github.com/sokafor\n\nSKILLS\nSQL, Python');
    const link = lines(one).find((l) => l.key === 'contact.links')!;
    expect([link.label, link.name]).toEqual(['Link', 'Link']);
  });

  it('makes a job three kinds of line: what and where, when, and a line for each bullet', () => {
    const jobs = section(resume, 'Experience').entries;
    expect(jobs).toHaveLength(3);
    expect(jobs[0].lines.map(said)).toEqual([
      'head: Senior Software Engineer | Globex Corporation',
      'meta: Austin, TX | Jan 2021 – Present',
      'text: Led migration of the order pipeline from a monolith to 14 Go services, cutting p99 latency by 38%.',
      'text: Designed the idempotency layer used by every payment endpoint.',
    ]);
    // A second role at the same employer has no place of its own in the file, so its second line is the dates alone.
    expect(jobs[1].lines.map(said).slice(0, 2)).toEqual(['head: Software Engineer | Globex Corporation', 'meta: Jun 2018 – Dec 2020']);
  });

  it('puts a school on one line and everything about the degree on the next', () => {
    expect(section(resume, 'Education').entries[0].lines.map(said)).toEqual([
      'head: University of Texas at Austin',
      'meta: B.S. | Computer Science | Austin, TX | May 2018 | GPA: 3.7/4.0',
      "text: Dean's List, 2015–2018",
    ]);
  });

  it('puts a group of skills on one line, its name first', () => {
    expect(section(resume, 'Skills').entries[0].lines.map(said)).toEqual([
      'list: Languages | Go | Python | TypeScript | SQL',
      'list: Infrastructure | Kubernetes | Terraform | AWS (Lambda, SQS, DynamoDB) | PostgreSQL',
      'list: Practices | Code review | Incident response | Technical writing',
    ]);
  });

  it('keeps the lines of a section it has no shape for, one field to a line', () => {
    expect(section(resume, 'CERTIFICATIONS').entries[0].lines.map(said)).toEqual(['text: AWS Certified Solutions Architect – Associate (2022)']);
    expect(section(resume, 'Summary').entries[0].lines.map((l) => l.shape)).toEqual(['text']);
  });

  it('names each line for its tick', () => {
    const names = lines(resume).map((l) => l.name);
    expect(names).toEqual(
      expect.arrayContaining([
        'Email',
        'Links',
        'Summary 1',
        'Experience 1 · Title and Company',
        'Experience 1 · Location and Dates',
        'Experience 2 · Dates',
        'Experience 1 · Bullet 2',
        'Education 1 · Institution',
        'Education 1 · Degree, Field of study, Location, Dates and GPA',
        'Skills · Languages',
        'CERTIFICATIONS · 1',
      ]),
    );
    expect(new Set(names).size).toBe(names.length);
  });

  it('has nothing to show for a resume with nothing in it', () => {
    expect(outlineOf(listFields(parse('  \n\n ')))).toEqual([]);
  });
});

describe('the tick of a line', () => {
  const resume = parse(basicResume);
  const languages = (r: ParsedResume) => listFields(r).filter((f) => f.group === 'Skills · Languages');
  const set = (r: ParsedResume, refs: FieldRef[], status: FieldRef['field']['status']) => refs.reduce((next, ref) => updateField(next, ref.path, { status }), r);

  it('is empty while nothing on the line is confirmed, and set once everything is', () => {
    expect(tickOf(languages(resume))).toBe('off');
    expect(tickOf(languages(set(resume, languages(resume), 'verified')))).toBe('on');
  });

  it('is neither while only a part is confirmed', () => {
    expect(tickOf(languages(set(resume, languages(resume).slice(0, 2), 'verified')))).toBe('mixed');
  });

  it('leaves out what was removed: the line is done when the rest is confirmed', () => {
    const removed = set(resume, languages(resume).slice(0, 1), 'rejected');
    expect(tickOf(languages(removed))).toBe('off');
    expect(tickOf(languages(set(removed, languages(removed).slice(1), 'verified')))).toBe('on');
  });

  it('has nothing to say when everything on the line was removed, or the line is empty', () => {
    expect(tickOf(languages(set(resume, languages(resume), 'rejected')))).toBe('none');
    expect(tickOf([])).toBe('none');
  });
});
