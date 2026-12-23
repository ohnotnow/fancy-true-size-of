// All the noises, made from scratch: hiss put through filters, and a few falling tones.
const LOUDNESS = 0.55;
let audio = null;
let out = null;
let hiss = null;
let muted = localStorage.getItem('muted') === 'yes';

export const isMuted = () => muted;
export function setMuted(value) {
  muted = value;
  localStorage.setItem('muted', value ? 'yes' : 'no');
  if (out) out.gain.setTargetAtTime(muted ? 0 : LOUDNESS, audio.currentTime, 0.02);
}

// Browsers only allow sound once you've touched something, so call this from a tap.
export function wake() {
  if (!audio) {
    audio = new AudioContext();
    out = audio.createGain();
    out.gain.value = muted ? 0 : LOUDNESS;
    const squash = audio.createDynamicsCompressor(); // stops the big ones crackling
    out.connect(squash).connect(audio.destination);
    hiss = audio.createBuffer(1, audio.sampleRate * 4, audio.sampleRate);
    const data = hiss.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }
  if (audio.state === 'suspended') audio.resume();
}

// Filtered hiss. `shape` is a list of [seconds from now, loudness].
function noise({ type = 'lowpass', from, to = from, seconds, shape, q = 0.7 }) {
  const now = audio.currentTime;
  const source = audio.createBufferSource();
  source.buffer = hiss;
  source.loop = true;
  const filter = audio.createBiquadFilter();
  filter.type = type;
  filter.Q.value = q;
  filter.frequency.setValueAtTime(from, now);
  filter.frequency.exponentialRampToValueAtTime(to, now + seconds);
  const gain = audio.createGain();
  gain.gain.setValueAtTime(0, now);
  for (const [at, level] of shape) gain.gain.linearRampToValueAtTime(level, now + at);
  source.connect(filter).connect(gain).connect(out);
  source.start(now, Math.random() * 3);
  source.stop(now + seconds + 0.1);
}

// A note that slides from one pitch to another. `wobble` makes it go wub-wub-wub.
function tone({ type = 'sine', from, to, seconds, level, delay = 0, slide = 0.7, wobble = 0, rate = 9 }) {
  const now = audio.currentTime + delay;
  const source = audio.createOscillator();
  source.type = type;
  source.frequency.setValueAtTime(from, now);
  source.frequency.exponentialRampToValueAtTime(to, now + seconds * slide);
  const gain = audio.createGain();
  gain.gain.setValueAtTime(0, now);
  gain.gain.linearRampToValueAtTime(level, now + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0008, now + seconds);
  if (wobble) {
    const shake = audio.createOscillator();
    const depth = audio.createGain();
    shake.frequency.setValueAtTime(rate, now);
    shake.frequency.linearRampToValueAtTime(rate * 0.55, now + seconds);
    depth.gain.setValueAtTime(wobble, now);
    depth.gain.linearRampToValueAtTime(0, now + seconds);
    shake.connect(depth).connect(source.detune);
    shake.start(now);
    shake.stop(now + seconds + 0.05);
  }
  source.connect(gain).connect(out);
  source.start(now);
  source.stop(now + seconds + 0.05);
}

const ready = (play) => (...details) => { if (audio) play(...details); };

// Pulling: a low grumble, with roots pinging as they give way.
export const rumble = ready((power, seconds) => {
  noise({ from: 80 + 60 * (1 - power), to: 240, seconds, shape: [[seconds * 0.3, 0.35], [seconds * 0.95, 0.8 + 0.6 * power], [seconds + 0.08, 0]], q: 2 });
  tone({ type: 'triangle', from: 70, to: 210, seconds: seconds + 0.05, level: 0.18, slide: 1, wobble: 90, rate: 14 });
  for (let i = 0; i < 7; i++) {
    tone({ type: 'triangle', from: 240 + Math.random() * 260, to: 90, seconds: 0.09, level: 0.3, delay: seconds * Math.sqrt((i + 1) / 8) });
  }
});

// Out it comes: like a cork, with a bit of soil pattering down.
export const tear = ready((power) => {
  tone({ from: 190 - 70 * power, to: 720 - 330 * power, seconds: 0.16 + 0.1 * power, level: 0.95, slide: 0.5 });
  noise({ from: 2600, to: 300, seconds: 0.35 + 0.4 * power, shape: [[0.01, 0.55], [0.1, 0.25], [0.35 + 0.4 * power, 0]] });
});

// A little tune as the treats pop up: each one is the next note along.
const NOTES = [523, 587, 659, 784, 880, 1047, 1175, 1319];
export const chime = ready((n) => {
  const pitch = NOTES[(n * 3) % NOTES.length];
  tone({ type: 'triangle', from: pitch * 0.94, to: pitch, seconds: 0.45, level: 0.13, slide: 0.08 });
});

// The camera swooping in, and a brass tack going into cork.
export const swoop = ready((seconds) => {
  noise({ type: 'bandpass', from: 220, to: 900, seconds, shape: [[seconds * 0.6, 0.28], [seconds, 0]], q: 0.9 });
});
export const tack = ready(() => {
  tone({ from: 230, to: 70, seconds: 0.16, level: 1, delay: 0.21 });
  tone({ type: 'triangle', from: 3100, to: 2900, seconds: 0.35, level: 0.12, delay: 0.21 });
});

// Something edible going past your ear.
export const whoosh = ready(() => {
  noise({ type: 'bandpass', from: 500, to: 1500 + Math.random() * 900, seconds: 0.22, shape: [[0.09, 0.22], [0.22, 0]], q: 1.6 });
});

export const splat = ready(() => {
  noise({ from: 1700 + Math.random() * 900, to: 160, seconds: 0.16, shape: [[0.006, 0.5], [0.16, 0]], q: 1.5 });
  tone({ from: 260 + Math.random() * 120, to: 80, seconds: 0.13, level: 0.3 });
});

export const fall = ready((power, seconds) => {
  tone({ from: 900 - 400 * power, to: 230 - 110 * power, seconds, level: 0.22, slide: 1 }); // a cartoon whistle
});

// Bloop.
export const land = ready((power, wet) => {
  if (power < 0.09) return tone({ from: 420, to: 1150, seconds: 0.16, level: 0.4, slide: 0.4 }); // blip
  const seconds = 0.7 + 1.9 * power;
  tone({ from: 175 - 70 * power, to: 62 - 24 * power, seconds: 0.3 + 0.35 * power, level: 1.1 }); // whump
  tone({ from: 95 - 30 * power, to: 170 - 60 * power, seconds, level: 0.75, delay: 0.1, slide: 0.3, wobble: 480, rate: 8.5 - 3 * power }); // wobble wobble
  tone({ type: 'triangle', from: 190 - 60 * power, to: 340 - 120 * power, seconds: seconds * 0.8, level: 0.2, delay: 0.1, slide: 0.3, wobble: 480, rate: 8.5 - 3 * power });
  noise({ from: wet ? 2600 : 900, to: 120, seconds: 0.3 + 0.5 * power, shape: [[0.01, 0.8], [0.12, 0.3], [0.3 + 0.5 * power, 0]] });
  if (!wet) return;
  noise({ type: 'bandpass', from: 1800, to: 700, seconds: 0.9 + power, shape: [[0.1, 0.35], [0.9 + power, 0]], q: 0.8 });
  for (let i = 0; i < 4 + 8 * power; i++) { // drips
    const pitch = 500 + Math.random() * 700;
    tone({ from: pitch, to: pitch * 1.9, seconds: 0.09, level: 0.14, delay: 0.35 + Math.random() * (0.6 + power), slide: 0.6 });
  }
});
