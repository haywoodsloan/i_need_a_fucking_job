# 0023. LinkedIn and Indeed are not read directly

- **Status:** Accepted
- **Date:** 2026-12-01
- **Decided by:** Sloan, on Claude's recommendation

## Context

The settings had a section called "Direct site access", marked experimental, with one tick. Behind it were two
routes that [0003](0003-everything-happens-inside-the-app.md) listed as its fourth way in: the server reading
LinkedIn's job search pages as a visitor who is not signed in, and the server loading Indeed in a browser.

Sloan first asked for the section's description to be explained better. The better explanation had to say three
things that the old text left out:

- **On Sloan's server the tick did nothing.** Each route also needed a setting on the server, and neither was set.
- **Indeed's route was the one [0007](0007-no-bot-check-bypass.md) called out:** it made its browser pass for a
  person's, which the rest of the app refuses to do. Whether to delete it had been an open question for Sloan
  since 0007.
- **Both sites' terms forbid reading by a program.** LinkedIn's route said what it was and stopped when it was
  refused, and it limits by network address. On Sloan's computer that address is the home connection.

Sloan, on reading that: "If the "Direct site access" function doesn't do anything it shouldn't be there. Maybe I
misunderstood, but if it really does nothing get rid of it". Then: "Or build the direct site access feature if it
seems worth it to find more posting, if not then we can skip it".

What could be done:

1. **Keep it and switch LinkedIn's route on.** It worked when it was tried on 2026-11-16: 30 listings a search,
   free, without using the Google for Jobs allowance. How many of those Google for Jobs does not already bring was
   never measured.
2. **Build it out,** Indeed included. Indeed turns away anything that does not pose as a person, so this cannot be
   done within 0007.
3. **Remove the setting and both routes.**

Claude recommended the third: the gain over Google for Jobs is small and unmeasured, half of the feature cannot be
built at all, and LinkedIn is the wrong site to provoke from the home connection of someone who is looking for
work there. Sloan: "Just remove it then".

## Decision

The app does not read LinkedIn's or Indeed's own pages. Their listings reach it through Google for Jobs only.

- The setting, the section in the settings, both routes, the server settings that switched them on
  (`ENABLE_LINKEDIN_GUEST`, `ENABLE_PLAYWRIGHT`, `PLAYWRIGHT_PROXY_URL`) and the two lines about them in
  `/api/health` are gone.
- A page that was saved before still sends the old switch, and a server that was set up before may still have the
  old settings. Both are ignored.
- This takes the fourth route out of 0003. The rest of 0003 stands: every listing is still read inside the app.
- It settles the question 0007 left open: the old Indeed route is deleted, so no code in the repository hides
  that it is automated.
- The application of a job that was found on LinkedIn or Indeed is a different matter, and
  [0009](0009-linkedin-and-indeed-logins-wait.md) still covers it.

## Consequences

- When the month's Google for Jobs requests are used up, LinkedIn's and Indeed's listings stop arriving until the
  next month. The free fallback for LinkedIn is gone with this. More from Google for Jobs costs requests or money
  ([job-sources.md](../job-sources.md#what-a-search-costs)), and both are Sloan's call.
- More postings come from the ways that are allowed: more results for each Google for Jobs search, the free
  USAJOBS key, and more employers' own boards.
- The fetch pipeline has no site with a pace of its own any more. The way to give a site one is still there.
- The code is in the history, in the commit before this record. A reason to look again: Sloan wants LinkedIn's
  route back, knowing its terms. Indeed's does not come back while 0007 stands.

## In the code

- `src/jobs/aggregate.ts` (`planSearch`): the place where the two routes were planned says that they are not.
- `src/jobs/aggregate.test.ts`, `test/integration/search-server.test.ts` and `test/server/detail.test.ts` each have
  a test that fails if a search or a posting id reaches LinkedIn's or Indeed's own pages again, also with the old
  switch sent and the old server settings set.
- `src/ui/SettingsPanel.test.tsx` has a test that fails if the section comes back.
- [job-sources.md](../job-sources.md#routes-in-order-of-preference).
