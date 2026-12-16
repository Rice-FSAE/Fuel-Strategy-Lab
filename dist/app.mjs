import {defaults, defaultPreset, presets, prepareTrack, parseTrack, runSimulation} from './simulation.mjs';

const $ = id => document.getElementById(id);
const fields = {
  primary: [
    ['mass','Mass incl. driver','kg',140,2200],['power','Peak wheel power','kW',10,400],
    ['cd','Drag coefficient','',.10,2.0],['area','Frontal area','m²',.35,4.5],
    ['top','Speed ceiling','km/h',45,250],['grip','Lateral grip','g',.4,2.5]
  ],
  advanced: [
    ['brake','Peak braking','g',.4,2.5],['drive','Traction limit','g',.25,1.8],
    ['rr','Rolling coefficient','',.004,.045],['efficiency','Drivetrain efficiency','',.65,1],
    ['bsfc','Fuel consumption','g/kWh',190,520],['idle','Base firing fuel','g/s',.05,2.5]
  ],
  learning: [
    ['budget','Time-loss budget','s/lap',0,4],['laps','Practice laps','laps',5,36,1],
    ['maxCut','Maximum torque cut','%',10,80]
  ]
};
for (const [group, config] of Object.entries(fields)) {
  for (const [key,label,unit,min,max,step='any'] of config) {
    const field = document.createElement('div');
    field.className='field';
    const caption = document.createElement('label');
    caption.htmlFor=key;
    caption.textContent=label;
    const box=document.createElement('div');
    box.className='input-wrap';
    const input=document.createElement('input');
    Object.assign(input,{type:'number',id:key,name:key,min,max,step,value:defaults[key],required:true,inputMode:step===1?'numeric':'decimal'});
    if(unit) {
      const suffix=document.createElement('span');
      suffix.className='unit';
      suffix.id=key+'-unit';
      suffix.textContent=unit;
      input.setAttribute('aria-describedby',suffix.id);
      box.append(input,suffix);
    } else {box.append(input);input.style.paddingRight='8px';}
    field.append(caption,box);
    $(group+'-fields').append(field);
  }
}

const color={blue:'#072170',navy:'#071746',gold:'#edd15c',silver:'#bbc3cf',grid:'#dbe2ef',ink:'#14213a',soft:'#8293b4'};
const fmt=(number,digits=2)=>number.toLocaleString('en-US',{minimumFractionDigits:digits,maximumFractionDigits:digits});
const signed=(number,digits=2)=> (number>0?'+':number<0?'−':'')+fmt(Math.abs(number),digits);
const cssFont='Montserrat, Arial, sans-serif';
let imported = null, result = null, selected = 0, timer = null, importCounter = 0;

function getTrack() {
  if ($('preset').value==='imported' && imported) return imported;
  const p=presets[$('preset').value]??presets[defaultPreset];
  return prepareTrack(p.points,p.name,p.type);
}

function getCar() {
  return Object.fromEntries(Object.keys(defaults).map(k=>[k,$(k).valueAsNumber]));
}
function setMessage(el,message,info=false) {
  el.textContent=message;
  el.classList.toggle('is-info',info);
}

function metric(label,value,caption,accent=false) {
  const box=document.createElement('div');
  box.className='metric'+(accent?' highlight':'');
  const header=document.createElement('div');
  header.className='metric-label';header.textContent=label;
  const strong=document.createElement('strong');strong.textContent=value;
  const small=document.createElement('small');small.textContent=caption;
  box.append(header,strong,small);
  return box;
}

function makeTable(table,headers,rows,highlight=-1) {
  const thead=table.createTHead?.()??document.createElement('thead');
  thead.replaceChildren();
  const header=thead.insertRow();
  for(const key of headers){
    const th=document.createElement('th');
    th.scope='col';
    th.textContent=key;
    header.append(th);
  }
  const body=document.createElement('tbody');
  for(const [i,cols] of rows.entries()){
    const tr=body.insertRow();
    if(i===highlight)tr.className='selected-result';
    for(const val of cols){
      const td=tr.insertCell();
      if(val instanceof Node)td.append(val);else td.textContent=val;
    }
  }
  table.replaceChildren(thead,body);
}

function renderResults(){
  const r=result, d=r.difference;
  const pct=d.saved/r.baseline.grams*100;
  const learnedL=r.liters(d.saved);
  const practiceSeconds=r.history.slice(0,r.practiceLaps).reduce((total,row)=>total+row.run.seconds,0);
  const driveTime=Math.floor(practiceSeconds/60)+'m '+Math.floor(practiceSeconds%60)+'s modeled driving';
  const practice=metric('Practice laps',String(r.practiceLaps),r.stableFrom?'Stable from lap '+r.stableFrom:r.observationCount? 'Map still changing':'No learning trials');
  practice.append(Object.assign(document.createElement('small'),{textContent:driveTime}));
  $('metrics').replaceChildren(
    metric('Fuel saved per lap',fmt(pct,1)+'%',fmt(d.saved,2)+' g / '+fmt(learnedL,4)+' L',true),
    metric('Lap time change',signed(d.cost,3)+' s',fmt(r.car.budget,2)+' s budget'),
    metric('Baseline lap',fmt(r.baseline.seconds,2)+' s',fmt(r.baseline.grams,1)+' g fuel'),
    practice
  );
  $('track-name').textContent=r.track.name;
  $('track-description').textContent=r.track.type+' · '+fmt(r.track.length/1000,2)+' km · '+r.zones.length+' zones';
  const rows=[
    ['Feature off',r.baseline,0,0],
    ['Fixed uniform trim',r.fixed,r.fixedDifference.saved,r.fixedDifference.cost],
    ['Learned trim',r.learned,d.saved,d.cost]
  ];
  makeTable($('comparison'),['Strategy','Lap time','Fuel used','Fuel saved','Time change'],
    rows.map(([text,m,s,c])=>[text,fmt(m.seconds,3)+' s',fmt(m.grams,2)+' g',fmt(s,2)+' g',signed(c,3)+' s']),2);
  const gain=d.saved-r.fixedDifference.saved;
  const extra=d.cost-r.fixedDifference.cost;
  const more='The learned map used '+fmt(Math.abs(gain),2)+' g '+(gain>=0?'less':'more')+' fuel and took '+fmt(Math.abs(extra),3)+' s '+(extra<=0?'less':'more')+' per lap than the fixed map.';
  const equal=Math.abs(gain)<.005 && Math.abs(extra)<.0005;
  $('comparison-note').textContent=equal?'The learned and fixed maps produced the same modeled result at this setting.':more;
  makeTable($('zones'),['Zone','Lap distance','Eligible length','Learned peak cut','Trials'],
    r.zones.length?r.zones.map((z,i)=>[z.label,fmt(z.at,0)+' m',fmt(z.meters,0)+' m',fmt(r.finalMap[i]*100,1)+'%',String(r.observations[i].length)]):[['No eligible zones','—','—','—','—']]);
  $('lap').max=r.history.length;
  $('progress').max=r.track.count-1;
  for(const button of document.querySelectorAll('.phases button')){
    button.disabled=!r.history.some(row=>row.phase===button.dataset.phase);
  }
  $('track').setAttribute('aria-label','Map of '+r.track.name+' with '+r.zones.length+' eligible torque-reduction zones.');
  const detail=[];
  if(r.track.type==='Imported track' && r.track.maxGap>35)detail.push('Large gaps between supplied points make braking locations approximate.');
  if(!r.zones.length)detail.push('This run found no straight-end zones long enough for a cut.');
  if(r.backedOff)detail.push('The validation lap required smaller cuts before deployment.');
  $('track-note').textContent=detail.join(' ');
  $('track-note').hidden=!detail.length;
}

function historyTable(){
  makeTable($('history'),['Lap','Stage','Map used','Fuel saved','Time change','Next-map estimate'],
    result.history.map((row,i)=>{
      const jump=document.createElement('button');
      jump.type='button';jump.className='lap-link';jump.textContent=String(row.lap);
      jump.addEventListener('click',()=>{stop();setLap(i);});
      const cutZones=row.map.filter(Boolean).length;
      return [jump,row.phase,cutZones ? cutZones+' zone'+(cutZones>1?'s':''):'Feature off',
        fmt(result.baseline.grams-row.run.grams,2)+' g',signed(row.run.seconds-result.baseline.seconds,3)+' s',fmt(row.prediction,2)+' g'];
    }),selected);
}

function setLap(index, updateTable=true) {
  if(!result)return;
  selected=Math.max(0,Math.min(result.history.length-1,index));
  const row=result.history[selected];
  $('lap').value=selected+1;
  $('lap').setAttribute('aria-valuetext','Lap '+row.lap+', '+row.title);
  $('previous').disabled=selected===0;
  $('next').disabled=selected===result.history.length-1;
  document.querySelectorAll('.phases button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.phase===row.phase)));
  const left=document.createElement('div'), title=document.createElement('strong'), description=document.createElement('p');
  title.textContent='Lap '+row.lap+' · '+row.title;description.textContent=row.detail;
  left.append(title,description);
  const right=document.createElement('div');
  right.className='selected-metric';
  right.textContent=fmt(row.run.grams,2)+' g · '+fmt(row.run.seconds,3)+' s';
  $('lap-summary').replaceChildren(left,right);
  const feedback=$('trial-feedback');
  feedback.hidden=!row.beforeTrial;
  if(row.beforeTrial){
    feedback.replaceChildren();
    for(const [label,value] of [['Before trial',row.beforeTrial],['Observed in simulation',row.observation],['Updated estimate',row.afterTrial]]){
      const item=document.createElement('div'), head=document.createElement('strong'), numbers=document.createElement('span');
      head.textContent=label;
      numbers.textContent=fmt(value.saved,2)+' g saved · '+signed(value.cost,3)+' s';
      item.append(head,numbers);
      feedback.append(item);
    }
  }
  if(updateTable)historyTable();
  drawAll();
}

function stop(){
  if(timer!==null)window.clearInterval(timer);
  timer=null;
  $('play').textContent='Play learning';
}
function play(){
  if(!result)return;
  if(timer!==null){stop();return;}
  if(selected===result.history.length-1)setLap(0);
  $('play').textContent='Pause learning';
  timer=window.setInterval(()=>{
    if(selected>=result.history.length-1){stop();return;}
    setLap(selected+1);
    if(selected>=result.history.length-1)stop();
  },850);
}

function simulate(){
  const invalid=$('setup-form').querySelector('input[type=number]:invalid');
  if(invalid){
    const label=invalid.labels[0].textContent;
    const reminder=invalid.id==='efficiency'?' Enter 0.92 for 92%.':'';
    setMessage($('setup-status'),label+' — '+invalid.validationMessage+reminder);
    invalid.closest('details')?.setAttribute('open','');
    invalid.reportValidity();
    return;
  }
  stop();
  const car=getCar();
  const button=$('run');
  button.disabled=true;
  button.textContent='Simulating…';
  setMessage($('setup-status'),'');
  window.requestAnimationFrame(()=>window.setTimeout(()=>{
    try{
      result=runSimulation(getTrack(),car);
      renderResults();
      $('progress').value=0;
      setLap(result.history.length-1);
      const message=result.zones.length?'Replayed '+result.observationCount+' practice trials and '+result.validationAttempts+' validation laps.':'Simulation complete. This circuit has no eligible torque-cut zones with these settings.';
      setMessage($('setup-status'),message,true);
    }catch(error){setMessage($('setup-status'),error.message||'The simulation could not run.');}
    finally{button.disabled=false;button.textContent='Run simulation';}
  },0));
}

function exportFile(name,content){
  const blob=new Blob([content],{type:'text/csv;charset=utf-8'});
  const source=URL.createObjectURL(blob);
  const link=document.createElement('a');
  link.href=source;link.download=name;
  document.body.append(link);link.click();link.remove();
  window.setTimeout(()=>URL.revokeObjectURL(source),1000);
}
function csvCell(value) {
  const raw=String(value);
  const s=typeof value==='string'&&/^[=+@\-]/.test(raw)?"'"+raw:raw;
  return '"'+s.replaceAll('"','""')+'"';
}
function download(){
  if(!result)return;
  const r=result;
  const rows=[
    ['Rice Racing Fuel Strategy Lab','Modeled estimates'],
    ['Track',r.track.name,r.track.type],['Circuit length m',r.track.length],
    ['Car setting','Value'],...Object.entries(r.car),
    [],['Strategy','Seconds per lap','Grams per lap','Liters per lap','Grams saved vs baseline','Seconds lost vs baseline'],
    ...[['Baseline',r.baseline],['Fixed uniform trim',r.fixed],['Learned trim',r.learned]].map(([name,item])=>
      [name,item.seconds,item.grams,r.liters(item.grams),r.baseline.grams-item.grams,item.seconds-r.baseline.seconds]),
    [],['Lap','Phase','Title','Lap time s','Fuel g','Next map predicted fuel saved g','Active zones','Total applied trim fractions by zone'],
    ...r.history.map(v=>[v.lap,v.phase,v.title,v.run.seconds,v.run.grams,v.prediction,v.map.filter(Boolean).length,v.map.join(';')]),
    [],['Zone','Start m','End m','Length m','Learned max reduction','Tests'],
    ...r.zones.map((z,i)=>[z.label,z.at,z.end,z.meters,r.finalMap[i],r.observations[i].length])
  ];
  exportFile('rice-racing-simulation-results.csv',rows.map(row=>row.map(csvCell).join(',')).join('\r\n'));
}

function canvas(id) {
  const element=$(id);
  const box=element.getBoundingClientRect();
  const w=box.width,h=box.height,dpr=Math.min(2,window.devicePixelRatio||1);
  if(w<10||h<10)return null;
  const pw=Math.round(w*dpr),ph=Math.round(h*dpr);
  if(element.width!==pw||element.height!==ph){element.width=pw;element.height=ph;}
  const c=element.getContext('2d');
  c.setTransform(dpr,0,0,dpr,0,0);
  c.clearRect(0,0,w,h);
  c.font='11px '+cssFont;c.lineCap='round';c.lineJoin='round';
  return {c,w,h};
}

function path(c,points,stroke,width,dash=[]){
  if(!points.length)return;
  c.beginPath();c.strokeStyle=stroke;c.lineWidth=width;c.setLineDash(dash);
  c.moveTo(points[0][0],points[0][1]);for(const [x,y] of points.slice(1))c.lineTo(x,y);
  c.stroke();c.setLineDash([]);
}
function dot(c,x,y,r,fill,outline){
  c.beginPath();c.arc(x,y,r,0,Math.PI*2);c.fillStyle=fill;c.fill();
  if(outline){c.strokeStyle=outline;c.lineWidth=1.3;c.stroke();}
}

function drawTrack(){
  if(!result)return;
  const area=canvas('track');
  if(!area)return;
  const {c,w,h}=area, {track,zones}=result, selectedLap=result.history[selected];
  const margin=w<420?28:34;
  const minX=Math.min(...track.points.map(p=>p.x)),maxX=Math.max(...track.points.map(p=>p.x));
  const minY=Math.min(...track.points.map(p=>p.y)),maxY=Math.max(...track.points.map(p=>p.y));
  const zoom=Math.min((w-2*margin)/Math.max(1,maxX-minX),(h-2*margin)/Math.max(1,maxY-minY));
  const left=(w-(maxX-minX)*zoom)/2, top=(h-(maxY-minY)*zoom)/2;
  const positions=track.points.map(p=>[left+(p.x-minX)*zoom,top+(maxY-p.y)*zoom]);
  for(let x=0;x<w;x+=22)for(let y=0;y<h;y+=22){
    c.fillStyle='#1d3061';c.fillRect(x,y,1.3,1.3);
  }
  path(c,[...positions,positions[0]],'#142c65',17);
  path(c,[...positions,positions[0]],'#456497',7);
  path(c,[...positions,positions[0]],'#5778ad',1.2);
  zones.forEach((z,i)=>{
    let span=[...z.items,z.items.at(-1)+1].map(j=>positions[j%positions.length]);
    path(c,span,selectedLap.map[i]?color.gold:'#aebacf',selectedLap.map[i]?8:5,selectedLap.map[i]?[]:[3,5]);
    if(w>=400){
      const [x,y]=span[Math.floor(span.length/2)];
      const side=x>w/2?1:-1;
      c.font='bold 10px '+cssFont;
      c.textAlign='center';c.textBaseline='middle';
      const bx=x+side*14, by=y+(y>h*.55?13:-13);
      dot(c,bx,by,9,'#102958','#647eab');
      c.fillStyle=selectedLap.map[i]?color.gold:'#e0e8fb';
      c.fillText(String(i+1),bx,by+.3);
    }
  });
  const [sx,sy]=positions[0];
  const [nx,ny]=positions[1];
  const angle=Math.atan2(ny-sy,nx-sx);
  c.save();c.translate(sx,sy);c.rotate(angle);
  c.fillStyle='white';
  for(let i=0;i<2;i++)for(let j=0;j<4;j++){
    if((i+j)%2===0)c.fillRect(-3+i*3,-8+j*4,3,4);
  }
  c.restore();
  const pos=Number($('progress').value);
  const [px,py]=positions[pos];
  dot(c,px,py,8,'#ffffff23');
  dot(c,px,py,4.4,'white',color.navy);
  $('position').textContent=fmt(pos*track.ds,0)+' m';
}

function axes(area,xMax,yMin,yMax,xLabel,yLabel) {
  const {c,w,h}=area,L=w<420?42:49,R=15,T=15,B=33;
  const x=v=>L+v/Math.max(xMax,1)*(w-L-R);
  const y=v=>T+(yMax-v)/Math.max(yMax-yMin,.001)*(h-T-B);
  c.font='10px '+cssFont;c.textBaseline='middle';c.textAlign='right';c.fillStyle='#4e5b70';
  for(let i=0;i<=4;i++){
    const v=yMin+(yMax-yMin)*i/4;
    path(c,[[L,y(v)],[w-R,y(v)]],color.grid,1);
    c.fillText(yLabel(v),L-6,y(v));
  }
  c.textAlign='center';
  const steps=w<425?4:5;
  for(let i=0;i<=steps;i++){
    const v=xMax*i/steps;
    c.fillText(xLabel(v),x(v),h-B+16);
  }
  return {x,y,top:T,bottom:h-B,left:L,right:w-R};
}

function drawLearning(){
  const area=canvas('learning-chart');
  if(!result||!area)return;
  const {c}=area;
  const rows=result.history;
  const values=rows.map(row=>result.baseline.grams-row.run.grams);
  const forecast=rows.map(row=>row.prediction);
  const yMin=Math.min(0,...values)*1.05;
  const yMax=Math.max(1,...values,...forecast)*1.14;
  const a=axes(area,rows.length-1,yMin,yMax,v=>'L'+String(Math.round(v)+1),v=>fmt(v,1)+' g');
  const selectedX=a.x(selected);
  path(c,[[selectedX,a.top],[selectedX,a.bottom]],'#8a9ec3',1.1,[4,4]);
  path(c,forecast.map((p,i)=>[a.x(i),a.y(p)]),color.blue,2.0);
  values.forEach((p,i)=>dot(c,a.x(i),a.y(p),i===selected?5:3.25,color.gold,'#8f7641'));
  const supported=rows[selected].phase==='Learning';
  if(supported)dot(c,selectedX,a.y(forecast[selected]),3.3,color.blue);
}

function drawSpeed(){
  const area=canvas('speed-chart');
  if(!result||!area)return;
  const {c}=area, r=result, row=r.history[selected];
  const top=Math.ceil(Math.max(...r.baseline.speed)*3.6/20)*20+2;
  const a=axes(area,r.track.length,0,top,v=>fmt(v,0)+' m',v=>fmt(v,0));
  c.fillStyle='#edd15c55';
  row.run.cuts.forEach((fraction,i)=>{
    if(fraction>.001){
      const x=a.x(i*r.track.ds);
      c.fillRect(x,a.top,a.x((i+1)*r.track.ds)-x+.3,a.bottom-a.top);
    }
  });
  const transform=speed=>[...speed,speed[0]].map((v,i)=>[a.x(i*r.track.ds),a.y(v*3.6)]);
  path(c,transform(r.baseline.speed),'#9aa9c4',3);
  path(c,transform(row.run.speed),color.blue,2.2);
  const pos=Number($('progress').value);
  const x=a.x(pos*r.track.ds);
  path(c,[[x,a.top],[x,a.bottom]],'#7487b1',1.1,[3,4]);
  dot(c,x,a.y(row.run.speed[pos]*3.6),3.9,color.gold,color.blue);
  c.fillStyle='#4e5b70';c.font='10px '+cssFont;c.textAlign='left';
  c.fillText('km/h',6,a.top-9);
}

function drawAll(){drawTrack();drawLearning();drawSpeed();}
let resizeFrame;
new ResizeObserver(()=>{
  window.cancelAnimationFrame(resizeFrame);
  resizeFrame=window.requestAnimationFrame(drawAll);
}).observe(document.querySelector('.dashboard'));

$('setup-form').addEventListener('submit',event=>{event.preventDefault();simulate();});
$('setup-form').addEventListener('input',event=>{
  if(event.target.type==='number')setMessage($('setup-status'),'Settings changed. Run to update the results.',true);
});
$('preset').addEventListener('change',()=>{
  setMessage($('import-message'),'');
  simulate();
});
$('reset').addEventListener('click',()=>{
  importCounter++;
  Object.entries(defaults).forEach(([k,v])=>$(k).value=v);
  $('preset').value=defaultPreset;
  $('track-file').value='';
  setMessage($('import-message'),'');
  simulate();
});
$('track-file').addEventListener('change',async event=>{
  const file=event.target.files?.[0];
  if(!file)return;
  const ticket=++importCounter;
  try{
    if(file.size>5_000_000)throw Error('Use a single-lap file under 5 MB.');
    const parsed=parseTrack(file.name,await file.text());
    if(ticket!==importCounter)return;
    imported=parsed;
    $('preset').querySelector('[value=imported]').disabled=false;
    $('preset').value='imported';
    setMessage($('import-message'),file.name+' loaded.',true);
    simulate();
  }catch(error){
    if(ticket===importCounter)setMessage($('import-message'),error.message);
  }finally{if(ticket===importCounter)event.target.value='';}
});
$('template').addEventListener('click',()=>{
  const points=presets.technical.points;
  const rows=[...points,points[0]].map(p=>[p.x.toFixed(3),p.y.toFixed(3),p.z].join(','));
  exportFile('rice-racing-sample-circuit.csv','x,y,elevation_m\n'+rows.join('\n')+'\n');
});
$('download').addEventListener('click',download);
$('lap').addEventListener('input',event=>{stop();setLap(Number(event.target.value)-1);});
$('progress').addEventListener('input',()=>{drawTrack();drawSpeed();});
$('previous').addEventListener('click',()=>{stop();setLap(selected-1);});
$('next').addEventListener('click',()=>{stop();setLap(selected+1);});
$('play').addEventListener('click',play);
document.querySelectorAll('.phases button').forEach(b=>b.addEventListener('click',()=>{
  stop();
  const i=result?.history.findIndex(row=>row.phase===b.dataset.phase);
  if(i>=0){setLap(i);}
}));

$('preset').value=defaultPreset;
simulate();
