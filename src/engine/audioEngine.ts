export interface AudioTrackData {
  name: string;
  duration: number;
  waveform: number[]; // normalized 0..1 peaks for timeline rendering (~260 bins)
  beatMarkers: number[]; // detected beat timestamps in seconds
  energyCurve: number[]; // high-resolution (60 Hz) bass/onset energy 0..1 for frame-accurate reactivity & MP4 export
  energyHz: number;
}

export class LiquidAudioEngine {
  private ctx: AudioContext | null = null;
  private buffer: AudioBuffer | null = null;
  private source: AudioBufferSourceNode | null = null;
  private gainNode: GainNode | null = null;
  private isPlayingAudio = false;
  private data: AudioTrackData | null = null;

  public getTrackData(): AudioTrackData | null {
    return this.data;
  }

  public getAudioBuffer(): AudioBuffer | null {
    return this.buffer;
  }

  public async loadFile(file: File): Promise<AudioTrackData> {
    this.stop();
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AC();
      this.gainNode = this.ctx.createGain();
      this.gainNode.gain.value = 0.85;
      this.gainNode.connect(this.ctx.destination);
    }

    const arrayBuf = await file.arrayBuffer();
    const audioBuf = await this.ctx.decodeAudioData(arrayBuf.slice(0));
    this.buffer = audioBuf;

    // Mix down to mono Float32Array for fast waveform + low-pass bass beat detection
    const len = audioBuf.length;
    const sr = audioBuf.sampleRate;
    const mono = new Float32Array(len);
    const ch0 = audioBuf.getChannelData(0);
    const ch1 = audioBuf.numberOfChannels > 1 ? audioBuf.getChannelData(1) : null;
    for (let i = 0; i < len; i++) {
      mono[i] = ch1 ? (ch0[i] + ch1[i]) * 0.5 : ch0[i];
    }

    // 1. Build visual waveform (260 bins)
    const wfBins = 260;
    const binSize = Math.max(1, Math.floor(len / wfBins));
    const waveform: number[] = [];
    let maxPeak = 1e-4;
    for (let b = 0; b < wfBins; b++) {
      const start = b * binSize;
      const end = Math.min(len, start + binSize);
      let peak = 0;
      for (let i = start; i < end; i += 4) {
        const a = Math.abs(mono[i]);
        if (a > peak) peak = a;
      }
      waveform.push(peak);
      if (peak > maxPeak) maxPeak = peak;
    }
    for (let b = 0; b < waveform.length; b++) {
      waveform[b] = waveform[b] / maxPeak;
    }

    // 2. Simple 1-pole low-pass filter (~150Hz) to isolate bass kicks for beat markers & reactivity
    const energyHz = 60;
    const hop = Math.max(1, Math.floor(sr / energyHz));
    const rc = 1 / (2 * Math.PI * 150);
    const dt = 1 / sr;
    const alpha = dt / (rc + dt);

    const rawEnergy: number[] = [];
    let lp = 0;
    let maxE = 1e-5;
    for (let pos = 0; pos < len; pos += hop) {
      const end = Math.min(len, pos + hop);
      let sumSq = 0;
      for (let i = pos; i < end; i++) {
        lp += alpha * (mono[i] - lp);
        sumSq += lp * lp;
      }
      const rms = Math.sqrt(sumSq / Math.max(1, end - pos));
      rawEnergy.push(rms);
      if (rms > maxE) maxE = rms;
    }

    const energyCurve = rawEnergy.map((v) => Math.pow(Math.min(1, v / maxE), 0.85));

    // 3. Peak-picking beat detector with local moving average & minimum 0.24s spacing
    const beatMarkers: number[] = [];
    const win = 18; // ~0.3s window
    const minGapFrames = Math.round(energyHz * 0.24);
    let lastBeatFrame = -minGapFrames;

    for (let i = 2; i < energyCurve.length - 2; i++) {
      if (i - lastBeatFrame < minGapFrames) continue;
      const cur = energyCurve[i];
      if (cur < 0.28) continue;
      if (cur < energyCurve[i - 1] || cur < energyCurve[i + 1]) continue;

      let avg = 0;
      let cnt = 0;
      for (let j = Math.max(0, i - win); j <= Math.min(energyCurve.length - 1, i + win); j++) {
        avg += energyCurve[j];
        cnt++;
      }
      avg /= Math.max(1, cnt);
      if (cur > avg * 1.38) {
        beatMarkers.push(+(i / energyHz).toFixed(2));
        lastBeatFrame = i;
      }
    }

    this.data = {
      name: file.name,
      duration: audioBuf.duration,
      waveform,
      beatMarkers,
      energyCurve,
      energyHz,
    };
    return this.data;
  }

  public getEnergyAt(timeSec: number): number {
    if (!this.data || this.data.energyCurve.length === 0) return 0;
    const dur = Math.max(0.1, this.data.duration);
    const wrapped = ((timeSec % dur) + dur) % dur;
    const idxF = wrapped * this.data.energyHz;
    const i0 = Math.floor(idxF);
    const i1 = Math.min(this.data.energyCurve.length - 1, i0 + 1);
    const frac = idxF - i0;
    const v0 = this.data.energyCurve[i0] ?? 0;
    const v1 = this.data.energyCurve[i1] ?? v0;
    return v0 + (v1 - v0) * frac;
  }

  public playFrom(timeSec: number) {
    if (!this.ctx || !this.buffer || !this.gainNode) return;
    this.stop();
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    const src = this.ctx.createBufferSource();
    src.buffer = this.buffer;
    src.loop = true;
    src.connect(this.gainNode);
    const offset = ((timeSec % this.buffer.duration) + this.buffer.duration) % this.buffer.duration;
    src.start(0, offset);
    this.source = src;
    this.isPlayingAudio = true;
  }

  public stop() {
    if (this.source) {
      try {
        this.source.stop();
        this.source.disconnect();
      } catch {
        // ignore
      }
      this.source = null;
    }
    this.isPlayingAudio = false;
  }

  public isActive() {
    return this.isPlayingAudio;
  }

  public setVolume(vol: number) {
    if (this.gainNode) {
      this.gainNode.gain.value = Math.max(0, Math.min(1, vol));
    }
  }

  public clear() {
    this.stop();
    this.buffer = null;
    this.data = null;
  }
}
