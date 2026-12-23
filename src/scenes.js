// What happens at the party once everyone has put their food on the table. Mostly it isn't a food
// fight, so that when there is one it's a surprise.
//
// Each scene is a little script. `then(wait, act)` does something that many seconds after the last
// thing. To see one on purpose, type app.party.next = 'thief' in the browser console and drop something.
import * as banter from './banter.js';

const random = (from, to) => from + Math.random() * (to - from);
const pick = (list) => list[Math.floor(Math.random() * list.length)];

export const SCENES = {
  // A proper one. How long it goes on, when one hits the glass and whether it's really over all vary.
  fight({ party, then, beat, a, b, challenge }) {
    const brawl = (throws, splat) => {
      party.fighting = { a, b, left: throws, thrown: 0, wait: 0, splat };
      party.sounds.whoosh();
    };
    const lasts = (throws) => 1.5 + 0.135 * throws;
    const throws = Math.round(random(8, 26));
    then(beat, () => { party.tell(challenge); party.throwFood(b, a); });
    then(0.95, () => { party.tell(banter.fight(), true); brawl(throws, Math.random() < 0.75 ? Math.floor(random(2, throws)) : null); });
    then(lasts(throws), () => party.tell(banter.draw()));
    if (Math.random() < 0.35) {
      then(random(1.3, 2.2), () => { party.tell(banter.again(), true); brawl(9, 3); });
      then(lasts(9), () => party.tell(banter.draw()));
    }
  },

  // One throw. Nobody joins in.
  awkward({ party, then, beat, a, b, challenge }) {
    then(beat, () => { party.tell(challenge); party.throwFood(b, a, { hush: true }); });
    then(1.3, () => { party.tell([]); party.sounds.crickets(); });
    then(1.9, () => party.say(b, banter.sorry(), 2600));
  },

  // Somebody eats the ammunition.
  scoff({ party, then, beat, edible }) {
    const item = pick(edible);
    then(beat, () => party.tell(banter.nibbles(item.country, item.treat)));
    for (let i = 0; i < party.mouthfuls; i++) then(i ? 0.42 : 1.2, () => party.bite(item));
    then(0.5, () => { party.sounds.burp(); party.say(item, banter.burp(), 1800); party.tell(banter.scoffed()); });
    then(2.2, () => { party.tell(banter.another()); party.restock(item); });
  },

  // All very friendly. And then...
  ambush({ party, then, beat, edible, everyone }) {
    const sneak = pick(edible);
    then(beat, () => { party.tell(banter.shared()); party.throwFood(everyone[1], everyone[0], { gently: true }); });
    then(1.7, () => party.tell([]));
    then(random(0.9, 2.8), () => party.throwAtYou(sneak));
    then(0.5, () => party.tell(['SPLAT!'], true));
    then(1.4, () => party.tell(banter.ambushed(sneak.country)));
  },

  // A worm has had its eye on the food.
  thief({ party, then, beat, edible }) {
    const item = pick(edible);
    then(beat, () => { party.tell(banter.wriggling()); party.steal(item); });
    then(2.3, () => party.tell(banter.stolen(item.treat)));
    then(2.6, () => { party.tell(banter.another()); party.restock(item); });
  },

  // They swap, and everybody says yum. If nothing nice ever happened, nothing else would be a surprise.
  swap({ party, then, beat, everyone }) {
    then(beat, () => { party.tell(banter.shared()); party.throwFood(everyone[1], everyone[0], { gently: true }); });
    then(0.9, () => party.throwFood(everyone[0], everyone[1], { gently: true }));
  },
};

// Which scenes would work with these people and this food? `rivals` can throw things
// at each other. `truce` means that two of the people here are on the list of who we don't joke about,
// so there's no ambush, and nobody takes aim at nobody in particular.
export function possible({ edible, everyone, rivals, truce, calm }) {
  if (everyone.length < 2) return [];
  return [
    ...(rivals && !calm ? ['fight', 'awkward'] : []),
    ...(edible.length && !truce ? ['scoff'] : []),
    ...(edible.length && !truce && !calm ? ['ambush'] : []),
    ...(edible.length && !calm ? ['thief'] : []),
    'swap',
  ];
}

// Never the same thing twice running, unless there's no choice or it's the famous rivals, who always kick off. Tossing a coin
// whenever the last one wasn't a fight makes it about one in three.
export function choose(able, { famous = false, last = null } = {}) {
  const fight = able.includes('fight');
  if (fight && (famous || (last !== 'fight' && Math.random() < 0.5))) return 'fight';
  return pick(able.filter((scene) => scene !== 'fight' && scene !== last)) ?? able[0] ?? null;
}
