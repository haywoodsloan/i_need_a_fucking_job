/** Full description for postings whose search result only had a snippet. */
import { smartrecruitersDetail, workdayDetail } from '../../src/jobs/adapters/ats';
import { COMPANIES } from '../../src/jobs/catalog';
import type { AdapterContext } from '../../src/jobs/types';

export async function jobDetail(id: string, ctx: AdapterContext) {
  const [source, ...rest] = id.split(':');
  switch (source) {
    case 'smartrecruiters':
      return smartrecruitersDetail(ctx, rest[0], rest[1]);
    case 'workday': {
      const [tenant, ...path] = rest;
      const c = COMPANIES.find((x) => x.workday?.tenant === tenant);
      if (!c?.workday) throw new Error(`Unknown Workday tenant ${tenant}`);
      return workdayDetail(ctx, c.workday, path.join(':'));
    }
    default:
      throw new Error(`No detail route for ${source}`);
  }
}
