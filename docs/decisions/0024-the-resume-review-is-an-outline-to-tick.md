# 0024. The resume review is an outline to tick, not a row for each field

- **Status:** Accepted
- **Date:** 2026-12-03
- **Decided by:** Sloan (too bulky and not clear) and Claude (the layout that replaces it, picked while Sloan was away)

## Context

The review screen showed what was read from a resume as a table. Every field had a row: a name in front ("Bullet
1", "Link 2", and for a skill just "3"), the words, and three buttons behind them to confirm, remove and edit.
The fields of a job stood under a heading that said "Experience 1". Above the two panes ran a bar with the name of
the file, a progress bar, three pieces of status and four buttons, which wrapped onto a second line.

A one-page resume is about fifty fields. As rows that was a list close to five screens long on a desktop and
nineteen on a phone, with a hundred and fifty buttons in it, and a job in it did not look like a job.

Sloan, on 2026-12-03: "The way the resume upload shows all the data it parses is way too bulky and not clear,
refine this".

What could replace it:

1. **The same table, tighter:** smaller rows, and buttons that show only on the row under the pointer. About a
   third shorter. Still a row for each skill, and a job is still eight rows with a number for a heading.
2. **A form shaped like the model:** a box with its name over it for each field, two to a row. Which slot holds
   what is plain. It is heavier than the table, and reads as a form to fill in when there is nothing to fill in.
3. **An outline that reads like the resume,** with a tick for each line.

## Decision

Option 3.

- **What was read is laid out the way a resume is.** There is a section for each part of it. A job is its title
  and employer on one line, where and when on the next, and then a line for each bullet. A school is laid out the
  same way. A group of skills is one line, and so are the links. A contact detail keeps its name in front. What
  stands between two fields on a line (the word "at", a dot) is the page's and belongs to no field.
- **Every line has a tick in front, and the ticks stand in one column.** A tick confirms everything on its line
  that is still to review. Taken out, it takes the confirmations back. A section has a tick for all of its lines.
  What was removed stays removed either way. The ticks are the only controls inside the outline.
- **A field is chosen by pressing its words, and what can be done with it stands in one place:** a bar under the
  outline that names the chosen field, says how it stands, and has Confirm, Remove and Edit, each with its key.
- **The page marks only what needs a look.** A field gets a mark where the parser was guessing which slot the
  words belong in, and no mark where it was sure. One sentence over the outline says what a tick means.
- **There is no bar over the panes.** The name of the file, the switch between page and text, Replace and Remove
  are at the head of the file's pane. The count, the progress, "Next to review" and "Export confirmed" are at the
  head of the outline. How much of the text was captured, and whether every field matches it, is a line under the
  file.

The model is as it was: the fields, their order, what a confirmation is, the keys, and that only confirmed fields
leave through `toApplicationProfile` ([0001](0001-applications-use-the-users-own-words.md)).

## Consequences

- The same resume takes less than two screens where it took five, and a job reads as a job.
- This follows [0018](0018-search-options-are-fields-and-lists-not-pills.md) onto the one page it left alone. The
  last pills in the app are gone, and so is their style. Page or Text is one switch with two sides.
- The name of a slot is no longer in front of every field. It shows when a field is pointed at, and in the bar
  when a field is chosen. So a title and an employer that were read the wrong way round are caught by how the line
  reads ("Globex Corporation at Senior Software Engineer") and not by a name next to each.
- Confirming, which is done most, is one press for a line or a section. Removing or correcting one field is two:
  the field, then the button under the outline.
- A tick on a line with several fields confirms them together. A single one of them is confirmed from the bar or
  with V. A line confirmed in part shows a tick that is neither set nor empty, and a small mark behind each part
  that is confirmed.
- A new kind of field needs a place in the outline. One that has none gets a line of its own, so nothing that was
  read can go missing from the page.
- A reason to look again: Sloan misses the name in front of each field, or a resume has sections so long that they
  should fold away.

## In the code

- `src/ui/resumeOutline.ts`: which fields stand together on a line (`outlineOf`), and what a tick shows
  (`tickOf`). `src/ui/ResumePage.tsx` draws it, and the styles are under "resume" in `src/ui/styles.css`.
- `src/ui/resumeOutline.test.ts` checks that the outline keeps every field once and in the order the keyboard
  goes through them. `src/ui/ResumePage.test.tsx` checks the ticks, the bar and the keys.
- `test/e2e/app.e2e.ts` checks under the real stylesheet that a job's title and employer share a line, that the
  ticks stand in one column, and that a short resume is in view whole.
