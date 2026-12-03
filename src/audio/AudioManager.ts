import { drawSteps, frenchList, frenchNumber, type DrawSpeech } from "./french";

interface Job {
  id: string;
  priority: number;
  run: () => Promise<void>;
}

type ClipName = "start" | "plus" | "bingo" | "victory";

const CLIP_URLS: Record<ClipName, string[]> = {
  start: ["/assets/audio/demarrage.mp3"],
  plus: ["/assets/audio/plus-qu-un.mp3"],
  bingo: ["/assets/audio/bingo.mp3"],
  victory: ["/assets/audio/victory.mp3"],
};

const MALE_VOICE = /henri|thomas|paul|claude|mathieu|nicolas|guillaume|daniel|michel|louis|david|s[ée]bastien|j[ée]r[ôo]me|denis|homme|\bmale\b/;
const FEMALE_VOICE = /hortense|julie|denise|marie|am[ée]lie|audrey|virginie|isabelle|l[ée]a|femme|\bfemale\b/;

export interface DrawPerformance {
  number: number;
  speech: DrawSpeech;
  onDrop?: () => void;
  onReveal: () => boolean;
}

export class AudioManager {
  private level = 1;
  private queue: Job[] = [];
  private playing = false;
  private token = 0;
  private context: AudioContext | null = null;
  private master: GainNode | null = null;
  private files = new Map<ClipName, ArrayBuffer>();
  private buffers = new Map<ClipName, AudioBuffer>();
  private fetched: Promise<void> | null = null;
  private nodes: Array<{ stop: () => void }> = [];
  private plusClip: HTMLAudioElement | null = null;
  private cancelers = new Set<() => void>();
  private voicesReady: Promise<void> | null = null;

  constructor() {
    if (typeof window === "undefined") return;
    void this.fetchClips();
  }

  get volume() {
    return this.level;
  }

  set volume(value: number) {
    this.level = value;
    if (this.master) this.master.gain.value = value;
    if (this.plusClip) this.plusClip.volume = value;
  }

  unlock() {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    if (!this.context) this.context = new Ctx();
    void this.context.resume();
    if (!this.master) {
      this.master = this.context.createGain();
      this.master.connect(this.context.destination);
    }
    this.master.gain.value = this.level;
    window.speechSynthesis?.getVoices();
    void this.prepareVoices();
    void this.prepare();
  }

  stop() {
    this.token += 1;
    this.queue = [];
    this.stopNodes();
    if (this.plusClip) {
      this.plusClip.pause();
      this.plusClip.currentTime = 0;
    }
    window.speechSynthesis?.cancel();
    const pending = [...this.cancelers];
    this.cancelers.clear();
    for (const cancel of pending) cancel();
  }

  enqueue(job: Job) {
    if (this.queue.some((item) => item.id === job.id)) return;
    this.queue.push(job);
    this.queue.sort((a, b) => b.priority - a.priority);
    void this.pump();
  }

  private async pump() {
    if (this.playing) return;
    this.playing = true;
    while (this.queue.length) {
      const job = this.queue.shift();
      if (!job) break;
      try {
        await job.run();
      } catch {
        /* une annonce ratée ne bloque pas la suite */
      }
    }
    this.playing = false;
  }

  private prepareVoices(): Promise<void> {
    if (this.voicesReady) return this.voicesReady;
    this.voicesReady = new Promise((resolve) => {
      const synth = window.speechSynthesis;
      if (!synth || synth.getVoices().length) {
        resolve();
        return;
      }
      const done = () => {
        synth.removeEventListener("voiceschanged", done);
        resolve();
      };
      synth.addEventListener("voiceschanged", done);
      synth.getVoices();
      window.setTimeout(done, 500);
    });
    return this.voicesReady;
  }

  private frenchVoice(): SpeechSynthesisVoice | null {
    const voices = window.speechSynthesis?.getVoices() ?? [];
    return voices.find((item) => item.lang.toLowerCase().startsWith("fr")) ?? null;
  }

  private announcerVoice(): { voice: SpeechSynthesisVoice | null; pitch: number } {
    const voices = window.speechSynthesis?.getVoices() ?? [];
    const french = voices.filter((item) => item.lang.toLowerCase().startsWith("fr"));
    const france = french.filter((item) => item.lang.toLowerCase().startsWith("fr-fr"));
    const pool = france.length ? france : french;
    const male = pool.find((item) => MALE_VOICE.test(item.name.toLowerCase()));
    const voice = male ?? pool[0] ?? null;
    const female = voice ? FEMALE_VOICE.test(voice.name.toLowerCase()) : false;
    return { voice, pitch: male ? 0.96 : female ? 0.82 : 0.88 };
  }

  private utter(
    text: string,
    options: { rate: number; pitch: number; voice: SpeechSynthesisVoice | null; timeout: number },
  ): Promise<void> {
    return new Promise((resolve) => {
      if (!window.speechSynthesis || this.level <= 0 || !text.trim()) {
        resolve();
        return;
      }
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        this.cancelers.delete(finish);
        resolve();
      };
      this.cancelers.add(finish);
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = "fr-FR";
      utterance.volume = this.level;
      utterance.rate = options.rate;
      utterance.pitch = options.pitch;
      if (options.voice) utterance.voice = options.voice;
      utterance.onend = finish;
      utterance.onerror = finish;
      const timer = window.setTimeout(finish, options.timeout);
      window.speechSynthesis.resume();
      window.speechSynthesis.speak(utterance);
    });
  }

  private speak(text: string): Promise<void> {
    return this.utter(text, {
      rate: 1,
      pitch: 1,
      voice: this.frenchVoice(),
      timeout: Math.min(7000, 900 + text.length * 55),
    });
  }

  private host(text: string): Promise<void> {
    const picked = this.announcerVoice();
    return this.utter(text, {
      rate: 0.94,
      pitch: picked.pitch,
      voice: picked.voice,
      timeout: Math.min(9000, 1100 + text.length * 75),
    });
  }

  private fetchClips() {
    if (this.fetched) return this.fetched;
    this.fetched = (async () => {
      const names = Object.keys(CLIP_URLS) as ClipName[];
      for (const name of names) {
        if (this.files.has(name)) continue;
        for (const url of CLIP_URLS[name]) {
          try {
            const response = await fetch(url);
            if (!response.ok) continue;
            this.files.set(name, await response.arrayBuffer());
            break;
          } catch {
            /* on essaie l'adresse suivante */
          }
        }
      }
    })();
    return this.fetched;
  }

  private async prepare() {
    await this.fetchClips();
    const ctx = this.context;
    if (!ctx) return;
    for (const [name, data] of this.files) {
      if (this.buffers.has(name)) continue;
      try {
        const buffer = await ctx.decodeAudioData(data.slice(0));
        this.buffers.set(name, buffer);
      } catch {
        this.files.delete(name);
      }
    }
  }

  private stopNodes() {
    for (const node of this.nodes) {
      try {
        node.stop();
      } catch {
        /* déjà arrêté */
      }
    }
    this.nodes = [];
  }

  private hush() {
    window.speechSynthesis?.cancel();
  }

  private gap(ms: number): Promise<void> {
    if (ms <= 0) return Promise.resolve();
    return new Promise((resolve) => {
      const finish = () => {
        window.clearTimeout(timer);
        this.cancelers.delete(finish);
        resolve();
      };
      const timer = window.setTimeout(finish, ms);
      this.cancelers.add(finish);
    });
  }

  private playBuffer(name: ClipName): Promise<boolean> {
    const ctx = this.context;
    const buffer = this.buffers.get(name);
    const master = this.master;
    if (!ctx || !buffer || !master || this.level <= 0) return Promise.resolve(false);
    master.gain.value = this.level;
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(master);
    this.nodes.push(source);
    return new Promise((resolve) => {
      let settled = false;
      const finish = (ok: boolean) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        this.cancelers.delete(cancel);
        this.nodes = this.nodes.filter((item) => item !== source);
        resolve(ok);
      };
      const cancel = () => finish(false);
      this.cancelers.add(cancel);
      source.onended = () => finish(true);
      try {
        source.start();
      } catch {
        finish(false);
        return;
      }
      const timer = window.setTimeout(() => finish(true), (buffer.duration + 0.25) * 1000);
    });
  }

  private playScore(notes: Array<[number, number, number, number]>, chordAt: number, chord: number[]): Promise<void> {
    const ctx = this.context;
    const master = this.master;
    if (!ctx || !master || this.level <= 0) return Promise.resolve();
    const now = ctx.currentTime + 0.02;
    const voice = (frequency: number, at: number, duration: number, peak: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = frequency;
      gain.gain.setValueAtTime(0.0001, now + at);
      gain.gain.exponentialRampToValueAtTime(Math.max(0.0001, peak * this.level), now + at + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + at + duration);
      osc.connect(gain);
      gain.connect(master);
      osc.start(now + at);
      osc.stop(now + at + duration + 0.03);
      this.nodes.push(osc);
    };
    let end = 0.2;
    for (const [frequency, at, duration, peak] of notes) {
      voice(frequency, at, duration, peak);
      end = Math.max(end, at + duration);
    }
    for (const frequency of chord) voice(frequency, chordAt, 1.3, 0.08);
    end = Math.max(end, chordAt + 1.35);
    return this.gap(end * 1000 + 40);
  }

  private playBingoSting() {
    return this.playScore(
      [
        [784, 0, 0.16, 0.2],
        [1046.5, 0.12, 0.16, 0.2],
        [1318.5, 0.24, 0.34, 0.22],
      ],
      0.42,
      [1046.5, 1318.5, 1568],
    );
  }

  private playVictoryMusic() {
    return this.playScore(
      [
        [523.25, 0, 0.28, 0.16],
        [659.25, 0.22, 0.28, 0.16],
        [783.99, 0.44, 0.28, 0.16],
        [1046.5, 0.66, 0.42, 0.18],
        [783.99, 1.15, 0.24, 0.15],
        [1046.5, 1.35, 0.24, 0.16],
        [1318.5, 1.55, 0.5, 0.18],
      ],
      2.15,
      [523.25, 659.25, 783.99, 1046.5],
    );
  }

  intro(names: string[]): Promise<void> {
    const started = this.buffers.has("start") ? this.playBuffer("start") : null;
    return new Promise((resolve) => {
      this.enqueue({
        id: "intro",
        priority: 10,
        run: async () => {
          const token = this.token;
          let played = false;
          if (started) played = await started;
          else {
            await this.prepare();
            if (token !== this.token) return resolve();
            this.hush();
            played = await this.playBuffer("start");
          }
          if (token !== this.token) return resolve();
          if (names.length) await this.speak(`Les joueurs sont ${frenchList(names)}.`);
          if (!played) {
            await this.speak("Prêts à commencer ?");
            await this.speak("C'est parti !");
          }
          resolve();
        },
      });
    });
  }

  /**
   * Roulette, bille, puis les voix dans l'ordre.
   * Sans victoire : plus qu'un, ensuite le numéro.
   * Avec victoire : le numéro, le bingo et la musique, ensuite le plus qu'un.
   * Renvoie false si la séquence est coupée.
   */
  async performDraw(draw: DrawPerformance): Promise<boolean> {
    const token = this.token;
    this.unlock();
    try {
      await this.context?.resume();
    } catch {
      /* le navigateur garde le son bloqué */
    }
    const voices = this.prepareVoices();
    await this.playRoulette(token, draw.onDrop);
    await voices;
    if (token !== this.token) return false;
    if (!draw.onReveal() || token !== this.token) return token === this.token;
    await this.gap(280);
    if (token !== this.token) return false;

    for (const step of drawSteps(draw.number, draw.speech)) {
      if (token !== this.token) return false;
      if (step.kind === "one-away") await this.announceOneAway(step.names);
      else if (step.kind === "number") await this.host(`Le numéro ${frenchNumber(step.number)}.`);
      else await this.celebrate(step.lines);
      if (token !== this.token) return false;
    }

    await this.gap(draw.speech.wins.length ? 1600 : 2800);
    return token === this.token;
  }

  private playRoulette(token: number, onDrop?: () => void): Promise<void> {
    const ctx = this.context;
    const master = this.master;
    if (!ctx || !master || this.level <= 0) {
      void this.gap(1680).then(() => {
        if (this.token === token) onDrop?.();
      });
      return this.gap(2280);
    }

    const now = ctx.currentTime + 0.04;
    const sampleRate = ctx.sampleRate;
    const noise = ctx.createBuffer(1, Math.floor(sampleRate * 0.25), sampleRate);
    const grain = noise.getChannelData(0);
    for (let index = 0; index < grain.length; index += 1) grain[index] = Math.random() * 2 - 1;

    const burst = (at: number, frequency: number, q: number, peak: number, duration: number) => {
      const source = ctx.createBufferSource();
      source.buffer = noise;
      const filter = ctx.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.value = frequency;
      filter.Q.value = q;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(Math.max(0.0001, peak * this.level), at + 0.005);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + duration);
      source.connect(filter);
      filter.connect(gain);
      gain.connect(master);
      source.start(at, Math.random() * 0.15, duration + 0.02);
      source.stop(at + duration + 0.02);
      this.nodes.push(source);
    };

    const whirBuffer = ctx.createBuffer(1, Math.floor(sampleRate * 1.8), sampleRate);
    const whirData = whirBuffer.getChannelData(0);
    for (let index = 0; index < whirData.length; index += 1) whirData[index] = Math.random() * 2 - 1;
    const whir = ctx.createBufferSource();
    whir.buffer = whirBuffer;
    const low = ctx.createBiquadFilter();
    low.type = "lowpass";
    low.frequency.setValueAtTime(280, now);
    low.frequency.linearRampToValueAtTime(980, now + 1.05);
    low.frequency.linearRampToValueAtTime(220, now + 1.62);
    const whirGain = ctx.createGain();
    whirGain.gain.setValueAtTime(0.0001, now);
    whirGain.gain.exponentialRampToValueAtTime(Math.max(0.0001, 0.085 * this.level), now + 0.16);
    whirGain.gain.exponentialRampToValueAtTime(Math.max(0.0001, 0.05 * this.level), now + 1.35);
    whirGain.gain.exponentialRampToValueAtTime(0.0001, now + 1.68);
    whir.connect(low);
    low.connect(whirGain);
    whirGain.connect(master);
    whir.start(now);
    whir.stop(now + 1.72);
    this.nodes.push(whir);

    const clicks = 16;
    for (let index = 0; index < clicks; index += 1) {
      const progress = index / clicks;
      const at = now + progress ** 0.78 * 1.48;
      burst(at, 650 + ((index * 211) % 1900), 4 + (index % 4), 0.055 + (index % 3) * 0.02, 0.035 + (index % 3) * 0.012);
    }

    const drop = now + 1.72;
    const thud = ctx.createOscillator();
    thud.type = "sine";
    thud.frequency.setValueAtTime(196, drop);
    thud.frequency.exponentialRampToValueAtTime(46, drop + 0.24);
    const thudGain = ctx.createGain();
    thudGain.gain.setValueAtTime(0.0001, drop);
    thudGain.gain.exponentialRampToValueAtTime(Math.max(0.0001, 0.34 * this.level), drop + 0.012);
    thudGain.gain.exponentialRampToValueAtTime(0.0001, drop + 0.34);
    thud.connect(thudGain);
    thudGain.connect(master);
    thud.start(drop);
    thud.stop(drop + 0.36);
    this.nodes.push(thud);
    burst(drop, 1700, 0.9, 0.18, 0.07);
    burst(drop + 0.15, 860, 2.2, 0.07, 0.05);

    void this.gap(1680).then(() => {
      if (this.token === token) onDrop?.();
    });
    return this.gap(2280).then(() => {
      if (this.token === token) this.nodes = [];
    });
  }

  private plusFile(): HTMLAudioElement | null {
    if (typeof Audio === "undefined") return null;
    if (!this.plusClip) {
      this.plusClip = new Audio("/assets/audio/plus-qu-un.mp3");
      this.plusClip.preload = "auto";
    }
    this.plusClip.volume = this.level;
    return this.plusClip;
  }

  private playPlusElement(): Promise<boolean> {
    const clip = this.plusFile();
    if (!clip || this.level <= 0) return Promise.resolve(false);
    this.hush();
    clip.volume = this.level;
    try {
      clip.currentTime = 0;
    } catch {
      /* le fichier se cale dès qu'il est prêt */
    }
    return new Promise((resolve) => {
      let settled = false;
      const finish = (ok: boolean) => {
        if (settled) return;
        settled = true;
        clip.removeEventListener("ended", onEnd);
        clip.removeEventListener("error", onError);
        window.clearTimeout(timer);
        this.cancelers.delete(cancel);
        resolve(ok);
      };
      const onEnd = () => finish(true);
      const onError = () => finish(false);
      const cancel = () => finish(false);
      this.cancelers.add(cancel);
      clip.addEventListener("ended", onEnd);
      clip.addEventListener("error", onError);
      const timer = window.setTimeout(() => finish(true), 8000);
      void clip.play().catch(() => finish(false));
    });
  }

  private async announceOneAway(names: string[]) {
    const token = this.token;
    await this.prepare();
    if (token !== this.token) return;
    this.hush();
    let played = await this.playBuffer("plus");
    if (token !== this.token) return;
    if (!played) played = await this.playPlusElement();
    if (token !== this.token) return;
    await this.gap(80);
    if (token !== this.token) return;
    const who = frenchList(names);
    await this.host(played ? `Pour ${who}.` : `Plus qu'un pour ${who}.`);
  }

  private async celebrate(lines: string[]) {
    const token = this.token;
    await this.prepare();
    if (token !== this.token) return;
    this.hush();
    const bingoPlayed = await this.playBuffer("bingo");
    if (token !== this.token) return;
    if (!bingoPlayed) await this.playBingoSting();
    if (token !== this.token) return;
    const victoryPlayed = await this.playBuffer("victory");
    if (token !== this.token) return;
    if (!victoryPlayed) await this.playVictoryMusic();
    if (token !== this.token) return;
    for (const line of lines) {
      const phrase = bingoPlayed || line.startsWith("Carton") ? line : `Bingo ! ${line}`;
      await this.host(phrase);
      if (token !== this.token) return;
    }
  }
}

export const audio = new AudioManager();
