import { frenchList } from "./french";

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

  private speak(text: string): Promise<void> {
    return new Promise((resolve) => {
      if (!window.speechSynthesis || this.level <= 0) {
        resolve();
        return;
      }
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        resolve();
      };
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = "fr-FR";
      utterance.volume = this.level;
      utterance.rate = 1;
      const voice = window.speechSynthesis.getVoices().find((item) => item.lang.toLowerCase().startsWith("fr"));
      if (voice) utterance.voice = voice;
      utterance.onend = finish;
      utterance.onerror = finish;
      const timer = window.setTimeout(finish, Math.min(7000, 900 + text.length * 55));
      window.speechSynthesis.resume();
      window.speechSynthesis.speak(utterance);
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
      const finish = () => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        resolve(true);
      };
      source.onended = finish;
      try {
        source.start();
      } catch {
        resolve(false);
        return;
      }
      const timer = window.setTimeout(finish, (buffer.duration + 0.25) * 1000);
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
    return new Promise((resolve) => {
      window.setTimeout(resolve, end * 1000 + 40);
    });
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

  callNumber(number: number) {
    this.enqueue({
      id: `call:${number}:${Date.now()}`,
      priority: 20,
      run: async () => {
        await this.tone();
        await this.speak(String(number));
      },
    });
  }

  private tone(): Promise<void> {
    const ctx = this.context;
    if (!ctx || this.level <= 0) return Promise.resolve();
    return new Promise((resolve) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = 620;
      gain.gain.value = 0.0001;
      osc.connect(gain);
      gain.connect(this.master ?? ctx.destination);
      const now = ctx.currentTime;
      gain.gain.exponentialRampToValueAtTime(Math.max(0.0001, 0.07 * this.level), now + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);
      osc.start(now);
      osc.stop(now + 0.18);
      this.nodes.push(osc);
      osc.onended = () => resolve();
      window.setTimeout(resolve, 220);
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

  private playPlusFile(): Promise<void> {
    const clip = this.plusFile();
    if (!clip || this.level <= 0) return Promise.resolve();
    this.hush();
    clip.volume = this.level;
    try {
      clip.currentTime = 0;
    } catch {
      /* le fichier se cale dès qu'il est prêt */
    }
    return new Promise((resolve) => {
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        clip.removeEventListener("ended", finish);
        clip.removeEventListener("error", finish);
        window.clearTimeout(timer);
        resolve();
      };
      clip.addEventListener("ended", finish);
      clip.addEventListener("error", finish);
      const timer = window.setTimeout(finish, 8000);
      void clip.play().catch(finish);
    });
  }

  oneAway(_name: string, key: string) {
    const done = this.playPlusFile();
    this.enqueue({
      id: key,
      priority: 50,
      run: () => done,
    });
  }

  bingo(name: string, key: string) {
    this.enqueue({
      id: key,
      priority: 100,
      run: async () => {
        const token = this.token;
        await this.prepare();
        if (token !== this.token) return;
        this.hush();
        const played = await this.playBuffer("bingo");
        if (!played) await this.playBingoSting();
        if (token !== this.token) return;
        await this.speak(played ? name : `Bingo pour ${name} !`);
      },
    });
  }

  full(name: string, key: string) {
    this.enqueue({
      id: key,
      priority: 110,
      run: async () => {
        const token = this.token;
        await this.prepare();
        if (token !== this.token) return;
        this.hush();
        const played = await this.playBuffer("victory");
        if (!played) await this.playVictoryMusic();
        if (token !== this.token) return;
        await this.speak(`Carton plein pour ${name} !`);
      },
    });
  }
}

export const audio = new AudioManager();
