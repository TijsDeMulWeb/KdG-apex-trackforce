import { profile } from './save'
import type { Driver } from './simVehicle'
import { clamp } from './types'

type Cue = 'hover' | 'click' | 'count' | 'go' | 'finish' | 'lap'
const freq = (midi: number) => 440 * 2 ** ((midi - 69) / 12)
const pulse = 60 / 112 / 4
// Two bars per chord. The last three pitches are the upper voicing.
const chords = [
  [38, 53, 57, 64, 69],
  [34, 53, 57, 62, 69],
  [41, 52, 57, 60, 67],
  [36, 52, 55, 62, 67],
  [38, 53, 57, 60, 64],
  [34, 53, 57, 62, 65],
  [41, 52, 57, 60, 69],
  [36, 50, 55, 59, 64],
]
const muted: ControlsMix = { volume: 0, music: 0 }
type ControlsMix = { volume: number; music: number }

/**
 * An exhaust cycle spans two crank rotations. Sum the harmonics of individual
 * combustion pulses with slightly uneven timing, alternating banks and diminishing
 * high-frequency energy. Web Audio bandlimits the resulting wave as the revs rise.
 */
function exhaust(ctx: AudioContext, cylinders: number) {
  const real = new Float32Array(97),
    imag = new Float32Array(97)
  for (let n = 1; n < real.length; n++) {
    const scale = 1 / (1 + (n / cylinders) ** 1.7)
    for (let c = 0; c < cylinders; c++) {
      const bank = c % 2 ? 1 : -1
      const time = (c + 0.032 * bank + 0.061 * Math.sin(5.24 * c)) / cylinders
      const weight = ((1 + 0.34 * bank + 0.18 * Math.cos(2.48 * c)) * scale) / cylinders
      real[n] += Math.cos(2 * Math.PI * time * n) * weight
      imag[n] -= Math.sin(2 * Math.PI * time * n) * weight
    }
  }
  imag[2] += 0.29
  imag[4] += 0.17
  return ctx.createPeriodicWave(real, imag)
}

function noiseBuffer(ctx: AudioContext) {
  const buffer = ctx.createBuffer(2, Math.round(ctx.sampleRate * 3.71), ctx.sampleRate)
  let state = 173
  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch)
    for (let i = 0; i < data.length; i++) {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0
      data[i] = state / 2147483648 - 1
    }
  }
  return buffer
}

/** Reusable, filtered stereo noise layer for rolling noise, air, spray and tyres. */
function layer(ctx: AudioContext, buffer: AudioBuffer, output: AudioNode, q: number, offset: number) {
  const filter = new BiquadFilterNode(ctx, { type: 'bandpass', Q: q })
  const level = new GainNode(ctx, { gain: 0 })
  const source = new AudioBufferSourceNode(ctx, { buffer, loop: true })
  source.connect(filter).connect(level).connect(output)
  source.start(0, offset)
  return (time: number, hz: number, value: number) => {
    filter.frequency.setTargetAtTime(hz, time, 0.06)
    level.gain.setTargetAtTime(value, time, 0.055)
  }
}

class Mixer {
  private ctx: AudioContext
  private master: GainNode
  private bus: DynamicsCompressorNode
  private music: GainNode
  private race: GainNode
  private echo: DelayNode
  private buffer: AudioBuffer
  private voices: PeriodicWave[]
  private motor: OscillatorNode
  private throttle: GainNode
  private filter: BiquadFilterNode
  private road: ReturnType<typeof layer>
  private wind: ReturnType<typeof layer>
  private tyres: ReturnType<typeof layer>
  private spray: ReturnType<typeof layer>
  private intake: ReturnType<typeof layer>
  private jet: ReturnType<typeof layer>
  private boosting = false
  private gear = 1
  private previous: Driver | null = null
  private lastHit = 0
  private lastHover = 0
  private nextBeat = 0
  private beat = 0
  private mixTime = -1
  private rumbleUntil = 0

  constructor(ctx: AudioContext) {
    this.ctx = ctx
    this.buffer = noiseBuffer(ctx)
    this.master = new GainNode(ctx, { gain: 0 })
    this.bus = new DynamicsCompressorNode(ctx, {
      threshold: -9,
      knee: 6,
      ratio: 6,
      attack: 0.003,
      release: 0.14,
    })
    this.bus.connect(this.master).connect(ctx.destination)
    this.music = new GainNode(ctx, { gain: 0 })
    this.race = new GainNode(ctx, { gain: 0 })
    this.music.connect(this.bus)
    this.race.connect(this.bus)
    this.echo = new DelayNode(ctx, { delayTime: pulse * 3 })
    const feedback = new GainNode(ctx, { gain: 0.32 })
    this.echo.connect(new BiquadFilterNode(ctx, { frequency: 2800 })).connect(feedback)
    feedback.connect(this.echo)
    feedback.connect(this.music)

    this.voices = [8, 6, 10].map((n) => exhaust(ctx, n))
    this.motor = new OscillatorNode(ctx, { frequency: 9, periodicWave: this.voices[0] })
    this.throttle = new GainNode(ctx, { gain: 0 })
    this.filter = new BiquadFilterNode(ctx, { frequency: 1100, type: 'lowpass', Q: -1 })
    const resonance = new BiquadFilterNode(ctx, { frequency: 176, type: 'peaking', Q: 0.9, gain: 3 })
    this.motor.connect(this.filter).connect(resonance).connect(this.throttle).connect(this.race)
    this.motor.start()
    this.road = layer(ctx, this.buffer, this.race, 0.6, 0)
    this.wind = layer(ctx, this.buffer, this.race, 0.45, 0.73)
    this.spray = layer(ctx, this.buffer, this.race, 0.65, 2.1)
    this.tyres = layer(ctx, this.buffer, this.race, 13, 1.63)
    this.intake = layer(ctx, this.buffer, this.race, 2.8, 1.09)
    this.jet = layer(ctx, this.buffer, this.race, 1.8, 2.57)
  }

  private tone(
    dest: AudioNode,
    t: number,
    hz: number,
    duration: number,
    gain: number,
    type: OscillatorType = 'sine',
    end = hz,
    attack = 0.005,
    delay = false
  ) {
    const source = new OscillatorNode(this.ctx, { type, frequency: hz })
    const env = new GainNode(this.ctx, { gain: 0 })
    if (hz !== end) source.frequency.exponentialRampToValueAtTime(end, t + duration * 0.68)
    env.gain.setValueAtTime(0, t)
    env.gain.linearRampToValueAtTime(gain, t + attack)
    env.gain.exponentialRampToValueAtTime(0.00001, t + duration)
    source.connect(env).connect(dest)
    if (delay) env.connect(this.echo)
    source.start(t)
    source.stop(t + duration + 0.01)
  }

  private burst(dest: AudioNode, t: number, hz: number, duration: number, gain: number, q = 0.7, pan = 0) {
    const source = new AudioBufferSourceNode(this.ctx, { buffer: this.buffer })
    const band = new BiquadFilterNode(this.ctx, { type: 'bandpass', frequency: hz, Q: q })
    const env = new GainNode(this.ctx, { gain: 0 })
    const panner = new StereoPannerNode(this.ctx, { pan })
    source.connect(band).connect(env).connect(panner).connect(dest)
    env.gain.setValueAtTime(0, t)
    env.gain.linearRampToValueAtTime(gain, t + 0.003)
    env.gain.exponentialRampToValueAtTime(0.00001, t + duration)
    source.start(t, t % 2.25)
    source.stop(t + duration + 0.01)
  }

  play(event: Cue) {
    const t = this.ctx.currentTime
    const out = this.bus
    if (event === 'hover') {
      if (t - this.lastHover < 0.043) return
      this.lastHover = t
      this.tone(out, t, 1280, 0.065, 0.046, 'sine', 960)
    } else if (event === 'click') {
      this.burst(out, t, 2800, 0.085, 0.14)
      this.tone(out, t, 310, 0.13, 0.12, 'sine', 132)
      this.tone(out, t + 0.023, 882, 0.16, 0.07)
    } else if (event === 'count' || event === 'go') {
      const high = event === 'go'
      this.tone(out, t, high ? 1175 : 587, high ? 0.83 : 0.42, 0.24, 'triangle')
      this.tone(out, t, high ? 2350 : 1175, 0.27, 0.048)
    } else {
      const notes = event === 'finish' ? [62, 69, 74, 77, 81] : [74, 81]
      notes.forEach((note, i) => {
        this.tone(out, t + 0.089 * i, freq(note), 0.89, 0.18, 'triangle')
        this.tone(out, t + 0.089 * i, freq(note) * 2.005, 0.76, 0.043)
      })
    }
  }

  /** Schedule to the audio clock, independent of the rendering frame rate. */
  private score(t: number, step: number) {
    const chord = chords[Math.floor(step / 32) % chords.length]
    const i = step % 16,
      bar = Math.floor(step / 16)
    if (step % 32 === 0) {
      for (let n = 1; n < chord.length; n++) {
        const f = freq(chord[n])
        const pan = new StereoPannerNode(this.ctx, { pan: n % 2 ? -0.61 : 0.61 })
        pan.connect(this.music)
        this.tone(pan, t, f, pulse * 43, 0.061, 'triangle', f * 0.996, 0.48)
        this.tone(pan, t, f * 1.003, pulse * 45, 0.033, 'sine', f * 1.008, 0.72)
      }
    }
    const root = freq(chord[0])
    if (i === 0 || i === 6 || i === 10 || i === 14) {
      this.tone(this.music, t, root, i === 0 ? 1.48 : 0.86, 0.19, 'triangle', root, 0.032)
      this.tone(this.music, t, root * 0.5, 0.96, 0.115)
    }
    if (i === 0 || i === 8 || (i === 11 && bar % 2 === 1)) {
      this.tone(this.music, t, 131, 0.46, 0.37, 'sine', 39, 0.003)
      this.burst(this.music, t, 1080, 0.032, 0.19)
    }
    if (i === 4 || i === 12) {
      this.burst(this.music, t, 1800, 0.42, 0.244)
      this.tone(this.music, t, 186, 0.182, 0.088, 'sine', 125)
    }
    if (i % 4 === 2 || (bar % 2 && i === 15)) this.burst(this.music, t, 8900, 0.16, 0.098, 1.2, 0.32)
    const note = (bar % 2 ? [4, 0, 2, 3, 0, 0, 1, 0] : [0, 2, 3, 0, 4, 0, 3, 2])[i / 2]
    if (note) {
      const f = freq(chord[note] + (bar % 4 === 3 ? 12 : 0))
      this.tone(this.music, t, f, 0.71, 0.103, 'triangle', f, 0.013, true)
      this.tone(this.music, t, f * 2, 0.3, 0.029, 'sine', f * 2, 0.007, true)
    }
  }

  update(d: Driver | null, paused: boolean) {
    const t = this.ctx.currentTime
    if (t - this.mixTime < 0.009 && d === this.previous) return
    this.mixTime = t
    const mix = profile.mute ? muted : profile
    const music = !d && !paused ? clamp(mix.music, 0, 1) : 0
    this.master.gain.setTargetAtTime(clamp(mix.volume, 0, 1), t, 0.014)
    this.music.gain.setTargetAtTime(music, t, music ? 0.23 : 0.1)
    this.race.gain.setTargetAtTime(d && !paused ? 1 : 0, t, 0.055)
    if (music > 0) {
      if (this.nextBeat < t) this.nextBeat = t + 0.014
      while (this.nextBeat < t + 0.26) {
        this.score(this.nextBeat, this.beat++)
        this.nextBeat += pulse
      }
    } else {
      this.nextBeat = 0
      this.beat = 0
    }
    if (!d) {
      this.previous = null
      return
    }
    if (d !== this.previous) {
      this.motor.setPeriodicWave(this.voices[d.car])
      this.boosting = false
      this.gear = d.gear
      this.previous = d
    }
    if (paused) return
    if (d.gear !== this.gear) {
      this.gear = d.gear
      this.rumbleUntil = t + 0.077
      this.burst(this.race, t, 1260, 0.23, 0.27)
      this.tone(this.race, t, 142, 0.21, 0.24, 'triangle', 56)
    }
    if (d.impact > 0.085 && t - this.lastHit > 0.35) {
      this.lastHit = t
      const pan = d.impactSide * 0.52,
        strength = d.impact
      this.burst(this.race, t, 430, 0.52, strength * 1.9, 0.49, pan)
      this.burst(this.race, t + 0.018, 3100, 0.65, strength * 0.8, 1.2, pan)
      this.tone(this.race, t, 156, 0.41, strength * 0.52, 'triangle', 43)
    }
    const rpm = d.rpm,
      load = d.throttle,
      speed = clamp(Math.abs(d.speed) / 70, 0, 1.3)
    const rolling = d.grounded ? speed : 0,
      slip = d.grounded ? d.slip : 0
    const rpmFraction = rpm / 8200
    if (this.boosting !== d.boosting) {
      this.boosting = d.boosting
      if (this.boosting) {
        this.burst(this.race, t, 1590, 0.59, 0.54)
        this.tone(this.race, t, 64, 0.56, 0.23, 'sine', 175)
        this.tone(this.race, t, 422, 0.82, 0.065, 'sine', 1520, 0.13)
      } else {
        this.burst(this.race, t, 2800, 0.34, 0.29, 1.3)
      }
    }
    this.jet(t, 780 + 1200 * speed + 70 * Math.sin(t * 15), d.boosting ? 0.62 : 0)
    const flutter = (1 - rpmFraction) * 0.008 * (Math.sin(t * 21) + 0.4 * Math.sin(t * 43))
    this.motor.frequency.setTargetAtTime((rpm / 120) * (1 + flutter), t, 0.024)
    this.filter.frequency.setTargetAtTime(420 + rpm * 0.16 + load * 1850, t, 0.058)
    this.throttle.gain.setTargetAtTime(
      (0.23 + load * 0.21 + rpmFraction * 0.1) * (t < this.rumbleUntil ? 0.37 : 1),
      t,
      0.03
    )
    this.intake(t, 325 + rpm * 0.18, (0.067 + load * 0.24) * (0.5 + rpmFraction))
    this.wind(t, 260 + speed * 420, 0.04 + speed * speed * 0.49)
    this.road(t, 123 + rolling * 140, rolling * (d.offroad ? 1.38 : d.gravel ? 1.05 : 0.52))
    this.spray(t, d.gravel ? 1510 : 3400, d.wet || d.gravel || d.offroad ? rolling * 0.31 : 0)
    this.tyres(t, 1020 + slip * 380 + 55 * Math.sin(61 * t), slip * (d.gravel ? 0.71 : 1.55))
  }
}

/** Audio starts only in response to a gesture. A missing or blocked device is non-fatal. */
export class Sound {
  private context?: AudioContext
  private mixer?: Mixer
  unlock() {
    if (typeof AudioContext === 'undefined') return
    if (!this.context) {
      try {
        this.context = new AudioContext({ latencyHint: 'interactive' })
        this.mixer = new Mixer(this.context)
      } catch {
        return
      }
    }
    if (this.context.state === 'suspended') void this.context.resume().catch(() => {})
  }
  tick(player: Driver | null, paused: boolean) {
    this.mixer?.update(player, paused)
  }
  play(event: Cue) {
    if (!profile.mute) this.mixer?.play(event)
  }
}
