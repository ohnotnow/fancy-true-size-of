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

function tone({ type = 'sine', from, to, seconds, level, delay = 0 }) {
  const now = audio.currentTime + delay;
  const source = audio.createOscillator();
  source.type = type;
  source.frequency.setValueAtTime(from, now);
  source.frequency.exponentialRampToValueAtTime(to, now + seconds * 0.7);
  const gain = audio.createGain();
  gain.gain.setValueAtTime(0, now);
  gain.gain.linearRampToValueAtTime(level, now + 0.006);
  gain.gain.exponentialRampToValueAtTime(0.0008, now + seconds);
  source.connect(gain).connect(out);
  source.start(now);
  source.stop(now + seconds + 0.05);
}

const ready = (play) => (...details) => { if (audio) play(...details); };

export const rumble = ready((power, seconds) => {
  noise({ from: 70 + 60 * (1 - power), to: 260, seconds, shape: [[seconds * 0.3, 0.5], [seconds * 0.95, 1.3 + power], [seconds + 0.08, 0]], q: 2 });
  for (let i = 0; i < 9; i++) { // creaks and snaps, getting closer together
    const at = seconds * Math.sqrt(i / 9);
    setTimeout(() => noise({ type: 'bandpass', from: 500 + Math.random() * 1500, seconds: 0.05, shape: [[0.003, 0.7], [0.05, 0]], q: 4 }), at * 1000);
  }
});

export const tear = ready((power) => {
  noise({ from: 5000, to: 160, seconds: 0.5 + 0.5 * power, shape: [[0.005, 1.1], [0.12, 0.6], [0.5 + 0.5 * power, 0]] });
  tone({ from: 130, to: 45, seconds: 0.4 + 0.4 * power, level: 0.7 });
});

export const fall = ready((power, seconds) => {
  noise({ type: 'bandpass', from: 1400, to: 260, seconds, shape: [[seconds * 0.8, 0.5 + 0.5 * power], [seconds, 0]], q: 1.4 });
});

export const land = ready((power, wet) => {
  if (power < 0.09) return tone({ type: 'triangle', from: 2300, to: 2200, seconds: 0.5, level: 0.35 }); // tink
  const seconds = 0.5 + 3 * power;
  tone({ from: 150 - 60 * power, to: 45 - 20 * power, seconds, level: 1.3 });
  tone({ type: 'triangle', from: 90, to: 32, seconds: seconds * 0.6, level: 0.5 });
  noise({ from: wet ? 6000 : 2800, to: 70, seconds, shape: [[0.004, 1.4], [0.1, 0.8], [seconds * 0.4, 0.35 * (0.5 + power)], [seconds, 0]] });
  if (wet) noise({ type: 'highpass', from: 1500, to: 3500, seconds: 1 + power, shape: [[0.15, 0.4], [1 + power, 0]] });
});
