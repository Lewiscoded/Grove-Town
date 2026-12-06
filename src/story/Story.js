// =============================================================
// Story.js — Grove Town's script. Each chapter sets the time of
// day, where you wake up, what you can use and your objectives.
//
//   day1     Monday. Your first Youth Work Order.
//   evening1 The siren.
//   night1   444 on the walkie. Out the window, to the grove fence.
//   end1     (end of the slice — Day 2 is next)
//
// Lore rule: things are shown, never explained.
// =============================================================

import { SLIP_DAY1, CURFEW_NOTICE, BOARD_NOTES, WRISTBAND } from './papers.js';

const wait = (s) => new Promise((r) => setTimeout(r, s * 1000));
export const CHAPTER_LABELS = { day1: 'Day 1 — Monday', evening1: 'Monday evening', night1: 'Night 1', end1: 'Day 2 (coming soon)' };

export class Story {
  constructor(game) {
    this.game = game;
    this.flags = {};
    this.caught = 0;
  }

  get ui() { return this.game.ui; }
  get world() { return this.game.world; }
  get town() { return this.game.world.town; }
  get home() { return this.game.world.town.home; }
  get audio() { return this.game.audio; }

  async start(chapter) {
    this.chapter = chapter;
    this.busy = false;
    this.game.save(chapter);
    const g = this.game;
    g.setInteractables([]);
    this.ui.clearSubs();
    this.town.wristband.visible = false;
    if (chapter === 'day1') return this.day1();
    if (chapter === 'evening1') return this.evening1();
    if (chapter === 'night1') return this.night1();
    if (chapter === 'end1') return this.end1();
  }

  // Runs a scripted beat, freezing the player while it plays if asked.
  async beat(fn, { freeze = false } = {}) {
    if (this.busy) return;
    this.busy = true;
    if (freeze) this.game.player.frozen = true;
    try { await fn(); } finally {
      this.busy = false;
      this.game.player.frozen = false;
    }
  }

  // Interactables that exist in every chapter
  common() {
    const h = this.home, t = this.town;
    return [
      { id: 'board', at: h.points.clueWall, label: 'Look at your board', use: () => this.paper(BOARD_NOTES(this.flags), 'note') },
      { id: 'lot', at: t.points.emptyLot, r: 4, label: 'The empty lot', use: () => this.think('Nobody has ever lived on this lot. Nobody says why.') },
      { id: 'fgate', at: t.points.facilityGate, r: 3, label: 'The Facility gate', use: () => this.think('Dad goes through here every morning. You have never seen past the second fence.') },
      { id: 'tv', at: h.points.tv, r: 1.6, label: 'TV', when: () => this.world.time === 'evening', use: () => this.think('Static. Then a card: RESIDENT SERVICES — PLEASE STAND BY.') },
    ];
  }

  think(text) { return this.beat(() => this.ui.say([['thought', text]])); }
  paper(html, kind = '') {
    this.audio.paper();
    return this.beat(() => this.ui.showPaper(html, kind), { freeze: true });
  }

  // =================== DAY 1 ===================
  async day1() {
    const g = this.game, h = this.home, t = this.town, f = this.flags;
    Object.assign(f, { slip: false, parcels: 0, d444: false, d777: false, notice: false, posted: false, ywo: false });
    this.world.setTime('day');
    this.world.setNpc('mum', true, h.points.kitchenTable, Math.PI / 2);
    this.world.setNpc('officer', true);
    this.world.setNpc('halloway', true);
    h.setDoor(false);
    g.teleport(...h.points.bedroomSpawn, Math.PI);
    g.setClock('MON 07:40');
    this.updateDay1();

    const doorOutside = (num) => t.points[`door${num}`];
    g.setInteractables([
      ...this.common(),
      { id: 'slip', at: h.points.desk, label: 'Read the slip', use: async () => {
        await this.paper(SLIP_DAY1(f));
        if (!f.slip) {
          f.slip = true;
          this.updateDay1();
          this.ui.say([['mum', 'Wrap up warm. And be home before the siren.']]);
        }
      } },
      { id: 'mum', at: h.points.kitchenTable, r: 1.8, label: 'Talk to Mum', use: () => this.beat(() => this.ui.say(f.slip
        ? [['mum', 'Go on, then. They notice when it\'s late.'], ['you', 'Did Dad say anything before he left?'], ['mum', 'He said he\'d be back Friday.']]
        : [['mum', 'Slip\'s on your desk, love. Read it before you go.']])) },
      { id: 'door', at: h.points.doorInside, r: 1.6, label: () => (h.doorOpen ? 'Close door' : 'Open door'), use: () => this.toggleDoor() },
      { id: 'halloway', at: t.houses['111'].W(6.2, 1.6), r: 2, label: 'Talk to Mrs. Halloway', use: () => this.beat(() => this.ui.say(f.metHalloway
        ? [['halloway', 'Go on, love. Mind the ice.']]
        : [['halloway', 'Morning, three-three-three.'], ['halloway', 'Your father on the outer run again? They always send the good ones first.'], ['halloway', 'There are new notices up. Read them. Don\'t keep them.']])
        .then(() => { f.metHalloway = true; })) },
      { id: 'hatch', at: t.points.hatch, r: 2, label: 'Youth Work Office', use: () => this.beat(async () => {
        if (f.ywo) return this.ui.say([['officer', 'You have your order. Go.']]);
        if (!f.slip) return this.ui.say([['officer', 'Slip?'], ['thought', 'You left it on your desk.']]);
        await this.ui.say([['officer', 'Unit?'], ['you', 'Three-three-three.'], ['officer', 'Two parcels. Four-four-four and seven-seven-seven. Into the resident\'s hands. Don\'t open them.'], ['officer', 'And this. Commissary board. Pin it straight.']]);
        f.ywo = true; f.parcels = 2; f.notice = true;
        this.audio.paper();
        this.updateDay1();
      }) },
      { id: 'd444', at: doorOutside('444'), r: 1.8, label: () => (f.parcels && !f.d444 ? 'Knock — deliver parcel' : 'Unit 444'), when: () => true, use: () => this.beat(async () => {
        if (!f.ywo || f.d444) return this.ui.say([['thought', f.d444 ? 'Their curtains are shut now.' : 'Not yet. Get the parcels first.']]);
        this.audio.knock();
        await wait(1.4);
        this.audio.door(true);
        await this.ui.say([['friend', 'Oh — it\'s you. Hey.'], ['friend', 'Mum says I can\'t come out today. We\'ve got a "transfer interview". Whatever that is.'], ['friend', 'Walkie\'s on tonight. Keep yours on.']]);
        this.audio.door(false);
        f.d444 = true; f.parcels--;
        this.updateDay1();
      }, { freeze: true }) },
      { id: 'd777', at: doorOutside('777'), r: 1.8, label: () => (f.parcels && !f.d777 ? 'Knock — deliver parcel' : 'Unit 777'), use: () => this.beat(async () => {
        if (!f.ywo || f.d777) return this.ui.say([['thought', f.d777 ? 'The parcel is gone from the step.' : 'Not yet. Get the parcels first.']]);
        this.audio.knock();
        await wait(3.2);
        await this.ui.say([['thought', 'Nobody comes.']]);
        this.audio.knock();
        await wait(2.0);
        await this.ui.say([['voice', 'Leave it on the step.', 2.8], ['voice', 'Not on the mat. On the step.', 3.2]]);
        f.d777 = true; f.parcels--;
        this.updateDay1();
      }, { freeze: true }) },
      { id: 'notice', at: t.points.noticeBoard, r: 2, label: () => (f.notice && !f.posted ? 'Pin the curfew notice' : 'Notice board'), use: async () => {
        if (f.notice && !f.posted) {
          f.posted = true;
          this.game.pinNotice();
          this.updateDay1();
        }
        await this.paper(CURFEW_NOTICE, 'notice');
      } },
      { id: 'enter', at: h.points.doorOutside, r: 1.8, label: () => (this.day1Done() ? 'Go inside' : 'Home'), use: async () => {
        if (!this.day1Done()) {
          if (!h.doorOpen) this.toggleDoor();
          return;
        }
        await this.beat(async () => {
          await this.ui.fade(true);
          this.start('evening1');
        }, { freeze: true });
      } },
    ]);

    await this.ui.card('GROVE TOWN', 'DAY 1', 'MONDAY');
    await wait(0.8);
    this.ui.say([['mum', 'You up? Your dad\'s gone out on the outer run. Back Friday, he says.'], ['mum', 'Your slip came. It\'s on your desk.']]);
    this.ui.hint('WASD move · mouse look · E use · F torch · C crouch', 7);
  }

  day1Done() { const f = this.flags; return f.d444 && f.d777 && f.posted; }

  updateDay1() {
    const f = this.flags, g = this.game;
    if (!f.slip) {
      g.setObjectives('MONDAY', [{ text: 'Read the slip on your desk' }]);
    } else {
      g.setObjectives('YOUTH WORK ORDER 0333-01', [
        { text: 'Collect parcels — Youth Work Office', done: f.ywo },
        { text: 'Deliver to Unit 444', done: f.d444 },
        { text: 'Deliver to Unit 777', done: f.d777 },
        { text: 'Pin the notice — Commissary board', done: f.posted },
        { text: 'Go home before the siren', done: false },
      ]);
    }
    const items = [];
    if (f.parcels) items.push(`PARCEL ×${f.parcels}`);
    if (f.notice && !f.posted) items.push('CURFEW NOTICE');
    g.setItems(items);
  }

  toggleDoor() {
    const h = this.home;
    if (this.world.time === 'night') {
      this.audio.door(false);
      return this.think('Locked. From the outside.');
    }
    h.setDoor(!h.doorOpen);
    this.audio.door(h.doorOpen);
  }

  // =================== EVENING 1 ===================
  async evening1() {
    const g = this.game, h = this.home, f = this.flags;
    this.world.setTime('evening');
    h.setDoor(false);
    this.world.setNpc('mum', true, h.points.kitchenTable, Math.PI / 2);
    this.world.setNpc('officer', false);
    this.world.setNpc('halloway', false);
    g.teleport(...h.points.doorInside, Math.PI / 2);
    g.setClock('MON 18:52');
    g.setItems([]);
    f.talkedEvening = false;
    g.setObjectives('MONDAY EVENING', [{ text: 'Talk to Mum' }]);

    g.setInteractables([
      ...this.common(),
      { id: 'door', at: h.points.doorInside, r: 1.6, label: 'Front door', use: () => this.think(f.talkedEvening ? 'Mum locked it. She never locks it.' : 'It\'s nearly curfew.') },
      { id: 'mum', at: h.points.kitchenTable, r: 1.8, label: 'Talk to Mum', use: () => this.beat(async () => {
        if (f.talkedEvening) return this.ui.say([['mum', 'Bed. Go on.']]);
        await this.ui.say([['mum', 'Did you do all of it?'], ['you', 'Yeah.'], ['mum', 'Good. They check, you know.'], ['mum', 'Four-four-four came up today.'], ['you', 'Came up?'], ['mum', 'For transfer. It\'s a good thing.'], ['mum', 'Probably.', 2.4]]);
        await wait(0.6);
        this.audio.siren(10);
        await this.ui.say([['pa', 'Curfew is now in effect. All residents indoors. Thank you for your cooperation.', 5]]);
        await this.ui.say([['mum', 'Bed. Go on.']]);
        this.audio.door(false);
        f.talkedEvening = true;
        g.setObjectives('MONDAY EVENING', [{ text: 'Talk to Mum', done: true }, { text: 'Go to bed' }]);
      }, { freeze: true }) },
      { id: 'bed', at: h.points.bed, r: 1.8, label: 'Go to bed', when: () => f.talkedEvening, use: () => this.beat(async () => {
        await this.ui.fade(true);
        this.start('night1');
      }, { freeze: true }) },
    ]);
    await this.ui.card('MONDAY', '18:52', '', 2.4);
    await this.ui.fade(false);
  }

  // =================== NIGHT 1 ===================
  async night1() {
    const g = this.game, h = this.home, t = this.town, f = this.flags;
    this.world.setTime('night');
    h.setDoor(false);
    this.world.setNpc('mum', false);
    this.world.setNpc('officer', false);
    this.world.setNpc('halloway', false);
    f.outside = false; f.atGate = false; f.band = f.band || false; f.voice = false;
    g.teleport(...h.points.bedroomSpawn, Math.PI);
    g.setClock('MON 23:47');
    g.setItems(f.band ? ['WRISTBAND'] : []);
    this.updateNight1();

    g.setInteractables([
      ...this.common(),
      { id: 'door', at: h.points.doorInside, r: 1.6, label: 'Front door', use: () => this.toggleDoor() },
      { id: 'winOut', at: h.points.windowInside, r: 1.4, label: 'Climb out the window', use: () => this.beat(async () => {
        await this.ui.fade(true);
        g.teleport(...h.points.windowOutside, Math.PI);
        f.outside = true;
        this.updateNight1();
        await this.ui.fade(false);
        if (!f.toldCrouch) { f.toldCrouch = true; this.ui.hint('Stay out of the torches. C to crouch. Streetlights make you easier to see.', 7); }
      }, { freeze: true }) },
      { id: 'winIn', at: h.points.windowOutside, r: 1.6, label: 'Climb back in', use: () => this.beat(async () => {
        await this.ui.fade(true);
        g.teleport(...h.points.windowInside, 0);
        f.outside = false;
        this.updateNight1();
        await this.ui.fade(false);
      }, { freeze: true }) },
      { id: 'band', at: t.points.groveGate, r: 2.2, label: 'Take the wristband', when: () => f.atGate && !f.band, use: () => this.beat(async () => {
        f.band = true;
        t.wristband.visible = false;
        g.setItems(['WRISTBAND']);
        this.audio.paper();
        await this.ui.showPaper(WRISTBAND);
        await wait(0.8);
        this.audio.walkie();
        await this.ui.say([['wrong', '...go home, three.', 3.2]]);
        this.audio.walkie();
        this.game.renderer.flash = 0.25;
        this.updateNight1();
      }) },
      { id: 'gate', at: t.points.groveGate, r: 2.2, label: 'The grove gate', when: () => f.band, use: () => this.think('Chained. The trees on the other side have no snow on them.') },
      { id: 'bed', at: h.points.bed, r: 1.8, label: () => (f.band ? 'Go to sleep' : 'Bed'), use: () => {
        if (!f.band) return this.think('444 is waiting.');
        return this.beat(async () => {
          await this.ui.fade(true);
          this.start('end1');
        }, { freeze: true });
      } },
    ]);

    await this.ui.card('NIGHT 1', '23:47', '', 2.4);
    await this.ui.fade(false);
    await wait(1.5);
    this.audio.walkie();
    await this.ui.say([['walkie', 'Three. You up?', 2.6], ['walkie', 'Three.', 1.8]]);
    await this.ui.say([['walkie', 'Grove fence. By the gate. I need to show you something before tomorrow.'], ['walkie', 'Use your window. Front door\'s locked at night anyway. All of them are.']]);
    this.audio.walkie();
  }

  updateNight1() {
    const f = this.flags;
    const list = [
      { text: 'Climb out your window', done: f.outside || f.atGate },
      { text: 'Meet 444 at the grove gate', done: f.atGate },
    ];
    if (f.atGate) list.push({ text: 'Take what\'s tied to the gate', done: f.band });
    if (f.band) list.push({ text: 'Get back in through your window', done: !f.outside }, { text: 'Go to sleep' });
    list.push({ text: 'Don\'t get seen by the patrol', done: false });
    this.game.setObjectives('NIGHT 1', list);
  }

  // Called by the game every frame (location triggers)
  update() {
    if (this.busy) return;
    const f = this.flags, p = this.game.player.pos;
    // Day 1: walking back inside with everything done ends the day
    if (this.chapter === 'day1' && this.day1Done() && this.world.isIndoors(p.x, p.z) && p.x < this.home.points.doorInside[0] - 0.5) {
      this.beat(async () => { await this.ui.fade(true); this.start('evening1'); }, { freeze: true });
      return;
    }
    if (this.chapter !== 'night1') return;
    const [gx, gz] = this.town.points.groveGate;
    if (!f.atGate && Math.hypot(p.x - gx, p.z - gz) < 5) {
      f.atGate = true;
      this.town.wristband.visible = true;
      this.updateNight1();
      this.beat(async () => {
        await this.ui.say([['thought', '444 isn\'t here.']]);
        this.audio.walkie();
        await this.ui.say([['walkie', '(static)', 2.4]]);
        this.audio.walkie();
        await this.ui.say([['thought', 'Something is tied to the gate.']]);
      });
    }
  }

  // The patrol got you: walked home, back in your room.
  async onCaught() {
    if (this.handlingCaught) return;
    this.handlingCaught = true;
    this.caught++;
    this.busy = true;
    this.game.player.frozen = true;
    this.audio.shout();
    await this.ui.say([['patrol', 'Curfew. Home. Now.', 2]]);
    await this.ui.fade(true);
    this.world.patrols.forEach((p) => p.reset());
    this.game.teleport(...this.home.points.bedroomSpawn, Math.PI);
    this.flags.outside = false;
    this.updateNight1();
    await wait(0.6);
    await this.ui.fade(false);
    this.busy = false;
    this.handlingCaught = false;
    this.game.player.frozen = false;
    await this.ui.say([['patrol', 'This is recorded, three-three-three.', 3]]);
  }

  // =================== END OF THE SLICE ===================
  async end1() {
    this.game.setObjectives('', []);
    this.game.setItems([]);
    const times = this.caught ? `Times returned to your unit: ${this.caught}. This is recorded.` : 'You were not seen.';
    await this.ui.card('TUESDAY', 'DAY 2', `Unit 444 is empty.\n\n${times}\n\nTo be continued.`, 7);
    this.game.toTitle();
  }
}
