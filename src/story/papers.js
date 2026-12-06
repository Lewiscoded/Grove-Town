// =============================================================
// papers.js — the text of every slip, notice and note you can
// read. HTML, shown on the paper overlay.
// =============================================================

const tick = (done) => (done ? ' class="done"' : '');

export const SLIP_DAY1 = (f) => `
  <h3>YOUTH WORK ORDER</h3>
  <div class="meta">No. YWO-0333-01 · ISSUED TO: UNIT 333 (DEPENDANT) · DATE: ________</div>
  <ul>
    <li${tick(f.ywo)}>Collect parcels — Youth Work Office (service hatch)</li>
    <li${tick(f.d444)}>Deliver: Unit 444</li>
    <li${tick(f.d777)}>Deliver: Unit 777</li>
    <li${tick(f.posted)}>Post curfew notice — Commissary board</li>
    <li>Return to unit before the siren</li>
  </ul>
  <div class="fine">Youth Work Orders are compulsory for dependants aged 14 and over.
  Completion is recorded. Non-completion is recorded.
  Do not open parcels. Do not discuss the contents of parcels.</div>
  <div class="stamp">RESIDENT SERVICES</div>`;

export const CURFEW_NOTICE = `
  <h3>NOTICE TO ALL RESIDENTS</h3>
  <p>With immediate effect, curfew begins at <b>19:00</b>.</p>
  <p>Night patrols are for your protection. Residents found outside after curfew will be returned to their unit.</p>
  <p>Do not approach the grove fence.</p>
  <p>Do not answer the door after dark.</p>
  <div class="fine">Grove Town is a Facility staff community. Your cooperation is noted.</div>`;

export const WRISTBAND = `
  <h3>A WRISTBAND</h3>
  <p>White plastic, the kind they give you at the Facility clinic. It's been cut, not unclipped.</p>
  <p style="font-size:26px; letter-spacing:4px">444 · TRANSFER</p>
  <p>The date has been left blank.</p>`;

export const BOARD_NOTES = (f) => `
  <h3>YOUR BOARD</h3>
  <ul class="plain">
    <li>— Route 3 bus times: 06:10, 18:10. FACILITY ONLY. Nobody gets on at 18:10.</li>
    <li>— A drawing 444 did of the water tower with both of you on top. You never actually climbed it.</li>
    <li>— Dad's work number. It's just four digits: 0000. It has never rung through.</li>
    ${f.band ? '<li>— The wristband. 444 · TRANSFER.</li>' : ''}
  </ul>`;
