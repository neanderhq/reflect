import { execFileSync } from 'node:child_process';
import test from 'node:test';
import { galleryClock, galleryClockArgs } from '../scripts/gallery-clock';

test('gallery subprocess keeps both closeout participants ready before the release date on the host', () => {
  const earlier = Date.parse('2026-12-01T12:00:00Z');
  const earlierClock = `Date.now = () => ${earlier};`;
  execFileSync(process.execPath, [
    '--import', 'tsx', '--import', `data:text/javascript,${encodeURIComponent(earlierClock)}`,
    ...galleryClockArgs,
    '--eval', `
      const assert = require('node:assert/strict');
      const { closeoutRows } = require('./server/closeout.ts');
      const { syntheticState } = require('./server/synthetic.ts');
      const state = syntheticState('fictional', ${galleryClock.getTime()});
      const cycle = state.cycles.find(({ id }) => id === 'spring-history');
      const participants = ['blair', 'casey'];
      for (const subjectId of participants) {
        state.summaries.push({ id: subjectId, cycleId: cycle.id, subjectId, revision: 1 });
      }
      const rowsAt = (now) => closeoutRows(state, cycle, now)
        .filter(({ subjectId }) => participants.includes(subjectId));
      assert.deepEqual(rowsAt(${earlier}).map(({ reason }) => reason), ['not_due', 'not_due']);
      assert.deepEqual(rowsAt(Date.now()).map(({ status }) => status), ['ready', 'ready']);
      assert.equal(new Date().getTime(), ${galleryClock.getTime()});
    `,
  ], { stdio: 'inherit' });
});
