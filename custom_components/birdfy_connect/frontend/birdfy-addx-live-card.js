/* Experimental Birdfy Bamboo Mini (O01) viewer, v8.
 * VicoHome v1 signaling envelope/URL based on the owner's browser capture.
 * SCP packet structure inspired by MIT-licensed VicoCam by eddieb999-sudo:
 * https://github.com/eddieb999-sudo/vicocam
 * No account tokens are embedded or persisted. No microphone access.
 */
(() => {
  const tag = 'birdfy-addx-live-card';
  if (customElements.get(tag)) return;
  const encode = obj => btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(obj))));
  const decode = value => JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(value), c => c.charCodeAt(0))));
  function signalingUrl(t) {
    const u = new URL(t.signalServer);
    if (u.protocol !== 'wss:' || !u.hostname.endsWith('.smartvideogo.com') || u.username || u.password || u.search || u.hash) throw Error('Unexpected signaling host');
    if (t.kissTarget !== 'v1' || t.role !== 'viewer') throw Error('Unsupported ticket type');
    for (const key of ['groupId','id','traceId','time','sign']) if (!t[key]) throw Error('Incomplete ticket: '+key);
    const parts = new URLSearchParams('sign='+t.sign);
    if (!parts.get('sign') || !parts.get('accessToken')) throw Error('Missing v1 signaling authorization');
    u.pathname = `/${encodeURIComponent(t.groupId)}/viewer/${encodeURIComponent(t.id)}`;
    u.search = new URLSearchParams({traceId:t.traceId,time:String(t.time),sign:parts.get('sign'),accessToken:parts.get('accessToken'),name:'a4x'}).toString();
    return u.toString();
  }
  // Match the four H264 configurations observed in the official viewer.
  // Work on the generated offer so payload numbers and RTX dependencies
  // are discovered from the browser rather than hard-coded.
  function filterVideoOffer(sdp) {
    const lines=sdp.split(/\r?\n/);
    const start=lines.findIndex(l=>l.startsWith('m=video '));
    if(start<0) throw Error('No video media section');
    let end=lines.findIndex((l,i)=>i>start && l.startsWith('m='));
    if(end<0) end=lines.length;
    const section=lines.slice(start,end);
    const codecs=new Map(), fmtp=new Map();
    for(const l of section){
      let m=l.match(/^a=rtpmap:(\d+) ([^/]+)\//i);
      if(m)codecs.set(m[1],m[2].toLowerCase());
      m=l.match(/^a=fmtp:(\d+) (.+)$/i);
      if(m)fmtp.set(m[1],new Map(m[2].split(';').map(p=>{const i=p.indexOf('=');return i<0?[p.trim(),'']:[p.slice(0,i).trim().toLowerCase(),p.slice(i+1).trim().toLowerCase()];})));
    }
    const profiles=new Set(['42001f','42e01f','4d001f','f4001f']);
    const allowed=new Set(['av1','red','ulpfec','flexfec-03']);
    const header=section[0].split(/\s+/);
    const ids=header.slice(3), keep=new Set();
    for(const id of ids){
      const name=codecs.get(id), params=fmtp.get(id);
      if(name==='h264' && params?.get('packetization-mode')==='1' && profiles.has(params.get('profile-level-id')))keep.add(id);
      else if(allowed.has(name))keep.add(id);
    }
    if(![...keep].some(id=>codecs.get(id)==='h264'))throw Error('No matching H264 configuration');
    for(const id of ids){if(codecs.get(id)==='rtx' && keep.has(fmtp.get(id)?.get('apt')))keep.add(id);}
    const filtered=section.slice(1).filter(l=>{
      const m=l.match(/^a=(?:rtpmap|fmtp|rtcp-fb):(\d+)(?:\s|$)/);
      return !m||keep.has(m[1]);
    });
    const result=[...lines.slice(0,start),[...header.slice(0,3),...ids.filter(id=>keep.has(id))].join(' '),...filtered,...lines.slice(end)].join('\r\n');
    return {sdp:result,kept:ids.filter(id=>keep.has(id)),removed:ids.filter(id=>!keep.has(id)),profiles:[...keep].filter(id=>codecs.get(id)==='h264').map(id=>fmtp.get(id).get('profile-level-id'))};
  }
  function packet(obj, seq) {
    const body = new TextEncoder().encode(JSON.stringify(obj));
    const buf = new Uint8Array(12+body.length);
    buf.set([0xab,0xcd,0x18,0]);
    const view = new DataView(buf.buffer);
    view.setUint16(4, seq & 0xffff); view.setUint16(10, body.length);
    buf.set(body,12); return buf.buffer;
  }
  class AddxCard extends HTMLElement {
    setConfig(config) {
      if (!config?.entity?.startsWith('camera.')) throw Error('Camera entity required');
      for (const key of ['resolution','viewer_type']) {
        const value = config[key];
        if (!['string','number','boolean'].includes(typeof value) || value === '' || (typeof value === 'number' && !Number.isFinite(value))) {
          throw Error('Set '+key+' to the exact value from the official SDP_OFFER');
        }
      }
      this.config = config;
      if (!this.shadowRoot) {
        const root = this.attachShadow({mode:'open'});
        root.innerHTML = `<style>
          ha-card{overflow:hidden}.stage{position:relative;background:#181818;aspect-ratio:16/9;color:white}
          video,img{position:absolute;inset:0;width:100%;height:100%;object-fit:contain}[hidden]{display:none!important}
          button{position:absolute;z-index:3;right:10px;top:10px;border:0;border-radius:24px;padding:10px 16px;background:#222;color:white;cursor:pointer}
          .indicator{position:absolute;z-index:2;left:10px;top:10px;padding:7px 10px;border-radius:5px;background:#292929;color:#fff;font-size:12px;font-weight:700;letter-spacing:.045em;display:flex;align-items:center;gap:7px;pointer-events:none;box-shadow:0 1px 6px #0005}
          .indicator[data-state="live"]{background:#b91c1c}.dot{width:8px;height:8px;border-radius:50%;background:currentColor;display:none}.indicator[data-state="live"] .dot{display:block}
          .placeholder{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:9px;text-align:center;padding:18px;box-sizing:border-box;color:#b5b5b5}.placeholder svg{width:38px;height:38px;opacity:.75}.placeholder strong{font-size:15px;font-weight:600;color:#ddd}.placeholder small{font-size:12px}
          p{padding:8px 12px;margin:0;font-size:13px;overflow-wrap:anywhere}
        </style><ha-card><div class="stage"><img alt="Foto der letzten Sichtung – kein Livebild" hidden><video autoplay playsinline hidden></video><div class="placeholder"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="6" width="13" height="12" rx="2"/><path d="m16 10 5-3v10l-5-3"/></svg><strong>Livestream ausgeschaltet</strong><small>Zum Starten auf Play drücken</small></div><div class="indicator" data-state="idle" role="status"><span class="dot" aria-hidden="true"></span><span class="indicator-text">NICHT LIVE</span></div><button>Play</button></div><p>Bereit</p></ha-card>`;
        this.video=root.querySelector('video'); this.img=root.querySelector('img'); this.button=root.querySelector('button'); this.status=root.querySelector('p');
        this.indicator=root.querySelector('.indicator');this.indicatorText=root.querySelector('.indicator-text');this.placeholder=root.querySelector('.placeholder');this.placeholderTitle=this.placeholder.querySelector('strong');this.placeholderHint=this.placeholder.querySelector('small');
        this.button.onclick=()=>this.wanted?this.stop('Stopped'):this.start();
      }
      this.refreshPreview();this.renderView(this.viewState||'idle');
    }
    set hass(value) { this._hass=value; if(!this.wanted){this.refreshPreview();this.renderView('idle');} }
    refreshPreview(){
      if(!this.img)return;
      const src=this.config?.show_preview===true?this._hass?.states?.[this.config.entity]?.attributes?.entity_picture:null;
      if(src){if(this.img.getAttribute('src')!==src)this.img.src=src;}else this.img.removeAttribute('src');
    }
    renderView(state){
      this.viewState=state;if(!this.indicator)return;
      const live=state==='live';
      const preview=state==='idle'&&this.config?.show_preview===true&&!!this.img.getAttribute('src');
      this.indicator.dataset.state=state;
      this.indicatorText.textContent=live?'LIVE':state==='connecting'?'VERBINDET …':state==='reconnecting'?'VERBINDUNG UNTERBROCHEN':preview?'LETZTE SICHTUNG · NICHT LIVE':'NICHT LIVE';
      this.video.hidden=!live;this.img.hidden=!preview;this.placeholder.hidden=live||preview;
      this.placeholderTitle.textContent=state==='connecting'?'Livestream wird gestartet':state==='reconnecting'?'Livestream unterbrochen':'Livestream ausgeschaltet';
      this.placeholderHint.textContent=state==='connecting'?'Warte auf das erste Videobild …':state==='reconnecting'?'Verbindung wird neu aufgebaut …':'Zum Starten auf Play drücken';
    }
    getCardSize(){return 5;}
    connectedCallback(){this.visibility=()=>{if(document.hidden && this.config?.keep_running_when_hidden!==true)this.stop('Stopped (page hidden)');};document.addEventListener('visibilitychange',this.visibility);}
    disconnectedCallback(){document.removeEventListener('visibilitychange',this.visibility);this.stop('Stopped');}
    log(message){if(this.status)this.status.textContent=message;console.info('[Birdfy Addx]',message);}
    stop(message='Stopped'){
      this.wanted=false;clearTimeout(this.retryTimer);this.retryTimer=null;this.retryCount=0;
      this.release();this.refreshPreview();this.renderView('idle');if(this.button)this.button.textContent='Play';this.log(message);
    }
    release(){
      const r=this.run;this.run=null;
      if(r){clearTimeout(r.timeout);clearInterval(r.watchdog);clearInterval(r.iceRepeat);for(const t of r.timers)clearTimeout(t);try{r.silenceSource?.stop();}catch{}try{r.silenceTrack?.stop();}catch{}try{r.audioContext?.close().catch(()=>{});}catch{}try{r.dc?.close();}catch{}try{r.pc?.close();}catch{}try{r.ws?.close();}catch{}}
      if(this.video){if(r?.frameCallback!=null&&typeof this.video.cancelVideoFrameCallback==='function')this.video.cancelVideoFrameCallback(r.frameCallback);this.video.onplaying=null;this.video.onloadeddata=null;this.video.onresize=null;this.video.ontimeupdate=null;this.video.pause();this.video.srcObject=null;this.video.hidden=true;}
      if(this.img)this.img.hidden=true;
    }
    start(){
      if(this.wanted)return;
      this.wanted=true;this.retryCount=0;this.button.textContent='Stop';this.renderView('connecting');
      this.connect();
    }
    recover(message,r){
      if(this.run!==r || !this.wanted)return;
      if(this.config.auto_reconnect===false){this.stop(message);return;}
      this.release();this.renderView('reconnecting');
      const delay=Math.min(60,3*2**Math.min(this.retryCount++,5));
      this.log(message+' — reconnecting in '+delay+' s');
      this.retryTimer=setTimeout(()=>{this.retryTimer=null;if(this.wanted&&this.isConnected)this.connect();},delay*1000);
    }
    async connect(){
      if(this.run || !this.wanted || !this.isConnected)return;
      const r={timers:[],seq:0,local:[],remote:[],offerSent:false,offerStarted:false,remoteSet:false,chain:Promise.resolve()};this.run=r;
      const active=()=>this.run===r;
      const fail=m=>{if(active())this.recover(m,r);};
      this.button.textContent='Stop';this.renderView('connecting');console.info('[Birdfy Addx v8] Live indicator build');this.log('Requesting ticket');
      r.timeout=setTimeout(()=>fail('Timed out before video playback ('+this.status.textContent+')'),45000);
      // No fixed session limit: reconnect with fresh credentials if needed.
      try{
        // Match the official viewer's audio sender without capturing a microphone.
        const AudioContextClass=window.AudioContext||window.webkitAudioContext;
        if(!AudioContextClass)throw Error('Silent audio unavailable');
        const ac=r.audioContext=new AudioContextClass();
        const dest=ac.createMediaStreamDestination();
        const src=r.silenceSource=ac.createConstantSource();
        src.offset.value=0;src.connect(dest);src.start();
        const silent=r.silenceTrack=dest.stream.getAudioTracks()[0];
        if(!silent)throw Error('Silent audio unavailable');
        ac.resume().catch(()=>{});
        const info=await this._hass.callWS({type:'birdfy_connect/live_session',entity_id:this.config.entity});
        if(!active())return;
        if(info.mode!=='addx'||!info.ticket)throw Error('Backend did not return an Addx ticket');
        const t=info.ticket, url=signalingUrl(t);
        const servers=(t.iceServer||[]).map(s=>({urls:s.url||s.urls,username:s.username,credential:s.credential}));
        if(!servers.length)throw Error('No ICE servers');
        r.sid=`web-${t.id}-${Date.now()}`;
        const pc=r.pc=new RTCPeerConnection({iceServers:servers,bundlePolicy:this.config.max_bundle===true?'max-bundle':'balanced'});
        const send=(type,payload)=>{
          if(!active()||r.ws?.readyState!==WebSocket.OPEN)return;
          const message={messageType:type,recipientClientId:String(t.groupId),senderClientId:String(t.id),sessionId:r.sid,mode:'vicoo',messagePayload:encode(payload)};
          if(type==='SDP_OFFER') {
            message.resolution=this.config.resolution;
            message.viewerType=this.config.viewer_type;
            console.info('[Birdfy Addx v8] TX SDP_OFFER metadata', JSON.stringify({resolution:message.resolution,viewerType:message.viewerType,mode:message.mode}));
          }
          r.ws.send(JSON.stringify(message));
          if(type==='ICE_CANDIDATE' && !r.firstCandidate && payload.candidate) {
            r.firstCandidate=payload;
            // Optional experimental replay, inferred from the browser trace.
            const seconds=Number(t.signalPingInterval);
            if(this.config.repeat_ice===true && Number.isFinite(seconds) && seconds>=1 && seconds<=60) {
              r.iceRepeat=setInterval(()=>{
                if(active() && r.ws?.readyState===WebSocket.OPEN && r.firstCandidate) send('ICE_CANDIDATE',r.firstCandidate);
              },seconds*1000);
              console.info('[Birdfy Addx v8] ICE replay interval (experimental):',seconds);
            }
          }
        };
        const audio=pc.addTransceiver('audio',{direction:'sendrecv'});
        await audio.sender.replaceTrack(silent);
        if(!active())return;
        const video=pc.addTransceiver('video',{direction:'recvonly'});
        // Official offer includes H264 and AV1 plus associated repair codecs,
        // but not VP8/VP9. Keep browser-generated payload IDs and fmtp.
        const caps=RTCRtpReceiver.getCapabilities('video')?.codecs||[];
        const order=['video/h264','video/rtx','video/av1','video/red','video/ulpfec','video/flexfec-03'];
        const chosen=caps.filter(c=>order.includes(c.mimeType.toLowerCase()));
        if(chosen.some(c=>c.mimeType.toLowerCase()==='video/h264')) {
          // Preserve relative order among H264 and RTX entries from browser.
          const priority=c=>['video/h264','video/rtx'].includes(c.mimeType.toLowerCase())?0:order.indexOf(c.mimeType.toLowerCase());
          chosen.sort((a,b)=>priority(a)-priority(b));
          try{video.setCodecPreferences(chosen);}catch(e){console.info('[Birdfy Addx v8] Codec preference rejected:',e.name);}
        }
        console.info('[Birdfy Addx v8] Silent audio track attached:',!!audio.sender.track);
        const dc=r.dc=pc.createDataChannel('webDataChannel');dc.binaryType='arraybuffer';
        const stream=new MediaStream();this.video.srcObject=stream;this.video.muted=!this.config.audio;
        const showVideo=()=>{if(active()&&this.video.videoWidth&&!this.video.paused&&this.video.readyState>=2){clearTimeout(r.timeout);if(!r.playing){r.playing=true;r.lastProgress=Date.now();r.lastVideoTime=this.video.currentTime;this.retryCount=0;this.renderView('live');this.log('Live video playing');}}};
        // Mark LIVE only when the element has current decoded video data. An
        // SDP answer, an open data channel or a cached photo is not enough.
        this.video.onplaying=showVideo;this.video.onloadeddata=showVideo;this.video.onresize=showVideo;this.video.ontimeupdate=showVideo;
        r.watchdog=setInterval(()=>{
          if(!active()||!r.playing)return;
          if(document.hidden){r.lastProgress=Date.now();return;}
          if(this.video.currentTime!==r.lastVideoTime){r.lastVideoTime=this.video.currentTime;r.lastProgress=Date.now();}
          else if(Date.now()-r.lastProgress>25000)fail('Live video stalled');
        },5000);
        pc.ontrack=e=>{if(!active())return;stream.addTrack(e.track);this.video.play().catch(()=>{if(active())this.log('Playback blocked by browser');});};
        pc.onconnectionstatechange=()=>{if(!active())return;if(!r.playing)this.log('Peer connection: '+pc.connectionState);if(pc.connectionState==='failed')fail('WebRTC connection failed');};
        pc.oniceconnectionstatechange=()=>{if(active())console.info('[Birdfy Addx] ICE:',pc.iceConnectionState);};
        pc.onicecandidate=e=>{if(!active()||!e.candidate)return;const c=e.candidate.toJSON();console.info('[Birdfy Addx v8] Local ICE '+JSON.stringify({type:e.candidate.type,protocol:e.candidate.protocol,mid:c.sdpMid,index:c.sdpMLineIndex}));if(r.offerSent)send('ICE_CANDIDATE',c);else r.local.push(c);};
        const dcSend=(action,extra={})=>{if(active()&&dc.readyState==='open')dc.send(packet({action,requestID:`${Date.now()}-${Math.floor(Math.random()*900+100)}`,connectionID:'web',timeStamp:Math.floor(Date.now()/1000),...extra},++r.seq));};
        dc.onopen=()=>{if(!active())return;this.log('Data channel open');r.timers.push(setTimeout(()=>dcSend('dataChannelConnected',{channelID:1}),400));r.timers.push(setTimeout(()=>{dcSend('startLive',{targetId:String(t.groupId),size:'640x360',resolution:'auto'});if(active()&&!r.playing)this.log('startLive sent');},800));};
        dc.onmessage=e=>{if(active())console.info('[Birdfy Addx] Data channel reply, bytes:',typeof e.data==='string'?e.data.length:e.data.byteLength);};
        const ws=r.ws=new WebSocket(url);
        const makeOffer=async()=>{
          if(!active() || r.offerStarted || ws.readyState!==WebSocket.OPEN)return;
          r.offerStarted=true;
          try{
            const offer=await pc.createOffer();
            const filtered=filterVideoOffer(offer.sdp);
            console.info('[Birdfy Addx v8] H264 filter '+JSON.stringify({kept:filtered.kept,removed:filtered.removed,profiles:filtered.profiles,originalLength:offer.sdp.length,filteredLength:filtered.sdp.length,bundlePolicy:pc.getConfiguration().bundlePolicy}));
            await pc.setLocalDescription({type:offer.type,sdp:filtered.sdp});
            if(!active() || ws.readyState!==WebSocket.OPEN)return;
            const sdp=pc.localDescription.sdp;
            // Verify the actual local description still matches the filter.
            const actual=filterVideoOffer(sdp);
            if(actual.removed.length)throw Error('Browser did not preserve filtered offer');
            // Whitelist SDP metadata only; never print candidate addresses,
            // credentials, fingerprints, SSRCs, or full SDP.
            const safeLines=sdp.split(/\r?\n/).filter(line=>/^(m=(audio|video|application) \d+ [A-Z/]+ [0-9A-Za-z -]+$|a=group:BUNDLE [0-9 ]+$|a=(sendrecv|recvonly|sendonly|inactive)$|a=rtpmap:\d+ [A-Za-z0-9_\-/]+$|a=fmtp:\d+ (?:level-asymmetry-allowed|packetization-mode|profile-level-id|apt)=[A-Za-z0-9;= -]+$)/.test(line));
            console.info('[Birdfy Addx v8] TX SDP summary '+JSON.stringify({length:sdp.length,media:safeLines,hasAudioMsid:sdp.split(/\r?\n/).some(l=>l.startsWith('a=msid:')),sessionIdFormat:/^web-[^-]+-\d+$/.test(r.sid)}));
            send('SDP_OFFER',{type:'offer',sdp:sdp});
            r.offerSent=true;
            for(const c of r.local)send('ICE_CANDIDATE',c);
            r.local=[];
            this.log('SDP offer sent after PEER_IN');
          }catch(e){fail('Could not create or send SDP offer: '+(e.name||'Error')); console.info('[Birdfy Addx v8] Offer failure name:',e.name||'Error');}
        };
        ws.onopen=()=>{if(active())this.log('Signaling socket connected; waiting for PEER_IN');};
        ws.onmessage=e=>{if(!active()||typeof e.data!=='string')return;r.chain=r.chain.then(async()=>{
          if(!active())return;let msg;try{msg=JSON.parse(e.data);}catch{console.info('[Birdfy Addx v8] Non-JSON frame, length='+e.data.length);return;}if(!msg||typeof msg!=='object'||Array.isArray(msg)){console.info('[Birdfy Addx v8] Non-object JSON frame');return;}
          const type=msg.messageType;
          // Diagnostic metadata only: never print credentials, SDP or full frames.
          const safeType=v=>typeof v==='string'&&/^[A-Za-z][A-Za-z_\-]{0,39}$/.test(v)?v:null;
          const safeCode=v=>typeof v==='number'&&Number.isFinite(v)?v:typeof v==='string'&&/^\d{1,6}$/.test(v)?Number(v):null;
          const summary={messageType:safeType(type),method:safeType(msg.method),action:safeType(msg.action),type:safeType(msg.type),event:safeType(msg.event),code:safeCode(msg.code),status:safeCode(msg.status),result:safeCode(msg.result),statusCode:safeCode(msg.statusCode),errorType:safeType(msg.errorType),hasPayload:typeof msg.messagePayload==='string',payloadLength:typeof msg.messagePayload==='string'?msg.messagePayload.length:0,hasMessage:typeof msg.message==='string',keys:Object.keys(msg).map(safeType).filter(Boolean)};
          console.info('[Birdfy Addx v8] RX '+JSON.stringify(summary));
          if(type==='PEER_IN' || type==='PEER_OUT'){
            let peer={};
            if(typeof msg.messagePayload==='string'){
              try{peer=decode(msg.messagePayload)||{};}catch{}
            }
            const sender=String(msg.senderClientId??'');
            const ids=[peer.clientId,peer.peerId,peer.id,peer.serialNumber,peer.senderClientId].filter(v=>typeof v==='string'||typeof v==='number').map(String);
            const role=String(peer.role??peer.clientType??'').toLowerCase();
            const cameraMatch=sender===String(t.groupId)||ids.includes(String(t.groupId));
            const ownPeer=!cameraMatch&&(sender===String(t.id)||ids.includes(String(t.id))||role==='viewer');
            console.info('[Birdfy Addx v8] Peer '+JSON.stringify({type,cameraMatch,ownPeer,role:['viewer','master','camera','device','app'].includes(role)?role:null,payloadKeys:Object.keys(peer).map(safeType).filter(Boolean)}));
            // v1 presence payload is not documented. If identity is unclear, use
            // the notification as a readiness hint; the offer is always addressed
            // to the camera from this session's authenticated ticket.
            if(type==='PEER_IN' && cameraMatch && !ownPeer && !r.offerStarted){
              this.log(cameraMatch?'Camera peer ready':'Peer ready (identity unconfirmed)');
              await makeOffer();
            } else if(type==='PEER_OUT' && cameraMatch) {
              console.info('[Birdfy Addx v8] Camera left signaling channel');
            }
            return;
          }
          if(!['SDP_ANSWER','SDP_OFFER','ICE_CANDIDATE'].includes(type))return;
          if(typeof msg.messagePayload!=='string')return;
          console.info('[Birdfy Addx] Received',type);
          const data=decode(msg.messagePayload);
          if(type==='ICE_CANDIDATE'){if(r.remoteSet){try{await pc.addIceCandidate(data);}catch(err){console.info('[Birdfy Addx] ICE candidate rejected:',err.name);}}else r.remote.push(data);return;}
          if(type==='SDP_ANSWER'&&pc.signalingState==='have-local-offer'){
            await pc.setRemoteDescription({type:'answer',sdp:data.sdp});r.remoteSet=true;this.log('SDP answer accepted');
            for(const c of r.remote){try{await pc.addIceCandidate(c);}catch(err){console.info('[Birdfy Addx] ICE candidate rejected:',err.name);}}r.remote=[];
          }
        }).catch(e=>fail('Signaling processing failed: '+e.name));};
        ws.onerror=()=>{if(active()&&!r.playing)fail('Signaling WebSocket error (possibly origin restriction)');};
        ws.onclose=e=>{if(active()){console.info('[Birdfy Addx v8] Close '+JSON.stringify({code:e.code,wasClean:e.wasClean,reasonPresent:Boolean(e.reason)}));if(!r.playing)fail('Signaling socket closed: '+e.code);else console.info('[Birdfy Addx v8] Signaling closed; monitoring active video');}};
      }catch(e){if(active())fail('Start failed: '+(e instanceof Error && /^(Unexpected signaling host|Unsupported ticket type|Incomplete ticket:|Missing v1 signaling authorization|No ICE servers|Backend did not return|Silent audio unavailable)/.test(e.message)?e.message:(e.name||'API error')));}
    }
  }
  customElements.define(tag,AddxCard);
})();


/* Birdfy latest recorded visit: resolve the media-source ID only when played. */
(() => {
  const tag='birdfy-addx-visit-card';
  if(customElements.get(tag))return;
  class VisitCard extends HTMLElement {
    setConfig(config){
      if(typeof config?.entity!=='string'||!config.entity.startsWith('sensor.'))throw Error('Set entity to the Birdfy last visitor sensor');
      if(this.config && this.config.entity!==config.entity)this.reset();
      this.config=config;
      if(!this.shadowRoot){
        const root=this.attachShadow({mode:'open'});
        root.innerHTML=`<style>ha-card{overflow:hidden}.stage{position:relative;background:#111;aspect-ratio:16/9}video,img{position:absolute;width:100%;height:100%;object-fit:contain;inset:0}[hidden]{display:none!important}.details{padding:12px;display:flex;align-items:center;gap:8px;flex-wrap:wrap}.label{flex:1;min-width:130px}.name{font-weight:600}.time,.status{font-size:12px;color:var(--secondary-text-color)}button{border:0;border-radius:20px;background:var(--primary-color);color:var(--text-primary-color,#fff);padding:10px 14px;cursor:pointer}button:disabled{opacity:.5;cursor:default}.status{padding:0 12px 10px;overflow-wrap:anywhere}</style><ha-card><div class="stage"><img alt="Letzter Besuch"><video controls playsinline preload="metadata" hidden></video></div><div class="details"><div class="label"><div class="name"></div><div class="time"></div></div><button>Video abspielen</button></div><div class="status"></div></ha-card>`;
        this.video=root.querySelector('video');this.img=root.querySelector('img');this.name=root.querySelector('.name');this.time=root.querySelector('.time');this.status=root.querySelector('.status');this.button=root.querySelector('button');
        this.button.onclick=()=>this.playing?this.reset():this.play();
        this.video.onended=()=>this.reset('Video beendet');
        this.video.onerror=()=>{if(this.playing)this.reset('Video nicht verfügbar oder nicht abspielbar. Erneut versuchen.');};
      }
      this.update();
    }
    set hass(hass){this._hass=hass;this.update();}
    getCardSize(){return 5;}
    connectedCallback(){this.update();}
    disconnectedCallback(){this.reset();}
    update(){
      if(!this._hass||!this.config||!this.button)return;
      const sensor=this._hass.states[this.config.entity];
      const attrs=sensor?.attributes||{};
      const next=typeof attrs.video==='string'&&attrs.video.startsWith('media-source://birdfy_connect/')?attrs.video:null;
      if(next!==this.mediaId){this.mediaId=next;this.reset();}
      this.name.textContent=this.config.title||'Letzter Besuch: '+(attrs.species||sensor?.state||'Unbekannt');
      const visit=new Date(attrs.visit_time||'');
      this.time.textContent=Number.isFinite(visit.getTime())?visit.toLocaleString(this._hass.locale?.language||'de-CH'):'';
      const photo=this._hass.states[this.config.photo_entity]?.attributes?.entity_picture;
      if(photo&&this.img.getAttribute('src')!==photo)this.img.src=photo;
      this.img.hidden=this.playing||!photo;
      this.button.disabled=!this.mediaId&&!this.playing;
      if(!this.mediaId&&!this.playing)this.status.textContent='Kein Videoclip verfügbar';
    }
    reset(message=''){
      this.request=(this.request||0)+1;this.playing=false;
      if(this.video){this.video.pause();this.video.removeAttribute('src');this.video.load();this.video.hidden=true;}
      if(this.img)this.img.hidden=!this.img.getAttribute('src');
      if(this.button){this.button.textContent='Video abspielen';this.button.disabled=!this.mediaId;}
      if(this.status)this.status.textContent=message;
    }
    async play(){
      if(!this.mediaId||this.playing)return;
      const request=this.request=(this.request||0)+1;
      this.playing=true;this.button.textContent='Schliessen';this.status.textContent='Video wird geladen …';
      try{
        const result=await this._hass.callWS({type:'media_source/resolve_media',media_content_id:this.mediaId});
        if(request!==this.request||!this.isConnected)return;
        if(!result?.url)throw Error('Missing media URL');
        const url=new URL(result.url,window.location.origin);
        if(url.protocol!=='https:'&&!(url.protocol==='http:'&&url.origin===window.location.origin))throw Error('Unsupported media URL');
        this.video.src=url.href;this.video.hidden=false;this.img.hidden=true;
        this.status.textContent='';
        // Native controls also allow playback if the browser blocks autoplay.
        this.video.play().catch(()=>{if(request===this.request)this.status.textContent='Zum Starten Play im Videoplayer drücken.';});
      }catch{if(request===this.request)this.reset('Clip konnte nicht geladen werden. In Medien → Birdfy prüfen.');}
    }
  }
  customElements.define(tag,VisitCard);
})();
