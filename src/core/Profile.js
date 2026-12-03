// =============================================================
// Profile.js — your worker profile, saved in YOUR browser:
// cash, the gear you own, and how many consumables you carry.
// Each player keeps their own profile; the host tells everyone
// their pay at the end of a shift.
// =============================================================

const KEY = 'shift00.profile.v1';

// Supply locker catalogue.
//   perk       -> bought once, always active
//   consumable -> bought in units, used up during a shift
export const GEAR = {
  battery: { label: 'Heavy-duty battery', desc: 'Your flashlight drains 35% slower.', price: 150, type: 'perk' },
  boots: { label: 'Work boots', desc: 'Sprint 25% longer before you run out of breath.', price: 200, type: 'perk' },
  flare: { label: 'Road flare', desc: 'Press Q to light. It will not come within 6m of the light for 15 seconds.', price: 60, type: 'consumable', max: 3, key: 'Q' },
  noisemaker: { label: 'Noisemaker', desc: 'Press R to throw. It goes to investigate the noise.', price: 40, type: 'consumable', max: 3, key: 'R' },
};

function fresh() {
  return { cash: 0, owned: {}, stock: { flare: 0, noisemaker: 0 }, shifts: 0, earned: 0 };
}

function load() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || 'null');
    return raw ? { ...fresh(), ...raw, stock: { ...fresh().stock, ...(raw.stock || {}) } } : fresh();
  } catch {
    return fresh();
  }
}

const data = load();
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(data)); } catch { /* storage blocked */ } };

export const Profile = {
  get cash() { return data.cash; },
  owns(id) { return !!data.owned[id]; },
  stock(id) { return data.stock[id] || 0; },

  // What you bring into a shift (sent to the host)
  loadout() {
    return { flare: data.stock.flare, noisemaker: data.stock.noisemaker };
  },

  canBuy(id) {
    const g = GEAR[id];
    if (!g || data.cash < g.price) return false;
    if (g.type === 'perk') return !data.owned[id];
    return (data.stock[id] || 0) < g.max;
  },

  buy(id) {
    if (!this.canBuy(id)) return false;
    const g = GEAR[id];
    data.cash -= g.price;
    if (g.type === 'perk') data.owned[id] = true;
    else data.stock[id] = (data.stock[id] || 0) + 1;
    save();
    return true;
  },

  // Used one in a shift
  use(id) {
    if (data.stock[id] > 0) { data.stock[id]--; save(); }
  },

  // End of shift
  addPay(amount) {
    data.cash += amount;
    data.earned += amount;
    data.shifts += 1;
    save();
  },
};
