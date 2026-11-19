import { COASTLINE_CAP_MESSAGE, CoastlineCapNotice } from './coastline-cap-notice';

// The once-per-project report of the coastline fallback (D3b, AC7).

describe('CoastlineCapNotice', () => {
  const sent: string[] = [];
  let notice: CoastlineCapNotice;

  beforeEach(() => {
    sent.length = 0;
    notice = new CoastlineCapNotice((message: string) => {
      sent.push(message);
    });
  });

  it('reports the message on the first capped note', () => {
    notice.note(true);
    expect(sent).toEqual([COASTLINE_CAP_MESSAGE]);
  });

  it('does not report again on later capped notes', () => {
    notice.note(true);
    notice.note(true);
    notice.note(false);
    notice.note(true);
    expect(sent).toHaveLength(1);
  });

  it('does not report for a note at or under the cap', () => {
    notice.note(false);
    notice.note(false);
    expect(sent).toEqual([]);
  });

  it('reports on the first capped note after an uncapped one', () => {
    notice.note(false);
    notice.note(true);
    expect(sent).toHaveLength(1);
  });

  it('reports again on the first capped note after reset', () => {
    notice.note(true);
    notice.reset();
    notice.note(false);
    expect(sent).toHaveLength(1);
    notice.note(true);
    notice.note(true);
    expect(sent).toEqual([COASTLINE_CAP_MESSAGE, COASTLINE_CAP_MESSAGE]);
  });
});
