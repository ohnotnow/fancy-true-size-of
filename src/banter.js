// The words for a party. Everything is built from who is there and what they brought, so a food
// fight is always about the food on the table.
import { Say } from './facts.js';

// Never the same joke twice running.
const last = new Map();
function pick(name, list) {
  let n = Math.floor(Math.random() * list.length);
  if (n === last.get(name)) n = (n + 1) % list.length;
  last.set(name, n);
  return list[n];
}

// "Call that a doughnut? THIS is a doughnut!" One line for each kind of food, by its picture.
const KINDS = {
  'a doughnut': '🍩', 'a pancake': '🥞', 'a pie': '🥧', 'a sausage': '🌭', 'a biscuit': '🍪', 'a sweet': '🍬',
  'a sandwich': '🥪🥖', 'a wrap': '🌯', 'a cake': '🍰🎂🧁', 'a noodle': '🍜', 'a spud': '🥔', 'a cuppa': '☕🍵🫖🧉',
  'a drink': '🥤', 'a parcel': '🥟', 'a bread ring': '🥯', 'a thing on a stick': '🍢',
  bread: '🫓🍞', rice: '🍚', beans: '🫘', chicken: '🍗', dinner: '🍲', chocolatey: '🍫', cheesy: '🧀', bananas: '🍌',
  nutty: '🥜', coconutty: '🥥', corny: '🌽', fishy: '🐟', spicy: '🌶', sticky: '🍯', flaky: '🥐', wobbly: '🍮', cold: '🍧🍨🍦',
};
export function kindOf(treat) {
  const picture = [...treat.emoji][0];
  return Object.keys(KINDS).find((kind) => [...KINDS[kind]].includes(picture)) ?? null;
}

// Each line is a list of plain words and { treat }, which gets picked out in bold.
const line = (words, treat) => {
  const plain = treat.treat.replace(/[?!]$/, '');
  const name = /(our|the|some|good) \*/.test(words) ? plain.replace(/^The (.)/, (_, letter) => letter.toUpperCase()) : plain;
  return words.split(/(\*)/).map((bit) => (bit === '*' ? { treat: name } : bit)).filter((bit) => bit !== '');
};

export const arrives = (guest, treat) => line(pick('arrives', [
  Say(guest) + ' brought *.',
  Say(guest) + ' never turns up empty-handed. Look: *!',
  'Ding dong! ' + Say(guest) + ' is here, with *.',
]).replace(/(Islands|Territories|Lands) is here/, '$1 are here').replace(/(Islands|Territories|Lands) never turns/, '$1 never turn'), treat);

export const hosts = (host, treat) => line(pick('hosts', [
  'Out came the *!',
  Say(host) + ' got the good * out.',
  Say(host) + ' had some * on the go already.',
]), treat);

export const gatecrashes = (who, treat) => line(pick('gatecrashes', [
  Say(who) + ' smelled food, and in flew the *!',
  Say(who) + ' chucked some * in through the window!',
  Say(who) + ' just happened to be passing. With *.',
  'Somebody told ' + Say(who).replace(/^The /, 'the ') + '. Incoming *!',
]), treat);

export const showsOff = (who, treat) => line(pick('showsOff', ['Then ' + Say(who).replace(/^The /, 'the ') + ' said: want to see our *?', 'And look what else ' + Say(who).replace(/^The /, 'the ') + ' has got: *!'])
  .replace(/(Islands|Territories|Lands) has got/, '$1 have got'), treat);

export const challenge = (who, kind) => [Say(who) + ': "Call that ' + (kind ?? 'a snack') + '? THIS is ' + (kind ?? 'a snack') + '!"'];
export const fight = () => ['FOOD FIGHT!'];

export const draw = () => [pick('draw', [
  'Nobody won. Everybody had seconds.',
  'It was a draw. It is always a draw.',
  'Right. Who is clearing this up?',
  'And that is why we can never have nice things.',
])];
export const again = () => [pick('again', ['Hang on. ROUND TWO!', 'It was NOT a draw!', 'One more! ONE MORE!'])];

// Only one throw, and nobody joined in.
export const sorry = () => pick('sorry', ['...Sorry. It slipped.', '...Just me, then?', '...I thought we were all doing it.', '...That was meant to be a present.']);

// Somebody ate the ammunition.
export const nibbles = (who, treat) => line(pick('nibbles', [
  Say(who) + ' went to throw the *. But it smelled so good...',
  Say(who) + ' picked up the *, took aim, and had a tiny bite.',
]), treat);
export const burp = () => pick('burp', ['BURP!', 'What?', 'Worth it.', 'Pardon me.']);
export const scoffed = () => [pick('scoffed', ['You can\'t have a food fight with no food.', 'And that was the end of the ammunition.', 'Every last crumb.'])];
export const another = () => [pick('another', ['Luckily, there was another one.', 'It\'s all right. There\'s always a spare.', 'Good job somebody made two.'])];

export const ambushed = (who) => [pick('ambushed', [Say(who) + ' had been saving that one.', 'Sorry! ' + Say(who) + ' could not resist.'])];

export const wriggling = () => [pick('wriggling', ['Hang on. Who invited the worm?', 'Psst. Something is wriggling.', 'Don\'t look now...'])];
export const stolen = (treat) => line(pick('stolen', ['STOP THAT WORM! It\'s got the *!', 'And off went the *.', 'Worms love the *. Who knew?']), treat);

export const shared = () => [pick('shared', ['And everybody had some of everything.', 'There was plenty for everyone.', 'Then somebody asked for the recipe.'])];
export const alone = (guest) => [pick('alone', ['Nobody to share it with. More for ' + Say(guest).replace(/^The /, 'the ') + '!', 'A lovely spot for a picnic. A bit damp.'])];
export const hint = () => ['Tap the food and throw it yourself!'];

export const retort = () => pick('retort', ['Oi!', 'Missed!', 'My turn!', 'Ha!', 'Right, that does it!', 'Is that all?', 'Take THAT!', 'In my hair!', 'Rude!']);
export const thanks = () => pick('thanks', ['Yum!', 'Ooh, ta!', 'Lovely!', 'More, please!', 'Mmm!']);
