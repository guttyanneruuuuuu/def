// ===== Lightweight procedural sound (WebAudio, zero assets) =====
// Generates all SFX/music on the fly so there are no files to load.

export class Sound {
  constructor(){
    this.ctx = null;
    this.master = null;
    this.musicGain = null;
    this.enabled = true;
    this.muted = false;
    this._musicNodes = [];
    this._musicTimer = null;
  }

  _ensure(){
    if(this.ctx) return;
    try{
      const AC = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.9;
      this.master.connect(this.ctx.destination);
      this.musicGain = this.ctx.createGain();
      this.musicGain.gain.value = 0.0;
      this.musicGain.connect(this.master);
    }catch(e){ this.enabled = false; }
  }

  // must be called from a user gesture
  resume(){
    this._ensure();
    if(this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
  }

  setMuted(m){
    this.muted = m;
    if(this.master) this.master.gain.value = m ? 0 : 0.9;
  }

  _now(){ return this.ctx.currentTime; }

  _tone({freq=440, type='sine', dur=0.15, vol=0.3, attack=0.005, decay=null, slideTo=null, delay=0}){
    if(!this.enabled || this.muted) return;
    this._ensure(); if(!this.ctx) return;
    const t0 = this._now() + delay;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if(slideTo){ osc.frequency.exponentialRampToValueAtTime(Math.max(1,slideTo), t0+dur); }
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0+attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t0+dur);
    osc.connect(g); g.connect(this.master);
    osc.start(t0); osc.stop(t0+dur+0.02);
  }

  _noise({dur=0.2, vol=0.3, filterFreq=1200, filterQ=1, delay=0}){
    if(!this.enabled || this.muted) return;
    this._ensure(); if(!this.ctx) return;
    const t0 = this._now() + delay;
    const len = Math.floor(this.ctx.sampleRate * dur);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for(let i=0;i<len;i++) data[i] = (Math.random()*2-1) * (1 - i/len);
    const src = this.ctx.createBufferSource(); src.buffer = buf;
    const filt = this.ctx.createBiquadFilter();
    filt.type='bandpass'; filt.frequency.value=filterFreq; filt.Q.value=filterQ;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0+dur);
    src.connect(filt); filt.connect(g); g.connect(this.master);
    src.start(t0); src.stop(t0+dur+0.02);
  }

  // ---- game SFX ----
  uiTap(){ this._tone({freq:520, type:'triangle', dur:0.08, vol:0.18, slideTo:680}); }
  uiBack(){ this._tone({freq:380, type:'triangle', dur:0.1, vol:0.16, slideTo:260}); }

  charge(power){
    // soft rising blip while charging (call sparingly)
    this._tone({freq:300+power*500, type:'sine', dur:0.05, vol:0.05});
  }

  launch(power){
    // whoosh: descending noise + tone
    this._noise({dur:0.18, vol:0.18+power*0.12, filterFreq:600+power*1400, filterQ:0.8});
    this._tone({freq:520+power*300, type:'square', dur:0.12, vol:0.1, slideTo:180});
  }

  hit(strength){
    const s = Math.min(1, strength/16);
    this._tone({freq:160+s*120, type:'square', dur:0.09, vol:0.12+s*0.18, slideTo:80});
    this._noise({dur:0.08, vol:0.1+s*0.15, filterFreq:300, filterQ:0.6});
  }

  knockout(){
    // satisfying "pa!" + falling tone
    this._tone({freq:880, type:'square', dur:0.1, vol:0.22, slideTo:1200});
    this._tone({freq:300, type:'sawtooth', dur:0.5, vol:0.18, slideTo:60, delay:0.05});
    this._noise({dur:0.3, vol:0.18, filterFreq:800, delay:0.04});
  }

  combo(n){
    // ascending arpeggio that climbs with combo count
    const base = 520 + n*60;
    [0, 0.06, 0.12].forEach((d,i)=>{
      this._tone({freq:base*Math.pow(1.26,i), type:'triangle', dur:0.14, vol:0.18, delay:d});
    });
  }

  pickup(){
    this._tone({freq:660, type:'sine', dur:0.1, vol:0.18, slideTo:990});
    this._tone({freq:990, type:'sine', dur:0.12, vol:0.16, slideTo:1320, delay:0.08});
  }

  countdown(go=false){
    if(go){ this._tone({freq:880, type:'square', dur:0.4, vol:0.25, slideTo:1320}); }
    else  { this._tone({freq:440, type:'square', dur:0.18, vol:0.2}); }
  }

  win(){
    [523,659,784,1047].forEach((f,i)=>this._tone({freq:f, type:'triangle', dur:0.32, vol:0.2, delay:i*0.13}));
  }
  lose(){
    [392,330,262].forEach((f,i)=>this._tone({freq:f, type:'sawtooth', dur:0.35, vol:0.16, delay:i*0.16}));
  }

  // ---- simple looping background music ----
  startMusic(){
    if(!this.enabled || this.muted) return;
    this._ensure(); if(!this.ctx) return;
    this.stopMusic();
    this.musicGain.gain.cancelScheduledValues(this._now());
    this.musicGain.gain.setValueAtTime(0.0001, this._now());
    this.musicGain.gain.exponentialRampToValueAtTime(0.12, this._now()+1.5);
    // cheerful bouncy bass+arp loop
    const scale = [0,2,4,7,9]; // pentatonic
    const root = 196; // G3
    let beat = 0;
    const bpm = 124, spb = 60/bpm;
    const playBeat = ()=>{
      if(!this.ctx) return;
      const t = this._now();
      // bass on every beat
      const bn = scale[(beat % 4 === 0)?0:(beat%2===0?2:1)];
      const bfreq = root*Math.pow(2, bn/12);
      this._musicTone(bfreq/2, 'triangle', spb*0.9, 0.5, t);
      // arp on off-beats
      if(beat % 2 === 0){
        const an = scale[(beat/2) % scale.length];
        this._musicTone(root*2*Math.pow(2,an/12), 'square', spb*0.4, 0.25, t+spb*0.5);
      }
      // soft hat
      this._musicNoise(spb*0.1, 0.06, t + (beat%2? spb*0.5:0));
      beat++;
    };
    playBeat();
    this._musicTimer = setInterval(playBeat, spb*1000);
  }

  _musicTone(freq, type, dur, vol, t){
    const o = this.ctx.createOscillator(); const g = this.ctx.createGain();
    o.type=type; o.frequency.value=freq;
    g.gain.setValueAtTime(0.0001,t);
    g.gain.exponentialRampToValueAtTime(vol, t+0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t+dur);
    o.connect(g); g.connect(this.musicGain);
    o.start(t); o.stop(t+dur+0.02);
  }
  _musicNoise(dur, vol, t){
    const len=Math.floor(this.ctx.sampleRate*dur);
    const buf=this.ctx.createBuffer(1,len,this.ctx.sampleRate);
    const d=buf.getChannelData(0);
    for(let i=0;i<len;i++) d[i]=(Math.random()*2-1)*(1-i/len);
    const s=this.ctx.createBufferSource(); s.buffer=buf;
    const f=this.ctx.createBiquadFilter(); f.type='highpass'; f.frequency.value=6000;
    const g=this.ctx.createGain(); g.gain.value=vol;
    s.connect(f); f.connect(g); g.connect(this.musicGain);
    s.start(t); s.stop(t+dur+0.02);
  }

  stopMusic(){
    if(this._musicTimer){ clearInterval(this._musicTimer); this._musicTimer=null; }
    if(this.musicGain && this.ctx){
      this.musicGain.gain.cancelScheduledValues(this._now());
      this.musicGain.gain.setTargetAtTime(0.0001, this._now(), 0.3);
    }
  }
}

export const sound = new Sound();
