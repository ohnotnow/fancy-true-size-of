// The little factoid you get when a country lands. Keep them short, true and a bit silly.
const FRACTIONS = [
  [3 / 4, 'three quarters'], [2 / 3, 'two thirds'], [1 / 2, 'half'], [1 / 3, 'a third'], [1 / 4, 'a quarter'],
  [1 / 5, 'a fifth'], [1 / 6, 'a sixth'], [1 / 7, 'a seventh'], [1 / 8, 'an eighth'], [1 / 9, 'a ninth'], [1 / 10, 'a tenth'],
];
const fraction = (r) => FRACTIONS.reduce((best, f) => (Math.abs(Math.log(f[0] / r)) < Math.abs(Math.log(best[0] / r)) ? f : best))[1];

function count(n) {
  if (n < 9.95) return String(Math.round(n * 10) / 10);
  const zeros = 10 ** Math.max(0, Math.floor(Math.log10(n)) - 1);
  return (Math.round(n / zeros) * zeros).toLocaleString('en-GB');
}

const NEEDS_THE = /^(United |Isle |Central African|Federated|Caribbean )|(Islands|Territory|Territories|Lands|Republic|Netherlands|Philippines|Maldives|Comoros|Seychelles|of the Congo|Glacier)$/;
const PLURAL = /(Islands|Territories|Lands)$/;

// The name as you'd say it in the middle of a sentence, or at the start of one.
export const say = ({ name }) => (NEEDS_THE.test(name) && !/^(South Georgia|Heard Island)/.test(name) ? 'the ' + name : name.replace(/^The /, 'the '));
export const Say = (country) => say(country).replace(/^the /, 'The ');

function size(r, one, other) {
  const is = PLURAL.test(one.name) ? 'are' : 'is';
  if (r < 0.095) return 'would fit inside ' + say(other) + ' ' + count(1 / r) + ' times';
  if (r < 0.8) return is + ' ' + fraction(r) + ' the size of ' + say(other);
  if (r < 0.93) return is + ' a bit smaller than ' + say(other);
  if (r < 1.08) return is + ' about the same size as ' + say(other);
  if (r < 1.25) return is + ' a bit bigger than ' + say(other);
  return is + ' ' + count(r) + ' times the size of ' + say(other);
}

function people(q, only) {
  if (q < 0.095) return only + 'one person for every ' + count(1 / q) + ' there';
  if (q < 0.8) return only + (fraction(q) === 'half' ? 'half' : fraction(q) + ' of') + ' the people';
  if (q < 0.93) return 'slightly fewer people';
  if (q < 1.08) return 'about as many people';
  if (q < 1.25) return 'slightly more people';
  return count(q) + ' times the people';
}

export function compare(one, other) {
  const r = one.area / other.area;
  const start = Say(one) + ' ' + size(r, one, other);
  if (!one.people) return start + ', and nobody lives there at all!';
  if (!other.people) return start + ', where nobody lives at all!';
  const q = one.people / other.people;
  // It's a surprise when the small one is the crowded one, or the other way round.
  const surprise = (r < 0.93 && q > 1.08) || (r > 1.08 && q < 0.93);
  const has = PLURAL.test(one.name) ? 'have ' : 'has ';
  return start + (surprise ? ', but ' : ', and ') + has + people(q, surprise ? 'only ' : '') + (surprise ? '!' : '.');
}

const FAIR = 1.25; // the flat map can be this far out before we make a fuss

// What the flat map claims, and then the truth. `stretch` is how many times more it exaggerates
// one than the other. When it's near enough right, there's no fib to pop.
export function flatMap(one, other, stretch) {
  if (!Number.isFinite(stretch) || !stretch) return null; // Antarctica, which goes on for ever
  const fair = stretch < FAIR && stretch > 1 / FAIR;
  if (!other) return fair ? null : { claim: 'The flat map says ' + say(one) + is(one, ' is', ' are') + ' this big.', truth: "That's " + count(stretch) + ' times too big!' };
  const r = one.area / other.area;
  const [claimed, real] = [size(r * stretch, one, other), size(r, one, other)];
  if (fair || claimed === real) return { fair: true, claim: Say(one) + ' ' + real + '.', truth: 'Fair enough, the flat map got this one about right.' };
  return { claim: 'The flat map says ' + say(one) + ' ' + claimed + '.', truth: really(r, one, r * stretch) };
}

function really(r, one, claimed) {
  if (r < 0.095) return is(one, 'It', 'They') + ' would really fit inside ' + count(1 / r) + ' times!';
  const start = is(one, "It's really ", "They're really ");
  if (r < 0.8) return start + fraction(r) + (claimed >= 0.095 && claimed < 0.8 ? '!' : ' the size!');
  if (r < 0.93) return start + 'a bit smaller!';
  if (r < 1.08) return start + 'about the same size!';
  if (r < 1.25) return start + 'a bit bigger!';
  return start + (count(r) === '2' ? 'twice' : count(r) + ' times') + ' the size!';
}

// For two countries with a real war or occupation between them: how big they are, and no more.
export function plainly(one, other) {
  const [big, small] = one.area > other.area ? [one, other] : [other, one];
  const r = big.area / small.area;
  if (r < 1.08) return Say(one) + ' and ' + say(other) + ' are about the same size.';
  return Say(big) + ' ' + (PLURAL.test(big.name) ? 'are' : 'is') + (r < 1.25 ? ' a bit bigger than ' : ' ' + count(r) + ' times the size of ') + say(small) + '.';
}

export function splash(country, stretch) {
  if (stretch === Infinity) return 'Splash! ' + Say(country) + ' gets so stretched on flat maps that they often just chop the bottom off.';
  if (stretch < 1.15) return 'Splash! ' + Say(country) + ' ' + (PLURAL.test(country.name) ? 'are' : 'is') + ' one of the few places flat maps get about right.';
  return 'Splash! Flat maps make ' + say(country) + ' look ' + count(stretch) + ' times too big.';
}

const is = (country, one, many) => (PLURAL.test(country.name) ? many : one);

// What just happened, in a few words.
export function title(guest, { host, hole, home, quiet }) {
  if (quiet) return Say(guest) + ' next to ' + say(host) + ', to scale';
  if (host) return Say(guest) + is(guest, ' drops', ' drop') + ' in on ' + say(host);
  if (home) return Say(guest) + is(guest, ' comes', ' come') + ' home';
  if (hole) return Say(guest) + is(guest, ' finds', ' find') + ' a hole to sit in';
  return Say(guest) + is(guest, ' goes', ' go') + ' for a paddle';
}

export const home = (country) => Say(country) + (PLURAL.test(country.name) ? ' are' : ' is') + ' back home. Nobody will ever know.';
export const plug = (country, hole) => Say(country) + (PLURAL.test(country.name) ? ' have' : ' has') + ' plugged the hole where ' + say(hole) + ' used to be.';
