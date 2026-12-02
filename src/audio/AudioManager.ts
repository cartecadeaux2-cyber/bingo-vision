import { frenchList } from "./french";

interface Job {
  id: string;
  priority: number;
  run: () => Promise<void>;
}

export class AudioManager {
  volume = 1;
  private queue: Job[] = [];
  private playing = false;
  private plusExists: boolean | null = null;
  private context: AudioContext | null = null;
  readonly plusUrl = "/assets/audio/plus-qu-un.mp3";

  unlock() {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    if (!this.context) this.context = new Ctx();
    void this.context.resume();
    window.speechSynthesis?.getVoices();
  }

  stop() {
    this.queue = [];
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
      if (!window.speechSynthesis) {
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
      utterance.volume = this.volume;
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

  private playUrl(url: string): Promise<void> {
    return new Promise((resolve) => {
      const audio = new Audio(url);
      audio.volume = this.volume;
      audio.onended = () => resolve();
      audio.onerror = () => resolve();
      void audio.play().catch(() => resolve());
    });
  }

  private async hasPlus(): Promise<boolean> {
    if (this.plusExists != null) return this.plusExists;
    try {
      const response = await fetch(this.plusUrl, { method: "GET" });
      this.plusExists = response.ok;
    } catch {
      this.plusExists = false;
    }
    return this.plusExists;
  }

  intro(names: string[]): Promise<void> {
    return new Promise((resolve) => {
      this.enqueue({
        id: "intro",
        priority: 10,
        run: async () => {
          if (names.length) await this.speak(`Les joueurs sont ${frenchList(names)}.`);
          await this.speak("Prêts à commencer ?");
          await this.speak("C'est parti !");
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
    if (!ctx || this.volume <= 0) return Promise.resolve();
    return new Promise((resolve) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = 620;
      gain.gain.value = 0.0001;
      osc.connect(gain);
      gain.connect(ctx.destination);
      const now = ctx.currentTime;
      gain.gain.exponentialRampToValueAtTime(Math.max(0.0001, 0.07 * this.volume), now + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);
      osc.start(now);
      osc.stop(now + 0.18);
      osc.onended = () => resolve();
      window.setTimeout(resolve, 220);
    });
  }

  oneAway(name: string, key: string) {
    this.enqueue({
      id: key,
      priority: 50,
      run: async () => {
        await this.speak(`${name},`);
        if (await this.hasPlus()) await this.playUrl(this.plusUrl);
        else await this.speak("Plus qu'un !");
      },
    });
  }

  bingo(name: string, key: string) {
    this.enqueue({
      id: key,
      priority: 100,
      run: () => this.speak(`Bingo pour ${name} !`),
    });
  }

  full(name: string, key: string) {
    this.enqueue({
      id: key,
      priority: 110,
      run: () => this.speak(`Bingo ! Carton plein pour ${name} !`),
    });
  }
}

export const audio = new AudioManager();
