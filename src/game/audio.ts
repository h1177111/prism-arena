import type { PickupKind, SurfaceMaterial, TacticalEventKind, WeaponId } from '../shared/types.ts';
import type { HitmarkerKind } from './hitFeedback.ts';

export interface SpatialAudioParams {
  pan: number;
  distanceGain: number;
  distanceNorm: number;
  distanceM: number;
}

export interface WorldSoundOrigin {
  x: number;
  y: number;
  z: number;
  /** True when solid building walls or floors block direct line-of-sight to the listener */
  occluded?: boolean;
  /** Optional override for distance attenuation range (meters) */
  maxDistance?: number;
  /** Optional wall/hole occlusion attenuation in dB (e.g. -8 dB soft wall vs -1 dB open hole) */
  attenuationDb?: number;
  /** Optional low-pass cutoff frequency in Hz from wall/hole occlusion */
  lowpassHz?: number;
}

export interface OcclusionFilterProfile {
  lowpassHz: number;
  gainScale: number;
  reverbBoost: number;
}

/**
 * Pure helper mapping distance [0..1] and wall occlusion to acoustic filtering.
 * Occluded sounds through concrete walls/floors lose high frequencies and sound
 * heavier & deeper in the compound reverb—instantly grounding audio in 3D space.
 */
export function computeAcousticProfile(
  distanceNorm: number,
  occluded: boolean
): OcclusionFilterProfile {
  const d = Math.max(0, Math.min(1, distanceNorm));
  if (occluded) {
    return {
      lowpassHz: Math.max(460, 1080 * (1 - d * 0.52)),
      gainScale: 0.56,
      reverbBoost: 0.24,
    };
  }
  return {
    lowpassHz: d > 0.15 ? Math.max(2200, 15500 * Math.pow(1 - d, 1.35)) : 18000,
    gainScale: 1.0,
    reverbBoost: d * 0.22,
  };
}

/**
 * Pure 2D-to-stereo spatial helper (used for fallback pan, directional damage UI cues,
 * and unit-tested spatial attenuation math).
 */
export function computeSpatialAudio(
  listenerX: number,
  listenerZ: number,
  listenerYaw: number,
  sourceX: number,
  sourceZ: number,
  maxDistance: number,
  minGain = 0.06
): SpatialAudioParams {
  const dx = sourceX - listenerX;
  const dz = sourceZ - listenerZ;
  const distanceM = Math.hypot(dx, dz);
  const safeMax = Math.max(1, maxDistance);
  const distanceNorm = Math.min(1, distanceM / safeMax);

  if (distanceM < 0.05) {
    return { pan: 0, distanceGain: 1, distanceNorm: 0, distanceM };
  }

  const rightX = Math.cos(listenerYaw);
  const rightZ = -Math.sin(listenerYaw);
  const rawPan = (dx * rightX + dz * rightZ) / distanceM;
  const closeBlend = Math.min(1, distanceM / 2.2);
  const pan = Math.max(-1, Math.min(1, rawPan * closeBlend));

  const falloff = Math.pow(1 - distanceNorm, 1.65);
  const distanceGain = distanceNorm >= 1 ? 0 : Math.max(minGain, falloff);

  return { pan, distanceGain, distanceNorm, distanceM };
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function createSoftClipCurve(drive = 3.2, samples = 512): Float32Array<ArrayBuffer> {
  const curve = new Float32Array(new ArrayBuffer(samples * 4));
  for (let i = 0; i < samples; i++) {
    const x = (i * 2) / (samples - 1) - 1;
    curve[i] = Math.tanh(x * drive) / Math.tanh(drive);
  }
  return curve;
}

class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private reverbSend: GainNode | null = null;
  private whiteNoiseBuf: AudioBuffer | null = null;
  private pinkNoiseBuf: AudioBuffer | null = null;
  private softClipCurve: Float32Array<ArrayBuffer> = createSoftClipCurve(3.2);

  // Subtle live 3D facility air/HVAC room tone so silence never feels flat/2D
  private ambienceGain: GainNode | null = null;
  private ambienceActive = false;

  // Cached listener position for distance-based occlusion/air absorption math
  private listenerX = 0;
  private listenerY = 1.6;
  private listenerZ = 0;
  private muted = false;

  private ensureContext(): AudioContext | null {
    if (this.muted) return null;
    if (typeof window === 'undefined') return null;

    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      const ctx = new AudioCtx();
      this.ctx = ctx;

      // Master bus -> high-pass sub cleanup -> punch compressor -> destination
      const master = ctx.createGain();
      master.gain.value = 0.94;

      const subClean = ctx.createBiquadFilter();
      subClean.type = 'highpass';
      subClean.frequency.value = 26;

      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -11;
      comp.knee.value = 9;
      comp.ratio.value = 6;
      comp.attack.value = 0.002;
      comp.release.value = 0.13;

      master.connect(subClean);
      subClean.connect(comp);
      comp.connect(ctx.destination);
      this.masterGain = master;

      // Multi-tap stereo concrete-compound reverb bus (0.82s early reflections + hallway tail)
      const reverbSend = ctx.createGain();
      reverbSend.gain.value = 1.0;

      const convolver = ctx.createConvolver();
      convolver.buffer = this.buildCompoundImpulse(ctx, 0.82);

      const reverbHp = ctx.createBiquadFilter();
      reverbHp.type = 'highpass';
      reverbHp.frequency.value = 160;

      const reverbLp = ctx.createBiquadFilter();
      reverbLp.type = 'lowpass';
      reverbLp.frequency.value = 3600;

      const reverbReturn = ctx.createGain();
      reverbReturn.gain.value = 0.42;

      reverbSend.connect(convolver);
      convolver.connect(reverbHp);
      reverbHp.connect(reverbLp);
      reverbLp.connect(reverbReturn);
      reverbReturn.connect(master);
      this.reverbSend = reverbSend;

      // Pre-bake reusable white & pink noise buffers once (zero per-shot GC)
      this.whiteNoiseBuf = this.buildNoiseBuffer(ctx, 1.5, false);
      this.pinkNoiseBuf = this.buildNoiseBuffer(ctx, 2.4, true);

      this.initRoomAmbience(ctx, master);
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private initRoomAmbience(ctx: AudioContext, master: GainNode): void {
    if (!this.pinkNoiseBuf) return;
    const src = ctx.createBufferSource();
    src.buffer = this.pinkNoiseBuf;
    src.loop = true;

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 260;

    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 48;

    const gain = ctx.createGain();
    gain.gain.value = this.ambienceActive && !this.muted ? 0.022 : 0.0001;

    src.connect(lp);
    lp.connect(hp);
    hp.connect(gain);
    gain.connect(master);
    src.start();
    this.ambienceGain = gain;
  }

  private buildNoiseBuffer(ctx: AudioContext, durationSec: number, pink: boolean): AudioBuffer {
    const length = Math.max(1, Math.floor(ctx.sampleRate * durationSec));
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    if (!pink) {
      for (let i = 0; i < length; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      return buffer;
    }

    // Paul Kellet pink noise for realistic ballistic gun crack, rumble, and concrete acoustics
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    let b3 = 0;
    let b4 = 0;
    let b5 = 0;
    let b6 = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.96900 * b2 + white * 0.1538520;
      b3 = 0.86650 * b3 + white * 0.3104856;
      b4 = 0.55000 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.0168980;
      data[i] = clamp((b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.12, -1, 1);
      b6 = white * 0.115926;
    }
    return buffer;
  }

  private buildCompoundImpulse(ctx: AudioContext, durationSec: number): AudioBuffer {
    const length = Math.max(1, Math.floor(ctx.sampleRate * durationSec));
    const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
    // Concrete tactical compound early reflection taps (distinct L/R arrival times for true width)
    const leftTaps = [0.009, 0.017, 0.029, 0.044, 0.067, 0.095, 0.132];
    const rightTaps = [0.012, 0.021, 0.034, 0.051, 0.073, 0.104, 0.145];
    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      for (let i = 0; i < length; i++) {
        const t = i / length;
        const decay = Math.pow(1 - t, 2.35);
        data[i] = (Math.random() * 2 - 1) * decay * 0.38;
      }
      const taps = ch === 0 ? leftTaps : rightTaps;
      for (let k = 0; k < taps.length; k++) {
        const idx = Math.floor(taps[k] * ctx.sampleRate);
        if (idx < length) {
          data[idx] += (k % 2 === 0 ? 1 : -1) * (0.62 - k * 0.068);
        }
      }
    }
    return buffer;
  }

  /**
   * Syncs the Web Audio 3D binaural HRTF AudioListener to the live Three.js camera every frame.
   */
  public updateListener(
    x: number,
    y: number,
    z: number,
    fwdX: number,
    fwdY: number,
    fwdZ: number,
    upX = 0,
    upY = 1,
    upZ = 0
  ): void {
    this.listenerX = x;
    this.listenerY = y;
    this.listenerZ = z;
    if (!this.ctx || this.muted) return;

    const listener = this.ctx.listener;
    const now = this.ctx.currentTime;
    if (listener.positionX) {
      listener.positionX.setValueAtTime(x, now);
      listener.positionY.setValueAtTime(y, now);
      listener.positionZ.setValueAtTime(z, now);
      listener.forwardX.setValueAtTime(fwdX, now);
      listener.forwardY.setValueAtTime(fwdY, now);
      listener.forwardZ.setValueAtTime(fwdZ, now);
      listener.upX.setValueAtTime(upX, now);
      listener.upY.setValueAtTime(upY, now);
      listener.upZ.setValueAtTime(upZ, now);
    } else if (typeof listener.setPosition === 'function') {
      listener.setPosition(x, y, z);
      listener.setOrientation(fwdX, fwdY, fwdZ, upX, upY, upZ);
    }
  }

  public setAmbienceActive(active: boolean): void {
    this.ambienceActive = active;
    if (!this.ctx || !this.ambienceGain) return;
    const target = active && !this.muted ? 0.022 : 0.0001;
    this.ambienceGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.25);
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.ctx && this.ambienceGain) {
      const target = this.ambienceActive && !muted ? 0.022 : 0.0001;
      this.ambienceGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.08);
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  /**
   * Builds either a true 3D binaural HRTF PannerNode chain (with concrete wall occlusion
   * and distance air absorption) or a subtle stereo voice bus for first-person/UI audio.
   */
  private createVoiceBus(
    ctx: AudioContext,
    opts: {
      worldPos?: WorldSoundOrigin;
      pan?: number;
      reverbMix?: number;
      refDistance?: number;
      maxDistance?: number;
      rolloff?: number;
    } = {}
  ): GainNode {
    const input = ctx.createGain();
    let tail: AudioNode = input;
    let reverbMix = opts.reverbMix ?? 0.14;

    if (opts.worldPos && typeof ctx.createPanner === 'function') {
      const wp = opts.worldPos;
      const maxD = wp.maxDistance ?? opts.maxDistance ?? 44;
      const dist = Math.hypot(
        wp.x - this.listenerX,
        wp.y - this.listenerY,
        wp.z - this.listenerZ
      );
      const distNorm = clamp(dist / Math.max(1, maxD), 0, 1);
      const acoustic = computeAcousticProfile(distNorm, Boolean(wp.occluded));
      const gainScale =
        wp.attenuationDb !== undefined
          ? Math.min(acoustic.gainScale, Math.pow(10, wp.attenuationDb / 20))
          : acoustic.gainScale;
      const effectiveLpHz =
        wp.lowpassHz !== undefined
          ? Math.min(acoustic.lowpassHz, wp.lowpassHz)
          : acoustic.lowpassHz;

      if (gainScale < 0.99) {
        input.gain.value = gainScale;
      }

      if (effectiveLpHz < 17000) {
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = effectiveLpHz;
        lp.Q.value = wp.occluded ? 0.65 : 0.5;
        tail.connect(lp);
        tail = lp;
      }

      const panner = ctx.createPanner();
      panner.panningModel = 'HRTF';
      panner.distanceModel = 'inverse';
      panner.refDistance = opts.refDistance ?? 3.8;
      panner.maxDistance = maxD;
      panner.rolloffFactor = opts.rolloff ?? 1.25;
      panner.coneInnerAngle = 360;
      panner.coneOuterAngle = 360;
      if (panner.positionX) {
        panner.positionX.value = wp.x;
        panner.positionY.value = wp.y;
        panner.positionZ.value = wp.z;
      } else if (typeof panner.setPosition === 'function') {
        panner.setPosition(wp.x, wp.y, wp.z);
      }

      tail.connect(panner);
      tail = panner;
      reverbMix = clamp(reverbMix + acoustic.reverbBoost, 0, 0.78);
    } else if (opts.pan && Math.abs(opts.pan) > 0.01 && typeof ctx.createStereoPanner === 'function') {
      const panner = ctx.createStereoPanner();
      panner.pan.value = clamp(opts.pan, -1, 1);
      tail.connect(panner);
      tail = panner;
    }

    if (this.masterGain) {
      tail.connect(this.masterGain);
    } else {
      tail.connect(ctx.destination);
    }

    if (reverbMix > 0.005 && this.reverbSend) {
      const wet = ctx.createGain();
      wet.gain.value = clamp(reverbMix, 0, 0.78);
      tail.connect(wet);
      wet.connect(this.reverbSend);
    }

    return input;
  }

  private createShaper(ctx: AudioContext): WaveShaperNode {
    const shaper = ctx.createWaveShaper();
    shaper.curve = this.softClipCurve;
    shaper.oversample = 'none';
    return shaper;
  }

  private playNoiseBurst(
    ctx: AudioContext,
    dest: AudioNode,
    opts: {
      start: number;
      duration: number;
      gain: number;
      filterType: BiquadFilterType;
      freqStart: number;
      freqEnd?: number;
      q?: number;
      pink?: boolean;
      attack?: number;
      saturate?: boolean;
    }
  ): void {
    const buf = opts.pink ? this.pinkNoiseBuf : this.whiteNoiseBuf;
    if (!buf) return;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const maxOffset = Math.max(0, buf.duration - opts.duration - 0.02);
    const offset = maxOffset > 0 ? Math.random() * maxOffset : 0;

    const filter = ctx.createBiquadFilter();
    filter.type = opts.filterType;
    filter.frequency.setValueAtTime(Math.max(20, opts.freqStart), opts.start);
    if (opts.freqEnd !== undefined) {
      filter.frequency.exponentialRampToValueAtTime(
        Math.max(20, opts.freqEnd),
        opts.start + opts.duration
      );
    }
    if (opts.q !== undefined) {
      filter.Q.value = opts.q;
    }

    const g = ctx.createGain();
    const atk = opts.attack ?? 0.002;
    const peak = Math.max(0.0002, opts.gain);
    g.gain.setValueAtTime(0.0001, opts.start);
    g.gain.linearRampToValueAtTime(peak, opts.start + atk);
    g.gain.exponentialRampToValueAtTime(0.0001, opts.start + opts.duration);

    src.connect(filter);
    if (opts.saturate) {
      const shaper = this.createShaper(ctx);
      filter.connect(shaper);
      shaper.connect(g);
    } else {
      filter.connect(g);
    }
    g.connect(dest);

    src.start(opts.start, offset, opts.duration + 0.02);
    src.stop(opts.start + opts.duration + 0.03);
  }

  private playTone(
    ctx: AudioContext,
    dest: AudioNode,
    opts: {
      type: OscillatorType;
      start: number;
      duration: number;
      freqStart: number;
      freqEnd?: number;
      gain: number;
      attack?: number;
      filterFreqStart?: number;
      filterFreqEnd?: number;
      filterQ?: number;
      saturate?: boolean;
    }
  ): void {
    const osc = ctx.createOscillator();
    osc.type = opts.type;
    osc.frequency.setValueAtTime(Math.max(20, opts.freqStart), opts.start);
    if (opts.freqEnd !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(
        Math.max(20, opts.freqEnd),
        opts.start + opts.duration
      );
    }

    let node: AudioNode = osc;
    if (opts.filterFreqStart !== undefined) {
      const flt = ctx.createBiquadFilter();
      flt.type = 'lowpass';
      flt.frequency.setValueAtTime(opts.filterFreqStart, opts.start);
      if (opts.filterFreqEnd !== undefined) {
        flt.frequency.exponentialRampToValueAtTime(
          Math.max(40, opts.filterFreqEnd),
          opts.start + opts.duration
        );
      }
      if (opts.filterQ !== undefined) flt.Q.value = opts.filterQ;
      node.connect(flt);
      node = flt;
    }

    if (opts.saturate) {
      const shaper = this.createShaper(ctx);
      node.connect(shaper);
      node = shaper;
    }

    const g = ctx.createGain();
    const atk = opts.attack ?? 0.002;
    const peak = Math.max(0.0002, opts.gain);
    g.gain.setValueAtTime(0.0001, opts.start);
    g.gain.linearRampToValueAtTime(peak, opts.start + atk);
    g.gain.exponentialRampToValueAtTime(0.0001, opts.start + opts.duration);

    node.connect(g);
    g.connect(dest);

    osc.start(opts.start);
    osc.stop(opts.start + opts.duration + 0.02);
  }

  /**
   * Ballistic + mechanical tactical FPS weapons (zero retro 2D laser "pew-pew" glides!).
   * Supports true 3D HRTF positioning + wall occlusion via `worldPos`.
   */
  public playLaser(
    weapon: WeaponId,
    volumeScale = 1,
    worldPos?: WorldSoundOrigin,
    suppressed = false
  ): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const isLocal = !worldPos;
    const vol = clamp(volumeScale * (suppressed ? 0.52 : 1.0), 0.05, 1.35);
    const now = ctx.currentTime;
    const pitchVar = 0.94 + Math.random() * 0.12;

    const bus = this.createVoiceBus(ctx, {
      worldPos,
      pan: isLocal ? 0.11 : 0,
      reverbMix: suppressed ? 0.1 : weapon === 'rail' ? 0.48 : weapon === 'scatter' ? 0.34 : 0.26,
      refDistance: suppressed ? 2.4 : weapon === 'rail' ? 6.5 : 4.2,
      maxDistance: suppressed ? 22 : weapon === 'rail' ? 62 : 46,
      rolloff: 1.15,
    });

    if (suppressed) {
      // Muffled suppressed pneumatic thwip + crisp mechanical bolt cycle
      this.playNoiseBurst(ctx, bus, {
        start: now,
        duration: 0.035,
        gain: 0.24 * vol,
        filterType: 'bandpass',
        freqStart: 2200 * pitchVar,
        freqEnd: 780,
        q: 1.5,
      });
      this.playTone(ctx, bus, {
        type: 'sine',
        start: now,
        duration: 0.045,
        freqStart: 195 * pitchVar,
        freqEnd: 68,
        gain: 0.16 * vol,
      });
      return;
    }

    if (weapon === 'sidearm') {
      // Crisp high-snap tactical sidearm crack + slide clack
      this.playNoiseBurst(ctx, bus, {
        start: now,
        duration: 0.022,
        gain: 0.28 * vol,
        filterType: 'bandpass',
        freqStart: 3500 * pitchVar,
        freqEnd: 1700,
        q: 1.0,
        saturate: true,
      });
      this.playNoiseBurst(ctx, bus, {
        start: now,
        duration: 0.072,
        gain: 0.24 * vol,
        filterType: 'bandpass',
        freqStart: 1150 * pitchVar,
        freqEnd: 320,
        q: 1.2,
        pink: true,
      });
      this.playTone(ctx, bus, {
        type: 'sine',
        start: now,
        duration: 0.045,
        freqStart: 165 * pitchVar,
        freqEnd: 52,
        gain: 0.18 * vol,
      });
      return;
    }

    if (weapon === 'pulse') {
      // Tactical Kinetic-Plasma Carbine: crisp supersonic crack + punchy bark + bolt cycle
      // 1. Razor supersonic muzzle crack (0-22ms)
      this.playNoiseBurst(ctx, bus, {
        start: now,
        duration: 0.026,
        gain: 0.34 * vol,
        filterType: 'bandpass',
        freqStart: 3100 * pitchVar,
        freqEnd: 1500,
        q: 0.85,
        saturate: true,
      });

      // 2. Sculpted mid-range rifle propellant bark (no pitch-sliding laser pew!)
      this.playNoiseBurst(ctx, bus, {
        start: now,
        duration: 0.105,
        gain: 0.36 * vol,
        filterType: 'bandpass',
        freqStart: 920 * pitchVar,
        freqEnd: 240,
        q: 1.1,
        pink: true,
        saturate: true,
      });

      // 3. Tight sub-bass chest thump
      this.playTone(ctx, bus, {
        type: 'sine',
        start: now,
        duration: 0.065,
        freqStart: 132 * pitchVar,
        freqEnd: 42,
        gain: 0.24 * vol,
        saturate: true,
      });

      // 4. Local-only mechanical bolt-carrier metallic cycle & subtle coil snap
      if (isLocal) {
        this.playNoiseBurst(ctx, bus, {
          start: now + 0.018,
          duration: 0.022,
          gain: 0.14 * vol,
          filterType: 'highpass',
          freqStart: 4400 * pitchVar,
          freqEnd: 2800,
        });
        this.playTone(ctx, bus, {
          type: 'triangle',
          start: now + 0.016,
          duration: 0.024,
          freqStart: 1850 * pitchVar,
          freqEnd: 1350 * pitchVar,
          gain: 0.038 * vol,
        });
      }
    } else if (weapon === 'scatter') {
      // Heavy Tactical Shotgun: thunderous wideband cannon blast + chest slam + pump rack
      // 1. Sharp upfront barrel crack
      this.playNoiseBurst(ctx, bus, {
        start: now,
        duration: 0.042,
        gain: 0.44 * vol,
        filterType: 'bandpass',
        freqStart: 2400 * pitchVar,
        freqEnd: 900,
        q: 0.75,
        saturate: true,
      });

      // 2. Massive wideband low-mid shotgun roar
      this.playNoiseBurst(ctx, bus, {
        start: now,
        duration: 0.27,
        gain: 0.54 * vol,
        filterType: 'lowpass',
        freqStart: 1850 * pitchVar,
        freqEnd: 110,
        q: 0.8,
        pink: true,
        saturate: true,
      });

      // 3. Heavy low-end shotgun concussion
      this.playTone(ctx, bus, {
        type: 'sine',
        start: now,
        duration: 0.22,
        freqStart: 115 * pitchVar,
        freqEnd: 28,
        gain: 0.36 * vol,
        saturate: true,
      });

      // 4. Authentic two-stroke mechanical pump-action rack ("chk-chk") for local shooter
      if (isLocal) {
        this.playNoiseBurst(ctx, bus, {
          start: now + 0.17,
          duration: 0.042,
          gain: 0.13 * vol,
          filterType: 'bandpass',
          freqStart: 2300,
          freqEnd: 1400,
          q: 2.2,
        });
        this.playNoiseBurst(ctx, bus, {
          start: now + 0.26,
          duration: 0.036,
          gain: 0.15 * vol,
          filterType: 'bandpass',
          freqStart: 3100,
          freqEnd: 1800,
          q: 2.6,
        });
      }
    } else {
      // Heavy Electromagnetic Sniper Railgun: deafening ballistic whip + breech clang + rolling thunder
      // 1. Supersonic shockwave crack
      this.playNoiseBurst(ctx, bus, {
        start: now,
        duration: 0.048,
        gain: 0.48 * vol,
        filterType: 'highpass',
        freqStart: 2800 * pitchVar,
        freqEnd: 950,
        saturate: true,
      });

      // 2. Heavy rolling cannon thunder
      this.playNoiseBurst(ctx, bus, {
        start: now,
        duration: 0.42,
        gain: 0.5 * vol,
        filterType: 'lowpass',
        freqStart: 1450 * pitchVar,
        freqEnd: 78,
        q: 0.9,
        pink: true,
        saturate: true,
      });

      // 3. Deep anti-materiel sub-drop
      this.playTone(ctx, bus, {
        type: 'sine',
        start: now,
        duration: 0.38,
        freqStart: 130 * pitchVar,
        freqEnd: 24,
        gain: 0.38 * vol,
        saturate: true,
      });

      // 4. Brief metallic magnetic-rail ring (damped fast so it sounds mechanical, never arcade)
      this.playTone(ctx, bus, {
        type: 'triangle',
        start: now,
        duration: 0.085,
        freqStart: 1620 * pitchVar,
        freqEnd: 880 * pitchVar,
        gain: 0.075 * vol,
        saturate: true,
      });

      // 5. Local breech pressure bleed hiss
      if (isLocal) {
        this.playNoiseBurst(ctx, bus, {
          start: now + 0.11,
          duration: 0.22,
          gain: 0.095 * vol,
          filterType: 'bandpass',
          freqStart: 3400,
          freqEnd: 1150,
          q: 1.8,
          attack: 0.025,
        });
      }
    }
  }

  /**
   * Dry, crisp modern tactical FPS hitmarkers (zero arcade beeps).
   */
  public playHitmarker(lethal: boolean, kind?: HitmarkerKind | 'crit'): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const resolved: HitmarkerKind | 'crit' = kind ?? (lethal ? 'lethal' : 'hull');
    const bus = this.createVoiceBus(ctx, { reverbMix: resolved === 'lethal' ? 0.1 : 0.02 });

    if (resolved === 'lethal' || lethal) {
      // Tactical kill crunch + heavy sub confirmation + crisp steel latch
      this.playNoiseBurst(ctx, bus, {
        start: now,
        duration: 0.036,
        gain: 0.24,
        filterType: 'bandpass',
        freqStart: 2500,
        freqEnd: 900,
        q: 1.4,
        saturate: true,
      });
      this.playTone(ctx, bus, {
        type: 'sine',
        start: now,
        duration: 0.12,
        freqStart: 145,
        freqEnd: 52,
        gain: 0.22,
      });
      this.playNoiseBurst(ctx, bus, {
        start: now + 0.038,
        duration: 0.024,
        gain: 0.16,
        filterType: 'highpass',
        freqStart: 3600,
      });
      this.playTone(ctx, bus, {
        type: 'triangle',
        start: now + 0.04,
        duration: 0.11,
        freqStart: 1240,
        freqEnd: 1180,
        gain: 0.075,
      });
      return;
    }

    if (resolved === 'shield-break') {
      // Crisp ballistic energy-ceramic shatter crack
      this.playNoiseBurst(ctx, bus, {
        start: now,
        duration: 0.12,
        gain: 0.26,
        filterType: 'highpass',
        freqStart: 2600,
        freqEnd: 1100,
        saturate: true,
      });
      this.playNoiseBurst(ctx, bus, {
        start: now + 0.025,
        duration: 0.09,
        gain: 0.18,
        filterType: 'bandpass',
        freqStart: 4200,
        freqEnd: 1600,
        q: 2.2,
      });
      this.playTone(ctx, bus, {
        type: 'sine',
        start: now,
        duration: 0.075,
        freqStart: 185,
        freqEnd: 65,
        gain: 0.14,
      });
      return;
    }

    if (resolved === 'crit') {
      // Razor-sharp metallic helmet "tink"
      this.playNoiseBurst(ctx, bus, {
        start: now,
        duration: 0.018,
        gain: 0.18,
        filterType: 'bandpass',
        freqStart: 3800,
        q: 2.4,
      });
      this.playTone(ctx, bus, {
        type: 'sine',
        start: now,
        duration: 0.075,
        freqStart: 2560,
        freqEnd: 2420,
        gain: 0.11,
      });
      return;
    }

    if (resolved === 'shield') {
      // Dry composite-plate metallic tick
      this.playNoiseBurst(ctx, bus, {
        start: now,
        duration: 0.022,
        gain: 0.16,
        filterType: 'bandpass',
        freqStart: 3100,
        freqEnd: 1800,
        q: 2.0,
      });
      this.playTone(ctx, bus, {
        type: 'triangle',
        start: now,
        duration: 0.032,
        freqStart: 1580,
        freqEnd: 1220,
        gain: 0.055,
      });
      return;
    }

    // Standard hull hitmarker: crisp dry kevlar thwack
    this.playNoiseBurst(ctx, bus, {
      start: now,
      duration: 0.02,
      gain: 0.19,
      filterType: 'bandpass',
      freqStart: 2200,
      freqEnd: 1050,
      q: 1.5,
    });
    this.playTone(ctx, bus, {
      type: 'sine',
      start: now,
      duration: 0.032,
      freqStart: 210,
      freqEnd: 95,
      gain: 0.11,
    });
  }

  public playDamaged(shieldAbsorbed = false, lethal = false, pan = 0): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const bus = this.createVoiceBus(ctx, { pan: pan * 0.72, reverbMix: 0.12 });

    // Heavy tactical vest impact thump
    this.playTone(ctx, bus, {
      type: 'sine',
      start: now,
      duration: lethal ? 0.36 : 0.14,
      freqStart: lethal ? 115 : 148,
      freqEnd: lethal ? 26 : 38,
      gain: lethal ? 0.32 : 0.24,
      saturate: true,
    });

    // Kevlar/armor ballistic impact slap
    this.playNoiseBurst(ctx, bus, {
      start: now,
      duration: lethal ? 0.24 : 0.085,
      gain: lethal ? 0.28 : 0.2,
      filterType: 'bandpass',
      freqStart: shieldAbsorbed ? 2600 : 760,
      freqEnd: shieldAbsorbed ? 720 : 190,
      q: 1.1,
      pink: true,
      saturate: true,
    });

    if (lethal) {
      // Visceral muffled ear-ring concussion drop on elimination
      this.playNoiseBurst(ctx, bus, {
        start: now + 0.03,
        duration: 0.45,
        gain: 0.14,
        filterType: 'lowpass',
        freqStart: 420,
        freqEnd: 85,
        pink: true,
      });
    }
  }

  /**
   * 4-stage realistic mechanical weapon reload foley (no rising synth tones!).
   */
  public playReload(weapon: WeaponId = 'pulse', isEmpty = true): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const bus = this.createVoiceBus(ctx, { pan: 0.16, reverbMix: 0.16 });
    const weight =
      weapon === 'rail' ? 0.8 : weapon === 'scatter' ? 0.9 : weapon === 'sidearm' ? 1.22 : 1.05;

    // 1. (+0.00s) Thumb mag-release catch click
    this.playNoiseBurst(ctx, bus, {
      start: now,
      duration: 0.025,
      gain: 0.16,
      filterType: 'bandpass',
      freqStart: 3200 * weight,
      q: 2.8,
    });

    // 2. (+0.09s) Dry magazine slide-out + brief pressurized vent puff
    this.playNoiseBurst(ctx, bus, {
      start: now + 0.09,
      duration: 0.12,
      gain: 0.12,
      filterType: 'bandpass',
      freqStart: 1550 * weight,
      freqEnd: 780 * weight,
      q: 1.6,
      pink: true,
    });
    this.playNoiseBurst(ctx, bus, {
      start: now + 0.17,
      duration: 0.22,
      gain: 0.095,
      filterType: 'bandpass',
      freqStart: 3100 * weight,
      freqEnd: 1150 * weight,
      q: 1.5,
      attack: 0.025,
    });

    // 3. (+0.48s) Heavy mag slap seated into magwell
    this.playTone(ctx, bus, {
      type: 'sine',
      start: now + 0.48,
      duration: 0.06,
      freqStart: 165 * weight,
      freqEnd: 56,
      gain: 0.18,
    });
    this.playNoiseBurst(ctx, bus, {
      start: now + 0.48,
      duration: 0.036,
      gain: 0.2,
      filterType: 'bandpass',
      freqStart: 2200 * weight,
      freqEnd: 950,
      q: 2.0,
    });

    // 4. (+0.66s & +0.74s) Empty-reload exclusive steel charging-handle rack ("clack-CLACK")
    if (isEmpty) {
      this.playNoiseBurst(ctx, bus, {
        start: now + 0.66,
        duration: 0.028,
        gain: 0.18,
        filterType: 'bandpass',
        freqStart: 2800 * weight,
        q: 2.6,
      });
      this.playNoiseBurst(ctx, bus, {
        start: now + 0.74,
        duration: 0.034,
        gain: 0.24,
        filterType: 'bandpass',
        freqStart: 3600 * weight,
        freqEnd: 1900,
        q: 2.2,
      });
    }
  }

  /** Louder tactical cloth/gear scrape cue when crawling prone. */
  public playProneCrawl(worldPos?: WorldSoundOrigin): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const bus = this.createVoiceBus(ctx, { worldPos, reverbMix: 0.14, maxDistance: 16 });
    this.playNoiseBurst(ctx, bus, {
      start: now,
      duration: 0.14,
      gain: 0.14,
      filterType: 'bandpass',
      freqStart: 780,
      freqEnd: 340,
      q: 1.3,
      pink: true,
    });
  }

  /** Low-frequency DBNO heartbeat pulse (~1 Hz). */
  public playHeartbeat(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const bus = this.createVoiceBus(ctx, { reverbMix: 0.06 });
    this.playTone(ctx, bus, {
      type: 'sine',
      start: now,
      duration: 0.11,
      freqStart: 62,
      freqEnd: 38,
      gain: 0.22,
    });
    this.playTone(ctx, bus, {
      type: 'sine',
      start: now + 0.16,
      duration: 0.09,
      freqStart: 54,
      freqEnd: 34,
      gain: 0.15,
    });
  }

  public playWeaponSwap(weapon: WeaponId): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const bus = this.createVoiceBus(ctx, { pan: 0.2, reverbMix: 0.1 });

    // Tactical sling & receiver draw rustle
    this.playNoiseBurst(ctx, bus, {
      start: now,
      duration: 0.075,
      gain: 0.11,
      filterType: 'bandpass',
      freqStart: 1200,
      freqEnd: 2400,
      q: 1.1,
      pink: true,
    });

    // Crisp weapon-specific steel safety/bolt click
    const lockHz = weapon === 'rail' ? 1950 : weapon === 'scatter' ? 1550 : 2850;
    this.playNoiseBurst(ctx, bus, {
      start: now + 0.075,
      duration: 0.026,
      gain: 0.16,
      filterType: 'bandpass',
      freqStart: lockHz,
      q: 2.8,
    });
  }

  public playPickup(kind: PickupKind): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const bus = this.createVoiceBus(ctx, { reverbMix: 0.18 });

    // Tactile gear latch + pressurized charge swell (realistic, not arcade coin)
    this.playNoiseBurst(ctx, bus, {
      start: now,
      duration: 0.045,
      gain: 0.15,
      filterType: 'bandpass',
      freqStart: 2200,
      freqEnd: 1100,
      q: 2.0,
    });
    this.playNoiseBurst(ctx, bus, {
      start: now + 0.03,
      duration: 0.22,
      gain: 0.1,
      filterType: 'bandpass',
      freqStart: kind === 'overcharge' ? 850 : 1200,
      freqEnd: kind === 'overcharge' ? 3200 : 2400,
      q: 1.8,
    });
    this.playTone(ctx, bus, {
      type: 'sine',
      start: now + 0.06,
      duration: 0.16,
      freqStart: kind === 'overcharge' ? 520 : 440,
      freqEnd: kind === 'overcharge' ? 780 : 660,
      gain: 0.065,
    });
  }

  public playTacticalCue(
    kind: TacticalEventKind,
    volumeScale = 1,
    worldPos?: WorldSoundOrigin
  ): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    if (kind === 'glass_break' || kind === 'light_break') {
      this.playGlassBreak(kind === 'light_break' ? volumeScale * 0.65 : volumeScale, worldPos);
      return;
    }
    if (kind === 'wall_breach' || kind === 'impact_breach') {
      this.playExplosion(volumeScale * (kind === 'impact_breach' ? 0.86 : 0.94), worldPos);
      return;
    }
    if (kind === 'wall_hole') {
      this.playSoftImpact(worldPos);
      return;
    }
    if (kind === 'hatch_break') {
      this.playWallChunkBreak('hatch', worldPos);
      return;
    }
    if (kind === 'barbed_wire_rustle') {
      this.playWallChunkBreak('barricade', worldPos);
      return;
    }
    if (kind === 'gadget_pickup') {
      this.playCamSwitch();
      return;
    }
    if (kind === 'emp_disable' || kind === 'electrified_destroy') {
      this.playSteelRicochet(worldPos);
      return;
    }
    if (kind === 'flash_blind') {
      this.playExplosion(volumeScale * 0.55, worldPos);
      return;
    }
    if (kind === 'drone_destroyed' || kind === 'camera_destroyed') {
      this.playGlassBreak(volumeScale * 0.72, worldPos);
      return;
    }
    if (kind === 'camera_placed') {
      this.playCamSwitch();
      return;
    }
    if (kind === 'opponent_identified') {
      this.playPing(false);
      return;
    }
    if (kind === 'rappel' || kind === 'rappel_window_entry') {
      if (kind === 'rappel_window_entry') {
        this.playWallChunkBreak('barricade', worldPos);
      } else {
        this.playRappel(true);
      }
      return;
    }
    if (kind === 'friendly_fire_penalty') {
      this.playPing(true);
      return;
    }
    if (kind === 'self_revive') {
      this.playPing(false);
      return;
    }
    if (kind === 'detonated') {
      this.playExplosion(volumeScale * 1.15, worldPos);
      return;
    }
    if (kind === 'wall_reinforce' || kind === 'hatch_reinforce' || kind === 'barricade_deploy') {
      this.playReinforce(kind === 'barricade_deploy', worldPos);
      return;
    }
    if (kind === 'wall_reinforced_block') {
      this.playSteelRicochet(worldPos);
      return;
    }
    if (kind === 'melee') {
      this.playMelee(worldPos);
      return;
    }
    if (kind === 'ping' || kind === 'cam_scan') {
      this.playPing(kind === 'cam_scan');
      return;
    }
    if (kind === 'revive' || kind === 'downed') {
      this.playPing(kind === 'downed');
      return;
    }

    const vol = clamp(volumeScale, 0.08, 1.25);
    const now = ctx.currentTime;
    const bus = this.createVoiceBus(ctx, {
      worldPos,
      reverbMix: 0.28,
      maxDistance: 36,
    });

    if (kind === 'planted') {
      // Tactical bomb keypad ticks + heavy magnetic lock + low armed pulse
      [0, 0.075, 0.15].forEach((offset, i) => {
        this.playNoiseBurst(ctx, bus, {
          start: now + offset,
          duration: 0.018,
          gain: 0.14 * vol,
          filterType: 'bandpass',
          freqStart: 2800 + i * 350,
          q: 3.0,
        });
      });
      this.playTone(ctx, bus, {
        type: 'sine',
        start: now + 0.22,
        duration: 0.28,
        freqStart: 135,
        freqEnd: 58,
        gain: 0.2 * vol,
      });
      this.playTone(ctx, bus, {
        type: 'triangle',
        start: now + 0.23,
        duration: 0.16,
        freqStart: 880,
        gain: 0.075 * vol,
      });
    } else if (kind === 'action_start' || kind === 'round_start' || kind === 'round_end') {
      // Cinematic low tactical horn swell + comms radio click (modern shooter feel)
      this.playNoiseBurst(ctx, bus, {
        start: now,
        duration: 0.025,
        gain: 0.11 * vol,
        filterType: 'bandpass',
        freqStart: 2400,
        q: 2.4,
      });
      const rootHz = kind === 'action_start' ? 110 : kind === 'round_start' ? 98 : 82.4;
      this.playTone(ctx, bus, {
        type: 'sawtooth',
        start: now + 0.02,
        duration: 0.42,
        freqStart: rootHz,
        freqEnd: rootHz * (kind === 'round_end' ? 0.94 : 1.02),
        gain: 0.11 * vol,
        attack: 0.04,
        filterFreqStart: 620,
        filterFreqEnd: 240,
      });
      this.playTone(ctx, bus, {
        type: 'sine',
        start: now + 0.02,
        duration: 0.44,
        freqStart: rootHz * 0.5,
        gain: 0.16 * vol,
        attack: 0.03,
      });
    } else if (kind === 'defused') {
      // Pressurized disarm vent + mechanical release clack
      this.playNoiseBurst(ctx, bus, {
        start: now,
        duration: 0.22,
        gain: 0.15 * vol,
        filterType: 'bandpass',
        freqStart: 2800,
        freqEnd: 780,
        q: 1.4,
      });
      this.playTone(ctx, bus, {
        type: 'sine',
        start: now + 0.08,
        duration: 0.26,
        freqStart: 392,
        freqEnd: 523.25,
        gain: 0.085 * vol,
      });
    } else if (kind === 'sonar_ping') {
      // Deep atmospheric tactical radar thrum + echoing metallic ping
      this.playTone(ctx, bus, {
        type: 'sine',
        start: now,
        duration: 0.42,
        freqStart: 92,
        freqEnd: 46,
        gain: 0.18 * vol,
      });
      for (let echo = 0; echo < 3; echo++) {
        const t = now + echo * 0.17;
        this.playTone(ctx, bus, {
          type: 'sine',
          start: t,
          duration: 0.26,
          freqStart: 1120 - echo * 85,
          freqEnd: 980 - echo * 80,
          gain: 0.075 * vol * Math.pow(0.52, echo),
        });
      }
    } else if (kind === 'shield_block') {
      // Heavy ballistic steel/composite shield clang + spark scatter
      this.playNoiseBurst(ctx, bus, {
        start: now,
        duration: 0.055,
        gain: 0.24 * vol,
        filterType: 'bandpass',
        freqStart: 2400,
        freqEnd: 750,
        q: 1.8,
        saturate: true,
      });
      this.playTone(ctx, bus, {
        type: 'sine',
        start: now,
        duration: 0.12,
        freqStart: 220,
        freqEnd: 88,
        gain: 0.16 * vol,
      });
      this.playTone(ctx, bus, {
        type: 'triangle',
        start: now,
        duration: 0.09,
        freqStart: 1380,
        freqEnd: 920,
        gain: 0.06 * vol,
      });
    } else if (kind === 'heal' || kind === 'vest_pickup') {
      // Armor plate Velcro/latch + pressurized med-hiss
      this.playNoiseBurst(ctx, bus, {
        start: now,
        duration: 0.07,
        gain: 0.15 * vol,
        filterType: 'bandpass',
        freqStart: 1700,
        freqEnd: 820,
        q: 1.5,
      });
      this.playNoiseBurst(ctx, bus, {
        start: now + 0.06,
        duration: 0.2,
        gain: 0.1 * vol,
        filterType: 'bandpass',
        freqStart: 2600,
        freqEnd: 1100,
        q: 1.4,
      });
    } else {
      // gadget_deploy / gadget_trigger: rugged magnetic throw latch + mechanical arm click
      this.playNoiseBurst(ctx, bus, {
        start: now,
        duration: 0.045,
        gain: 0.18 * vol,
        filterType: 'bandpass',
        freqStart: 2200,
        freqEnd: 950,
        q: 1.8,
      });
      this.playTone(ctx, bus, {
        type: 'sine',
        start: now,
        duration: 0.06,
        freqStart: 160,
        freqEnd: 68,
        gain: 0.11 * vol,
      });
    }
  }

  public playExplosion(volumeScale = 1, worldPos?: WorldSoundOrigin): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const vol = clamp(volumeScale, 0.08, 1.35);
    const now = ctx.currentTime;
    const bus = this.createVoiceBus(ctx, {
      worldPos,
      reverbMix: 0.52,
      refDistance: 6.5,
      maxDistance: 56,
      rolloff: 1.05,
    });

    // 1. Instant supersonic detonation crack
    this.playNoiseBurst(ctx, bus, {
      start: now,
      duration: 0.06,
      gain: 0.46 * vol,
      filterType: 'highpass',
      freqStart: 1800,
      freqEnd: 450,
      saturate: true,
    });

    // 2. Massive rolling concrete-shaking shockwave
    this.playNoiseBurst(ctx, bus, {
      start: now,
      duration: 0.95,
      gain: 0.52 * vol,
      filterType: 'lowpass',
      freqStart: 1400,
      freqEnd: 58,
      q: 0.85,
      pink: true,
      attack: 0.005,
      saturate: true,
    });

    // 3. Chest-rattling sub-bass concussion
    this.playTone(ctx, bus, {
      type: 'sine',
      start: now,
      duration: 0.62,
      freqStart: 125,
      freqEnd: 24,
      gain: 0.42 * vol,
      saturate: true,
    });

    // 4. Staggered falling concrete rubble & metallic debris
    [0.12, 0.21, 0.33, 0.47, 0.62].forEach((dt, idx) => {
      this.playNoiseBurst(ctx, bus, {
        start: now + dt,
        duration: 0.085,
        gain: (0.14 - idx * 0.02) * vol,
        filterType: 'bandpass',
        freqStart: 1100 + Math.random() * 1400,
        freqEnd: 360,
        q: 2.1,
        pink: true,
      });
    });
  }

  public playGlassBreak(volumeScale = 1, worldPos?: WorldSoundOrigin): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const vol = clamp(volumeScale, 0.08, 1.25);
    const now = ctx.currentTime;
    const bus = this.createVoiceBus(ctx, {
      worldPos,
      reverbMix: 0.34,
      refDistance: 4.0,
      maxDistance: 38,
    });

    // Sharp tempered glass pane shatter burst
    this.playNoiseBurst(ctx, bus, {
      start: now,
      duration: 0.055,
      gain: 0.3 * vol,
      filterType: 'bandpass',
      freqStart: 4200,
      freqEnd: 1600,
      q: 1.0,
    });

    // Cascading glass fragments hitting concrete floor
    this.playNoiseBurst(ctx, bus, {
      start: now + 0.015,
      duration: 0.28,
      gain: 0.22 * vol,
      filterType: 'highpass',
      freqStart: 2900,
      freqEnd: 4600,
    });

    const shardFreqs = [2640, 3420, 4380, 3080, 3920, 2320, 4820];
    shardFreqs.forEach((f, idx) => {
      const t = now + idx * 0.026 + Math.random() * 0.014;
      this.playTone(ctx, bus, {
        type: 'sine',
        start: t,
        duration: 0.065 + Math.random() * 0.04,
        freqStart: f + Math.random() * 260,
        freqEnd: f * 0.96,
        gain: (0.055 - idx * 0.005) * vol,
      });
    });
  }

  public playRappel(attach = true): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const bus = this.createVoiceBus(ctx, { reverbMix: 0.2 });

    // Heavy steel carabiner latch clank
    this.playNoiseBurst(ctx, bus, {
      start: now,
      duration: 0.03,
      gain: 0.2,
      filterType: 'bandpass',
      freqStart: attach ? 3200 : 2100,
      q: 3.0,
    });
    // Braided cable tension zip through pulley (noise-based, not sawtooth synth)
    this.playNoiseBurst(ctx, bus, {
      start: now + 0.025,
      duration: 0.16,
      gain: 0.14,
      filterType: 'bandpass',
      freqStart: attach ? 1100 : 2500,
      freqEnd: attach ? 2900 : 750,
      q: 2.4,
    });
    this.playTone(ctx, bus, {
      type: 'sine',
      start: now,
      duration: 0.06,
      freqStart: attach ? 180 : 140,
      freqEnd: 70,
      gain: 0.12,
    });
  }

  public playRappelLaunch(worldPos?: WorldSoundOrigin): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const bus = this.createVoiceBus(ctx, { reverbMix: 0.18, worldPos });

    // Pneumatic grapple-launcher pop
    this.playTone(ctx, bus, {
      type: 'triangle',
      start: now,
      duration: 0.09,
      freqStart: 220,
      freqEnd: 72,
      gain: 0.18,
    });
    // Ascending taut cable whirr
    this.playNoiseBurst(ctx, bus, {
      start: now + 0.02,
      duration: 0.24,
      gain: 0.14,
      filterType: 'bandpass',
      freqStart: 950,
      freqEnd: 3100,
      q: 2.2,
    });
  }

  public playRappelLatch(worldPos?: WorldSoundOrigin): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const bus = this.createVoiceBus(ctx, { reverbMix: 0.24, worldPos });

    // Metallic rooftop grapple hook clang + lock clink
    this.playTone(ctx, bus, {
      type: 'triangle',
      start: now,
      duration: 0.065,
      freqStart: 1480,
      freqEnd: 920,
      gain: 0.16,
    });
    this.playNoiseBurst(ctx, bus, {
      start: now,
      duration: 0.045,
      gain: 0.22,
      filterType: 'bandpass',
      freqStart: 2800,
      freqEnd: 1650,
      q: 3.4,
    });
    this.playTone(ctx, bus, {
      type: 'sine',
      start: now + 0.055,
      duration: 0.08,
      freqStart: 240,
      freqEnd: 95,
      gain: 0.14,
    });
    // Taut braided cable bite & lock settle
    this.playNoiseBurst(ctx, bus, {
      start: now + 0.06,
      duration: 0.09,
      gain: 0.085,
      filterType: 'bandpass',
      freqStart: 1950,
      freqEnd: 2650,
      q: 3.0,
    });
  }

  public playRappelWallStep(sprint = false, worldPos?: WorldSoundOrigin): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const bus = this.createVoiceBus(ctx, { reverbMix: 0.14, worldPos });

    // Hollow exterior siding/facade boot thud
    this.playTone(ctx, bus, {
      type: 'sine',
      start: now,
      duration: sprint ? 0.07 : 0.055,
      freqStart: sprint ? 145 : 122,
      freqEnd: 52,
      gain: sprint ? 0.17 : 0.11,
    });
    this.playNoiseBurst(ctx, bus, {
      start: now,
      duration: sprint ? 0.055 : 0.04,
      gain: sprint ? 0.13 : 0.08,
      filterType: 'bandpass',
      freqStart: sprint ? 620 : 480,
      freqEnd: 240,
      q: 1.5,
    });
    // Subtle braided rope creak & taut nylon pulley slide
    this.playNoiseBurst(ctx, bus, {
      start: now + 0.015,
      duration: sprint ? 0.08 : 0.065,
      gain: sprint ? 0.065 : 0.04,
      filterType: 'bandpass',
      freqStart: sprint ? 1750 : 1550,
      freqEnd: sprint ? 2300 : 1950,
      q: 3.6,
    });
  }

  public playRappelInvert(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const bus = this.createVoiceBus(ctx, { reverbMix: 0.16 });

    // Nylon harness swivel + pulley zip
    this.playNoiseBurst(ctx, bus, {
      start: now,
      duration: 0.18,
      gain: 0.12,
      filterType: 'bandpass',
      freqStart: 900,
      freqEnd: 1850,
      q: 2.0,
    });
    this.playTone(ctx, bus, {
      type: 'triangle',
      start: now + 0.05,
      duration: 0.09,
      freqStart: 320,
      freqEnd: 180,
      gain: 0.08,
    });
  }

  public playWindowBreachCrash(worldPos?: WorldSoundOrigin): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const bus = this.createVoiceBus(ctx, { reverbMix: 0.3, worldPos });

    // Heavy boot impact thump + wood barricade splintering crash
    this.playTone(ctx, bus, {
      type: 'sine',
      start: now,
      duration: 0.16,
      freqStart: 165,
      freqEnd: 38,
      gain: 0.32,
    });
    this.playNoiseBurst(ctx, bus, {
      start: now,
      duration: 0.28,
      gain: 0.34,
      filterType: 'bandpass',
      freqStart: 1450,
      freqEnd: 420,
      q: 1.1,
    });
    // Secondary flying slat clatter
    this.playNoiseBurst(ctx, bus, {
      start: now + 0.09,
      duration: 0.18,
      gain: 0.18,
      filterType: 'highpass',
      freqStart: 1800,
      q: 0.8,
    });
  }

  /**
   * Surface-typed tactical boot footsteps (concrete, wood, metal, glass_debris, gravel)
   * with 3D HRTF and dynamic wall/open-hole acoustic occlusion.
   */
  public playFootstep(
    sprinting = false,
    worldPos?: WorldSoundOrigin,
    surface: SurfaceMaterial = 'concrete'
  ): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const isLocal = !worldPos;
    const v = (sprinting ? 1.38 : 0.95) * (isLocal ? 1.0 : 1.15);
    const pitch = 0.88 + Math.random() * 0.24;

    const bus = this.createVoiceBus(ctx, {
      worldPos,
      pan: isLocal ? (Math.random() - 0.5) * 0.14 : 0,
      reverbMix: isLocal ? 0.18 : 0.24,
      refDistance: 2.6,
      maxDistance: 24,
      rolloff: 1.45,
    });

    const thudFreq =
      surface === 'wood'
        ? 148
        : surface === 'metal'
          ? 240
          : surface === 'gravel'
            ? 95
            : 112;
    const gritFreq =
      surface === 'glass_debris'
        ? 3400
        : surface === 'metal'
          ? 2200
          : surface === 'gravel'
            ? 1750
            : surface === 'wood'
              ? 880
              : sprinting
                ? 1450
                : 1020;

    // Heel strike surface thud
    this.playTone(ctx, bus, {
      type: surface === 'metal' ? 'triangle' : 'sine',
      start: now,
      duration: surface === 'wood' ? 0.075 : 0.055,
      freqStart: thudFreq * pitch,
      freqEnd: surface === 'metal' ? 110 : 36,
      gain: (surface === 'metal' ? 0.095 : 0.085) * v,
    });
    // Sole tread grit / debris crunch
    this.playNoiseBurst(ctx, bus, {
      start: now,
      duration: surface === 'glass_debris' || surface === 'gravel' ? 0.072 : 0.052,
      gain: (surface === 'glass_debris' ? 0.115 : 0.085) * v,
      filterType: 'bandpass',
      freqStart: gritFreq * pitch,
      freqEnd: surface === 'glass_debris' ? 1600 : 340,
      q: surface === 'glass_debris' ? 2.2 : 1.1,
      pink: surface !== 'glass_debris',
    });
    // Subtle toe-off micro-scuff 28ms later
    this.playNoiseBurst(ctx, bus, {
      start: now + 0.026,
      duration: 0.032,
      gain: 0.042 * v,
      filterType: 'bandpass',
      freqStart: (surface === 'metal' ? 2600 : 1900) * pitch,
      freqEnd: 750,
      q: 1.4,
    });
  }

  public playDroneJump(worldPos?: WorldSoundOrigin): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const bus = this.createVoiceBus(ctx, { worldPos, reverbMix: 0.16, maxDistance: 16 });
    this.playTone(ctx, bus, {
      type: 'triangle',
      start: now,
      duration: 0.08,
      freqStart: 240,
      freqEnd: 620,
      gain: 0.14,
    });
    this.playNoiseBurst(ctx, bus, {
      start: now,
      duration: 0.05,
      gain: 0.1,
      filterType: 'bandpass',
      freqStart: 1800,
      freqEnd: 900,
      q: 2.0,
    });
  }

  public playCamSwitch(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const bus = this.createVoiceBus(ctx, { reverbMix: 0.08 });
    this.playNoiseBurst(ctx, bus, {
      start: now,
      duration: 0.028,
      gain: 0.14,
      filterType: 'bandpass',
      freqStart: 2600,
      freqEnd: 1100,
      q: 2.2,
    });
    this.playTone(ctx, bus, {
      type: 'sine',
      start: now + 0.02,
      duration: 0.045,
      freqStart: 980,
      freqEnd: 1240,
      gain: 0.07,
    });
  }

  public playJump(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const bus = this.createVoiceBus(ctx, { reverbMix: 0.14 });

    this.playNoiseBurst(ctx, bus, {
      start: now,
      duration: 0.09,
      gain: 0.1,
      filterType: 'bandpass',
      freqStart: 620,
      freqEnd: 1550,
      q: 1.0,
      pink: true,
    });
    this.playTone(ctx, bus, {
      type: 'sine',
      start: now,
      duration: 0.065,
      freqStart: 115,
      freqEnd: 58,
      gain: 0.09,
    });
  }

  public playLand(intensity = 0.6): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const scale = clamp(intensity, 0.25, 1.35);
    const bus = this.createVoiceBus(ctx, { reverbMix: 0.24 });

    // Heavy dual-boot slam on concrete
    this.playTone(ctx, bus, {
      type: 'sine',
      start: now,
      duration: 0.12,
      freqStart: 122,
      freqEnd: 32,
      gain: 0.22 * scale,
      saturate: true,
    });
    this.playNoiseBurst(ctx, bus, {
      start: now,
      duration: 0.1,
      gain: 0.18 * scale,
      filterType: 'lowpass',
      freqStart: 1250,
      freqEnd: 240,
      pink: true,
    });
    // Tactical plate-carrier gear settle
    this.playNoiseBurst(ctx, bus, {
      start: now + 0.042,
      duration: 0.055,
      gain: 0.07 * scale,
      filterType: 'bandpass',
      freqStart: 2400,
      q: 2.2,
    });
  }

  public playStanceShift(prone = false): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const bus = this.createVoiceBus(ctx, { reverbMix: 0.1 });

    this.playNoiseBurst(ctx, bus, {
      start: now,
      duration: prone ? 0.16 : 0.09,
      gain: prone ? 0.12 : 0.075,
      filterType: 'bandpass',
      freqStart: prone ? 880 : 1220,
      freqEnd: prone ? 380 : 620,
      q: 1.2,
      pink: true,
    });
    if (prone) {
      this.playTone(ctx, bus, {
        type: 'sine',
        start: now + 0.06,
        duration: 0.085,
        freqStart: 96,
        freqEnd: 38,
        gain: 0.1,
      });
    }
  }

  public playLean(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const bus = this.createVoiceBus(ctx, { reverbMix: 0.05 });
    // Crisp tactical shoulder-shift & rifle sling rustle
    this.playNoiseBurst(ctx, bus, {
      start: now,
      duration: 0.052,
      gain: 0.054,
      filterType: 'bandpass',
      freqStart: 1520,
      freqEnd: 860,
      q: 1.5,
      pink: true,
    });
    this.playNoiseBurst(ctx, bus, {
      start: now + 0.018,
      duration: 0.024,
      gain: 0.028,
      filterType: 'bandpass',
      freqStart: 2450,
      q: 2.8,
    });
  }

  /**
   * Subtle tactical rifle shoulder cheek-weld & optic-mount snap when raising/lowering ADS optic.
   */
  public playAds(entering = true): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const bus = this.createVoiceBus(ctx, { pan: 0.12, reverbMix: 0.06 });
    this.playNoiseBurst(ctx, bus, {
      start: now,
      duration: entering ? 0.065 : 0.052,
      gain: entering ? 0.058 : 0.042,
      filterType: 'bandpass',
      freqStart: entering ? 960 : 1560,
      freqEnd: entering ? 1760 : 780,
      q: 1.4,
      pink: true,
    });
    if (entering) {
      this.playNoiseBurst(ctx, bus, {
        start: now + 0.038,
        duration: 0.02,
        gain: 0.048,
        filterType: 'bandpass',
        freqStart: 2950,
        q: 2.8,
      });
      this.playTone(ctx, bus, {
        type: 'triangle',
        start: now + 0.036,
        duration: 0.022,
        freqStart: 1620,
        freqEnd: 1180,
        gain: 0.026,
      });
    }
  }

  /** Tactile hand-plant cloth scuff + boot kick sound for Siege vaulting and ledge mantling. */
  public playVault(isMantle = false): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const bus = this.createVoiceBus(ctx, { reverbMix: 0.14 });
    // Palm plant / grip scuff
    this.playNoiseBurst(ctx, bus, {
      start: now,
      duration: 0.085,
      gain: 0.12,
      filterType: 'bandpass',
      freqStart: isMantle ? 720 : 980,
      freqEnd: 420,
      q: 1.3,
      pink: true,
    });
    // Low kinetic body heave thump
    this.playTone(ctx, bus, {
      type: 'sine',
      start: now + 0.04,
      duration: 0.11,
      freqStart: isMantle ? 115 : 140,
      freqEnd: 46,
      gain: 0.14,
    });
    // Boot scrape / step-up scuff
    this.playNoiseBurst(ctx, bus, {
      start: now + (isMantle ? 0.22 : 0.17),
      duration: 0.09,
      gain: 0.1,
      filterType: 'bandpass',
      freqStart: 1320,
      freqEnd: 580,
      q: 1.5,
      pink: true,
    });
  }

  /** Crisp 3-stage steel-bolting or wooden hammer-nail lock for reinforcements & barricades. */
  public playReinforce(isWood = false, worldPos?: WorldSoundOrigin): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const bus = this.createVoiceBus(ctx, { worldPos, reverbMix: 0.24, maxDistance: 32 });
    if (isWood) {
      [0, 0.085, 0.17].forEach((offset, idx) => {
        this.playNoiseBurst(ctx, bus, {
          start: now + offset,
          duration: 0.038,
          gain: 0.17 - idx * 0.015,
          filterType: 'bandpass',
          freqStart: 640 + idx * 50,
          freqEnd: 270,
          q: 2.2,
        });
      });
    } else {
      // Stage 1: Heavy steel plate pull-up clack
      this.playNoiseBurst(ctx, bus, {
        start: now,
        duration: 0.065,
        gain: 0.18,
        filterType: 'bandpass',
        freqStart: 1650,
        freqEnd: 880,
        q: 2.4,
      });
      // Stage 2: Vertical slide rattle
      this.playNoiseBurst(ctx, bus, {
        start: now + 0.08,
        duration: 0.12,
        gain: 0.12,
        filterType: 'bandpass',
        freqStart: 1200,
        freqEnd: 1950,
        q: 3.2,
      });
      // Stage 3: Hydraulic steel bolt-slam lock
      this.playTone(ctx, bus, {
        type: 'triangle',
        start: now + 0.18,
        duration: 0.18,
        freqStart: 295,
        freqEnd: 88,
        gain: 0.21,
      });
      this.playNoiseBurst(ctx, bus, {
        start: now + 0.19,
        duration: 0.036,
        gain: 0.19,
        filterType: 'bandpass',
        freqStart: 3250,
        q: 4.2,
      });
    }
  }

  /** Dry plaster/drywall punch when a bullet or melee chip opens a soft-wall hole. */
  public playSoftImpact(worldPos?: WorldSoundOrigin): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const bus = this.createVoiceBus(ctx, { worldPos, reverbMix: 0.18, maxDistance: 28 });
    this.playNoiseBurst(ctx, bus, {
      start: now,
      duration: 0.055,
      gain: 0.15,
      filterType: 'bandpass',
      freqStart: 920,
      freqEnd: 340,
      q: 1.8,
      pink: true,
    });
    this.playTone(ctx, bus, {
      type: 'sine',
      start: now,
      duration: 0.055,
      freqStart: 155,
      freqEnd: 62,
      gain: 0.14,
    });
  }

  /** Timber splinter + plaster chunk collapse for shotgun blasts, melee breaks, hatches, and barricades. */
  public playWallChunkBreak(
    kind: 'shotgun' | 'melee' | 'hatch' | 'barricade',
    worldPos?: WorldSoundOrigin
  ): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const bus = this.createVoiceBus(ctx, { worldPos, reverbMix: 0.26, maxDistance: 36 });
    const baseGain = kind === 'hatch' ? 0.26 : kind === 'barricade' ? 0.22 : 0.2;
    this.playNoiseBurst(ctx, bus, {
      start: now,
      duration: 0.14,
      gain: baseGain,
      filterType: 'bandpass',
      freqStart: kind === 'barricade' ? 1450 : 980,
      freqEnd: 240,
      q: 1.3,
      pink: true,
    });
    this.playTone(ctx, bus, {
      type: 'triangle',
      start: now,
      duration: 0.14,
      freqStart: kind === 'hatch' ? 140 : 190,
      freqEnd: 46,
      gain: baseGain * 0.85,
    });
    // Secondary wood/plaster tumble rattle
    this.playNoiseBurst(ctx, bus, {
      start: now + 0.09,
      duration: 0.11,
      gain: baseGain * 0.55,
      filterType: 'bandpass',
      freqStart: 1900,
      freqEnd: 620,
      q: 2.0,
    });
  }

  /** Sharp metallic ping + ring when shots or soft charges bounce off reinforced steel. */
  public playSteelRicochet(worldPos?: WorldSoundOrigin): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const bus = this.createVoiceBus(ctx, { worldPos, reverbMix: 0.22, maxDistance: 34 });
    this.playTone(ctx, bus, {
      type: 'triangle',
      start: now,
      duration: 0.16,
      freqStart: 2480,
      freqEnd: 1720,
      gain: 0.14,
    });
    this.playNoiseBurst(ctx, bus, {
      start: now,
      duration: 0.028,
      gain: 0.16,
      filterType: 'bandpass',
      freqStart: 3600,
      q: 4.5,
    });
  }

  /** Sizzling thermic spark burn for hard-breach charges. */
  public playThermicBurn(worldPos?: WorldSoundOrigin): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const bus = this.createVoiceBus(ctx, { worldPos, reverbMix: 0.2, maxDistance: 34 });
    this.playNoiseBurst(ctx, bus, {
      start: now,
      duration: 0.42,
      gain: 0.14,
      filterType: 'highpass',
      freqStart: 2600,
      freqEnd: 4200,
      q: 1.6,
    });
    this.playTone(ctx, bus, {
      type: 'sawtooth',
      start: now,
      duration: 0.35,
      freqStart: 118,
      freqEnd: 88,
      gain: 0.06,
    });
  }

  /** CQB rifle-butt bash whoosh + solid thud. */
  public playMelee(worldPos?: WorldSoundOrigin): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const bus = this.createVoiceBus(ctx, { worldPos, reverbMix: 0.16, maxDistance: 20 });
    this.playNoiseBurst(ctx, bus, {
      start: now,
      duration: 0.11,
      gain: 0.16,
      filterType: 'bandpass',
      freqStart: 1650,
      freqEnd: 340,
      q: 1.1,
      pink: true,
    });
    this.playTone(ctx, bus, {
      type: 'sine',
      start: now + 0.035,
      duration: 0.09,
      freqStart: 160,
      freqEnd: 52,
      gain: 0.2,
    });
  }

  /** Iconic sharp R6 Siege 1-tap headshot helmet crunch + crystalline ping + tight impact thump. */
  public playHeadshot(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const bus = this.createVoiceBus(ctx, { reverbMix: 0.12 });
    // Visceral helmet-crunch transient
    this.playNoiseBurst(ctx, bus, {
      start: now,
      duration: 0.046,
      gain: 0.25,
      filterType: 'bandpass',
      freqStart: 3900,
      freqEnd: 1550,
      q: 1.8,
      saturate: true,
    });
    // Tight sub-impact punch
    this.playTone(ctx, bus, {
      type: 'sine',
      start: now,
      duration: 0.065,
      freqStart: 185,
      freqEnd: 56,
      gain: 0.16,
    });
    this.playTone(ctx, bus, {
      type: 'triangle',
      start: now,
      duration: 0.11,
      freqStart: 2040,
      freqEnd: 1360,
      gain: 0.17,
    });
    this.playTone(ctx, bus, {
      type: 'sine',
      start: now + 0.014,
      duration: 0.145,
      freqStart: 2780,
      freqEnd: 2480,
      gain: 0.12,
    });
  }

  /** Clean tactical Yellow Ping / Red Cam Scan radio chirp. */
  public playPing(isRed = false): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const bus = this.createVoiceBus(ctx, { reverbMix: 0.08 });
    this.playTone(ctx, bus, {
      type: 'sine',
      start: now,
      duration: 0.08,
      freqStart: isRed ? 1180 : 1480,
      freqEnd: isRed ? 1620 : 1760,
      gain: 0.11,
    });
    if (isRed) {
      this.playTone(ctx, bus, {
        type: 'triangle',
        start: now + 0.085,
        duration: 0.09,
        freqStart: 1520,
        freqEnd: 1920,
        gain: 0.09,
      });
    }
  }

  /** Original mechanical latch + rising tone on defuser pickup. */
  public playDefuserPickup(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const bus = this.createVoiceBus(ctx, { reverbMix: 0.08 });
    this.playNoiseBurst(ctx, bus, {
      start: now,
      duration: 0.045,
      gain: 0.14,
      filterType: 'bandpass',
      freqStart: 1900,
      freqEnd: 1100,
      q: 2.0,
    });
    this.playTone(ctx, bus, {
      type: 'triangle',
      start: now + 0.03,
      duration: 0.11,
      freqStart: 620,
      freqEnd: 940,
      gain: 0.1,
    });
  }

  /** Original metallic thud on dropping the defuser case. */
  public playDefuserDrop(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const bus = this.createVoiceBus(ctx, { reverbMix: 0.14 });
    this.playTone(ctx, bus, {
      type: 'sine',
      start: now,
      duration: 0.09,
      freqStart: 155,
      freqEnd: 58,
      gain: 0.16,
    });
    this.playNoiseBurst(ctx, bus, {
      start: now + 0.015,
      duration: 0.06,
      gain: 0.12,
      filterType: 'bandpass',
      freqStart: 1100,
      freqEnd: 480,
      q: 1.5,
    });
  }

  /** Rhythmic post-plant defuser beacon pulse (accelerates in final 10s). */
  public playDefuserBeep(urgent = false, worldPos?: WorldSoundOrigin): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const bus = this.createVoiceBus(ctx, { worldPos, reverbMix: 0.2, maxDistance: 36 });
    this.playTone(ctx, bus, {
      type: 'sine',
      start: now,
      duration: urgent ? 0.065 : 0.09,
      freqStart: urgent ? 1980 : 1480,
      freqEnd: urgent ? 1860 : 1420,
      gain: urgent ? 0.13 : 0.09,
    });
  }

  /** Crisp intel lock-on chime when attackers locate hidden bomb sites. */
  public playSitesDiscovered(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const bus = this.createVoiceBus(ctx, { reverbMix: 0.12 });
    [740, 1110, 1480].forEach((freq, idx) => {
      this.playTone(ctx, bus, {
        type: 'triangle',
        start: now + idx * 0.075,
        duration: 0.12,
        freqStart: freq,
        freqEnd: freq * 1.02,
        gain: 0.09,
      });
    });
  }

  /** Original round end musical sting (victory chord vs defeat drop). */
  public playRoundSting(won: boolean): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const bus = this.createVoiceBus(ctx, { reverbMix: 0.28 });
    const notes = won ? [330, 440, 659] : [293, 246, 196];
    notes.forEach((freq, idx) => {
      this.playTone(ctx, bus, {
        type: 'triangle',
        start: now + idx * 0.09,
        duration: 0.32,
        freqStart: freq,
        freqEnd: won ? freq * 1.01 : freq * 0.97,
        gain: 0.11,
      });
    });
  }

  /** Operator ban lock-in thud. */
  public playBanLock(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const bus = this.createVoiceBus(ctx, { reverbMix: 0.18 });
    this.playTone(ctx, bus, {
      type: 'sine',
      start: now,
      duration: 0.18,
      freqStart: 130,
      freqEnd: 48,
      gain: 0.22,
    });
    this.playNoiseBurst(ctx, bus, {
      start: now,
      duration: 0.055,
      gain: 0.16,
      filterType: 'bandpass',
      freqStart: 2200,
      freqEnd: 900,
      q: 2.2,
    });
  }
}

export const soundEngine = new SoundEngine();
