import { LIVE_SESSION_STATUSES, ASSIGNMENT_STATUSES } from './statuses.js';

describe('statuses', () => {
  it('keeps live session lifecycle order (RB-05)', () => {
    expect(LIVE_SESSION_STATUSES).toEqual(['WAITING', 'RUNNING', 'ENDED']);
  });

  it('keeps assignment lifecycle order (RB-12)', () => {
    expect(ASSIGNMENT_STATUSES).toEqual(['OPEN', 'CLOSED']);
  });
});
