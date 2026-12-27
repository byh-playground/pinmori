import assert from 'node:assert/strict';
import { ScreenSession } from '../src/screen-session.js';
import { MultiplayerJoinSession } from '../src/multiplayer-join-session.js';

let count=0;
const screen = new ScreenSession(), nav=[];
screen.useNavigation({navigate:r=>nav.push(r)},()=>'socket');
const original={screen:'main'};
screen.returnToPriorRoute(); assert.deepEqual(nav.pop(),original);
screen.navigate('build'); assert.deepEqual(nav.pop(),{screen:'build',item:'socket'});
const play={screen:'play',item:undefined,query:new URLSearchParams('a=b')};
screen.enterRoute(play,()=>assert.equal(screen.screen,'play'));
screen.enterRoute({screen:'settings'},()=>assert.equal(screen.screen,'settings'));
screen.enterRoute({screen:'help'},()=>assert.equal(screen.screen,'help'));
screen.returnToPriorRoute(); assert.equal(nav.pop(),play);
screen.closeToPlay('showcase'); assert.deepEqual(nav.pop(),{screen:'showcase',item:undefined});
for(const route of ['main','play','build','settings','help','showcase']){
  screen.enterRoute({screen:route},()=>{});
  for(const online of [true,false]) for(const hidden of [true,false]) for(const paused of [true,false]) for(const modal of [true,false]) for(const status of ['playing','defeated',undefined]) for(const connection of [null,{transitioning:false,connected:true},{transitioning:true,connected:true},{transitioning:false,connected:false}]) {
    screen.restorePause(paused); if(modal)screen.openModal();else screen.closeModal();
    const expected=online?modal||hidden||status!=='playing'||connection?.transitioning||!connection?.connected:paused||modal||['settings','help'].includes(route)||hidden||status!=='playing';
    assert.equal(screen.isPaused({online,hidden,status,connection}),expected);
    const allowed=!(online||route==='main'||modal||hidden||status!=='playing');
    assert.equal(screen.togglePause({online,hidden,status}),allowed);
    assert.equal(screen.paused,allowed?!paused:paused);
    count++;
  }
}
screen.markResultShown(); screen.openModal(); assert.equal(screen.resultShown,true); screen.closeModal(); screen.clearResult(); assert.equal(screen.resultShown,false);
screen.showCaptureScreen('showcase'); assert.equal(screen.screen,'showcase'); screen.returnToPriorRoute(); assert.equal(nav.pop().screen,'showcase');
console.log('screen predicate/transition parity',count);
async function fixture(scenario){
 const log=[];
 let settle, reserve, reserveStarted;
 const delayed=new Promise(r=>settle=r), delayedReserve=new Promise(r=>reserve=r), enteredReserve=new Promise(r=>reserveStarted=r);
 const available={state:{canJoin:scenario!=='prevent'},subscribe(){},check(){log.push('check');return delayed}};
 const owner=new MultiplayerJoinSession(); const entry=owner.entry;
 entry.configure('wss://game.test/multiplayer',available,()=>{});
 const ctx={activeScreen:'main',document:{hidden:false},community:null,
    settings:{language:'en'}, memoryOnly:false, diagnosticsEnabled:false, showcaseDemo:false,CONFIG:{version:'0.74.20'}, MULTIPLAYER_PROTOCOL:'same-protocol', tr:(a,b)=>b,
    '$': id=>({hidden:true}),
    showMultiplayerJoinStatus:(m,retry=false)=>log.push(['status',m,retry]),
    multiplayerAvailabilityLabel:s=>'label:'+s,
    multiplayerJoinFailure:e=>log.push(['failed',e?.message??null]),
    closeMultiplayer(){log.push('close');owner.close()},
    createGuestProfile(opts){log.push(['guest',opts.gameCode,opts.locale]);return {get(){log.push('profile');return 'guestProfile'}}},
    openParty:async options=>{log.push(['openParty', options.healthUrl, options.protocol]);return {reserve(){log.push('reserve');reserveStarted();return delayedReserve}, admitted(){log.push('admitted');return Promise.resolve()},close(){log.push('partyclose')}}},
    ExpeditionMetrics:{start(opts){log.push(['replay',opts.version,opts.isolated]);return 'replayAdapter'}},
    ExpeditionClient:class{constructor(opts){this.options=opts;log.push(['new',opts.url,opts.partySeat??null,opts.profile,opts.initiallyHidden]);}diagnostics(){return {tick:1}}close(){log.push('transportclose')}},
    beginMultiplayer(){log.push('world');entry.admitted()},
    state:{}, guideState:{}, guide:{markJumped(){log.push('landed')}},
    handleEvents(){log.push('effects')},
    DomValue:{setText(el,message){log.push(['caption',message])}},
 };
 if(['party','party-cancel','community'].includes(scenario))ctx.community={party:scenario==='community'?null:{},signal:{aborted:false},ready(){log.push('ready')}};
 const options={
    environment:()=>({community:ctx.community,screen:ctx.activeScreen,hidden:ctx.document.hidden,lobbyHidden:true}),
    status:(event,message)=>event==='checking'?ctx.showMultiplayerJoinStatus('Checking the server, then joining.'):ctx.showMultiplayerJoinStatus(message,true),
    availabilityLabel:ctx.multiplayerAvailabilityLabel,failure:ctx.multiplayerJoinFailure,close:ctx.closeMultiplayer,
    captions:()=>({connecting:'Connecting to the server…',waiting:'Waiting to enter the world…',observing:'Catching up to the world…',joining:'Preparing your village…',synchronizing:'Synchronizing the world…'}),
    createGuest:()=>ctx.createGuestProfile({gameCode:'pinmori',locale:ctx.settings.language}),openParty:ctx.openParty,
    createClient:opts=>new ctx.ExpeditionClient(opts),protocol:ctx.MULTIPLAYER_PROTOCOL,
    replay:()=>ctx.ExpeditionMetrics.start({version:'0.74.20',locale:'en',isolated:false}),
    onWorld:ctx.beginMultiplayer,onLanded(){},onEffects:ctx.handleEvents,onStatus:message=>ctx.DomValue.setText(null,message),
 };
 const joining=owner.join(options);
 if(scenario==='stale'){ctx.closeMultiplayer()}
 if(scenario==='hidden')ctx.document.hidden=true;
 if(scenario==='route')ctx.activeScreen='play';
 settle({canJoin:scenario!=='denied',status:'no'});
 if(['party','party-cancel'].includes(scenario)){
    await enteredReserve;
    if(scenario==='party-cancel')ctx.closeMultiplayer();
    reserve('seat');
 } else reserve('seat');
 await joining;
 const connection=owner.connection;
 if(connection){
   connection.options.onStatus('connecting');
   connection.options.onWorld(connection);
   await Promise.resolve();await Promise.resolve();
   connection.options.onEffects();
   ctx.closeMultiplayer();
 }
 return {log,pending:entry.pending,lastNetwork:entry.lastNetwork};
}
// Fixed admission scenarios use real owner instances with independently
// controlled probe, party-seat and transport doubles. No network or timers.
const checking = [['status','Checking the server, then joining.',false],'check'];
const guest = [['guest','pinmori','en']];
const open = [['openParty','wss://game.test/multiplayer','same-protocol'],'reserve'];
const admission = seat => [['replay','0.74.20',false],'profile',
    ['new','wss://game.test/multiplayer',seat,'guestProfile',false],
    ['caption','Connecting to the server…'],'world'];
const tail = ['effects','close','transportclose'];
const expected = {
    prevent: [],
    success: [...checking,...guest,...admission(null),...tail],
    denied: [...checking,['status','label:no',true]],
    stale: [...checking,'close'],
    hidden: [...checking,'close'],
    route: [...checking,'close'],
    party: [...checking,...guest,...open,...admission('seat'),'admitted','ready',...tail],
    'party-cancel': [...checking,...guest,...open,'close'],
    community: [...checking,...guest,...admission(null),'ready',...tail],
};
for(const [scenario,log] of Object.entries(expected)){
 const actual=await fixture(scenario);
 const admitted=['success','party','community'].includes(scenario);
 assert.deepEqual(actual,{log,pending:false,lastNetwork:admitted?{tick:1}:null},scenario);
}
console.log('UI session fixed screen and nine admission/cancellation traces pass.');
