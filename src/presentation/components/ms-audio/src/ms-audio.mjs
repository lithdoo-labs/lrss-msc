import {level, soundBytes, MsAudioMixer} from './ms-audio-mixer.mjs';

export class MsAudio extends (globalThis.HTMLElement ?? class {}) {
  voices = new Map();
  seen = new Set();
  clips = new Map();
  sceneGain = 1;
  static observedAttributes = ['volume', 'group', 'loop'];

  receiveRenderContext(context) {
    if (context !== this.context) this.dispose();
    this.context = context;
    this.mount();
  }

  receiveRenderData(data) {
    // Replacing a render domain may re-deliver identical track and clip references.
    const identity = JSON.stringify(data);
    if (this.identity !== identity && this.output && this.data?.track && data.track &&
        this.data.followScene === data.followScene) {
      this.identity = identity;
      this.data = data;
      void this.replaceMusic(data.track);
      return;
    }
    if (this.identity !== identity) this.dispose();
    this.identity = identity;
    this.data = data;
    this.mount();
  }

  connectedCallback() { this.mount(); }
  disconnectedCallback() {
    queueMicrotask(() => {
      if (!this.isConnected || this.parentElement !== this.mixer) this.dispose();
    });
  }
  attributeChangedCallback() {
    if (!this.output) return;
    this.updateGain();
    this.output.disconnect();
    this.output.connect(this.mixer.group(this.getAttribute('group') ?? 'default'));
    if (this.music) this.music.loop = this.getAttribute('loop') === 'true';
  }

  updateGain() {
    const gain = this.output.gain;
    const value = level(Number(this.getAttribute('volume') ?? 1)) * this.sceneGain;
    if (!this.sceneListener) {
      gain.value = value;
      return;
    }
    // Smooth the steps between display frames on the audio clock. Black is immediate.
    const now = this.mixer.audio.currentTime;
    gain.cancelScheduledValues(now);
    if (!value) gain.setValueAtTime(0, now);
    else {
      gain.setValueAtTime(gain.value, now);
      gain.linearRampToValueAtTime(value, now + 0.008);
    }
  }

  followScene(root) {
    // The mixer may mount before its sibling viewport. Start silent until the reveal.
    this.sceneListener = new AbortController();
    root.addEventListener('ms-scene-visibility', event => {
      if (event.target.parentElement !== root || event.target.localName !== 'ms-viewport-frame') return;
      this.setSceneGain(event.detail);
    }, {signal: this.sceneListener.signal});
    this.setSceneGain(root.querySelector(':scope > ms-viewport-frame')?.sceneVisibility ?? 0);
  }

  setSceneGain(value) {
    const previous = this.sceneGain;
    this.sceneGain = level(value);
    this.updateGain();
    if (!this.sceneGain) {
      this.music?.pause();
      if (this.music) this.dataset.state = 'paused';
    } else if (!previous) this.playMusic();
  }

  mount() {
    if (!this.isConnected || !this.context || !this.data) return;
    const mixer = this.parentElement;
    if (this.mixer === mixer) return;
    if (this.mixer) this.dispose();
    if (!mixer?.audio) return;
    this.mixer = mixer;
    this.output = mixer.audio.createGain();
    this.attributeChangedCallback();
    this.paused = false;
    this.dataset.state = 'loading';
    const output = this.output;
    if (this.data.track) {
      if (this.data.followScene) this.followScene(mixer.parentElement);
      this.loadMusic(this.data.track, output);
      return;
    }
    for (const [name, ref] of Object.entries(this.data.clips ?? {})) {
      const lease = mixer.acquire(ref, this.context.resources);
      this.clips.set(name, lease);
    }
    Promise.all([...this.clips.values()].map(lease => lease.promise)).then(() => {
      if (this.output === output) this.dataset.state = 'ready';
    }, () => {
      if (this.output === output) this.fail('error', 'decode');
    });
  }

  fail(state, key) {
    if (this.dataset.state !== state) this.mixer?.report(state, key);
    this.dataset.state = state;
  }

  // Keep the current track connected until the candidate can play. The candidate's
  // media source is disconnected during play(), so it cannot overlap the old track.
  async replaceMusic(ref) {
    const request = this.replacement = {};
    const current = () => this.replacement === request && this.isConnected && this.output;
    let audio, stream;
    try {
      const bytes = await soundBytes(this.context.resources,ref);
      if (!current()) return;
      audio = new Audio();
      audio.loop = this.getAttribute('loop') === 'true';
      audio.src = URL.createObjectURL(new Blob([bytes],{type:'audio/mpeg'}));
      stream = this.mixer.audio.createMediaElementSource(audio);
      if (this.sceneGain && !this.paused && !this.ownerDocument.hidden) {
        this.mixer.resume();
        await audio.play();
      }
      if (!current()) return;
      if (!this.sceneGain || this.paused || this.ownerDocument.hidden) audio.pause();
      const old = this.music;
      this.stream?.disconnect();
      if (old) this.retireMusic(old);
      this.music = audio;
      this.stream = stream;
      stream.connect(this.output);
      this.dataset.track = ref.key;
      this.dataset.state = audio.paused ? 'paused' : 'playing';
      this.musicLoad = null;
    } catch (error) {
      if (current()) this.mixer.report(error.name==='NotAllowedError'?'blocked':'error',ref.key);
    } finally {
      if (audio && this.music !== audio) {
        stream?.disconnect();
        this.retireMusic(audio);
      }
    }
  }

  retireMusic(audio) {
    audio.pause();
    URL.revokeObjectURL(audio.src);
    audio.removeAttribute('src');
    audio.load();
  }

  async loadMusic(ref, output) {
    const load = this.musicLoad = {};
    this.dataset.track = ref.key;
    try {
      const bytes = await soundBytes(this.context.resources, ref);
      if (output !== this.output || this.musicLoad !== load || !this.isConnected) return;
      const audio = this.music = new Audio();
      audio.loop = this.getAttribute('loop') === 'true';
      audio.src = URL.createObjectURL(new Blob([bytes], {type: 'audio/mpeg'}));
      this.stream = this.mixer.audio.createMediaElementSource(audio);
      this.stream.connect(output);
      if (this.sceneGain) this.playMusic();
      else this.dataset.state = 'paused';
    } catch {
      if (output === this.output && this.musicLoad === load) this.fail('error', ref.key);
    }
  }

  async playMusic() {
    const audio = this.music;
    if (!audio || !this.sceneGain || this.paused || this.ownerDocument.hidden || !audio.paused) return;
    try {
      this.mixer.resume();
      await audio.play();
      if (this.music === audio && !audio.paused) this.dataset.state = 'playing';
    } catch (err) {
      if (audio === this.music && audio.paused && this.sceneGain && !this.paused && !this.ownerDocument.hidden)
        this.fail(err.name === 'NotAllowedError' ? 'blocked' : 'error', this.dataset.track);
    }
  }

  receiveRenderEvent({name, data}) {
    if (!this.output) return;
    switch (name) {
      case 'play': this.play(data); break;
      case 'stop': this.stop(data.eventId); break;
      case 'stopAll':
        this.suspend();
        if (this.music) {
          this.paused = true;
          this.music.currentTime = 0;
        }
        break;
      case 'pause':
        this.paused = true;
        this.music?.pause();
        if (this.music) this.dataset.state = 'paused';
        for (const voice of this.voices.values()) this.detach(voice);
        break;
      case 'resume':
        this.paused = false;
        this.playMusic();
        for (const [id, voice] of this.voices) {
          if (voice.buffer && !voice.source) this.startVoice(id, voice);
        }
        break;
    }
  }

  async play({clip, eventId, volume} = {}) {
    const lease = this.clips.get(clip);
    if (!lease || typeof eventId !== 'string' || !eventId || this.seen.has(eventId) || this.paused || this.ownerDocument.hidden) return;
    if (this.voices.has(eventId)) return;
    this.seen.add(eventId);
    if (this.seen.size > 256) this.seen.delete(this.seen.values().next().value);
    const mixer = this.mixer;
    if (mixer.audio.state !== 'running') {
      mixer.resume();
      this.fail('blocked', clip);
      return;
    }
    const limit = this.data.maxVoices;
    if (Number.isInteger(limit) && limit > 0 && this.voices.size >= limit)
      this.stop(this.voices.keys().next().value);
    const voice = {clip, offset: 0, volume: level(volume)};
    this.voices.set(eventId, voice);
    try {
      const buffer = await lease.promise;
      if (this.voices.get(eventId) !== voice) return;
      voice.buffer = buffer;
      if (!this.paused) this.startVoice(eventId, voice);
    } catch {
      if (this.voices.get(eventId) !== voice) return;
      this.stop(eventId);
      this.fail('error', clip);
    }
  }

  startVoice(eventId, voice) {
    const {audio} = this.mixer;
    if (audio.state !== 'running' || !this.isConnected || voice.offset >= voice.buffer.duration) return this.stop(eventId);
    try {
      const source = voice.source = audio.createBufferSource();
      const gain = voice.gain = audio.createGain();
      source.buffer = voice.buffer;
      gain.gain.value = voice.volume;
      source.connect(gain);
      gain.connect(this.output);
      source.onended = () => this.stop(eventId);
      voice.started = audio.currentTime;
      source.start(0, voice.offset);
      this.dataset.state = 'ready';
      this.dataset.lastClip = voice.clip;
      this.dataset.plays = String(Number(this.dataset.plays ?? 0) + 1);
    } catch {
      this.stop(eventId);
      this.fail('error', voice.clip);
    }
  }

  stop(id) {
    const voice = this.voices.get(id);
    if (!voice) return;
    this.voices.delete(id);
    this.detach(voice);
  }

  detach(voice) {
    if (!voice.source) return;
    voice.source.onended = null;
    if (voice.started !== undefined) {
      // The parent mixer can close before the child's disconnect microtask.
      const audio = voice.source.context ?? this.mixer?.audio;
      if (audio) voice.offset += audio.currentTime - voice.started;
      voice.source.stop();
    }
    voice.source.disconnect();
    voice.gain?.disconnect();
    voice.source = voice.gain = null;
    voice.started = undefined;
  }

  suspend() {
    this.music?.pause();
    if (this.music) this.dataset.state = 'paused';
    for (const id of this.voices.keys()) this.stop(id);
  }

  dispose() {
    this.replacement = this.musicLoad = null;
    this.sceneListener?.abort();
    this.sceneListener = null;
    this.sceneGain = 1;
    this.suspend();
    this.stream?.disconnect();
    if (this.music) this.retireMusic(this.music);
    for (const lease of this.clips.values()) lease.release();
    this.clips.clear();
    this.seen.clear();
    this.output?.disconnect();
    this.stream = this.music = this.output = this.mixer = null;
    delete this.dataset.track;
  }
}

if (globalThis.customElements) {
  customElements.define('ms-audio-mixer', MsAudioMixer);
  customElements.define('ms-audio', MsAudio);
}
