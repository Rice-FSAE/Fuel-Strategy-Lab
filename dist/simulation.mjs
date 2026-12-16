import {michigan2023Centerline} from './michigan-2023-ic.mjs';

const G = 9.81;
const RHO = 1.20;
const GASOLINE_G_PER_L = 745;
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const smooth = value => clamp(value, 0, 1) ** 2 * (3 - 2 * clamp(value, 0, 1));
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
export const defaults = Object.freeze({
  mass: 300, power: 56, cd: 0.95, area: 0.95, top: 105, grip: 1.15, brake: 1.25,
  drive: 0.97, rr: 0.017, efficiency: 0.92, bsfc: 300, idle: 0.25,
  budget: 0.06, laps: 7, maxCut: 76
});
export const defaultPreset = 'michigan';

function rounded(points, tangents) {
  return points.flatMap(([x, y], i) => {
    const [px, py] = points[(i + points.length - 1) % points.length];
    const [nx, ny] = points[(i + 1) % points.length];
    const before = Math.hypot(px - x, py - y), after = Math.hypot(nx - x, ny - y);
    const d = Math.min(tangents[i], 0.38 * before, 0.38 * after);
    const a = [x + d * (px - x) / before, y + d * (py - y) / before];
    const b = [x + d * (nx - x) / after, y + d * (ny - y) / after];
    return Array.from({length: 21}, (_, k) => {
      const t = k / 20, u = 1 - t;
      return {x: u*u*a[0] + 2*u*t*x + t*t*b[0], y: u*u*a[1] + 2*u*t*y + t*t*b[1], z: 0};
    });
  });
}

export const presets = {
  michigan: {
    name: '2023 Michigan IC Endurance',
    type: 'Digitized event circuit',
    points: michigan2023Centerline
  },
  technical: {name: 'Technical Endurance', points: rounded(
    [[20, 0], [145, 0], [160, 45], [242, 58], [277, 120], [249, 171], [160, 155], [127, 211],
     [49, 214], [31, 166], [81, 132], [46, 88], [-12, 69], [-25, 17]],
    [18, 16, 19, 28, 24, 24, 18, 20, 23, 14, 20, 15, 19, 26])},
  flow: {name: 'Fast Test Circuit', points: rounded(
    [[0,0],[238,0],[320,46],[365,130],[253,168],[230,249],[87,250],[17,196],[-58,124],[-58,30]],
    [30,30,34,32,30,28,40,32,30,32])}
};

export function geographic(points) {
  const [lon0, lat0] = points[0];
  const mx = 111319.49 * Math.cos(lat0 * Math.PI / 180);
  return points.map(([lon, lat, z]) => ({
    x: (lon - lon0) * mx, y: (lat - lat0) * 111132.92, z: Number.isFinite(z) ? z : 0
  }));
}

export function parseTrack(name, text) {
  if (text.length > 5_000_000) throw Error('Use a single-lap file under 5 MB.');
  const ext = name.split('.').pop().toLowerCase();
  let points;
  if (ext === 'gpx') {
    const xml = new DOMParser().parseFromString(text, 'application/xml');
    if (xml.getElementsByTagName('parsererror').length) throw Error('This GPX file could not be read.');
    const track = [...xml.getElementsByTagNameNS('*','trkseg')];
    const route = [...xml.getElementsByTagNameNS('*','rte')];
    if (track.length > 1 || (!track.length && route.length > 1)) {
      throw Error('Export a single continuous lap as one GPX track segment or route.');
    }
    const candidates = [...xml.getElementsByTagNameNS('*','trkpt')];
    const nodes = candidates.length ? candidates : [...xml.getElementsByTagNameNS('*','rtept')];
    points = nodes.map(node => {
      const number = key => node.hasAttribute(key) ? Number(node.getAttribute(key)) : NaN;
      return [number('lon'), number('lat'), Number(node.getElementsByTagNameNS('*','ele')[0]?.textContent)];
    });
    checkCoordinates(points);
    points = geographic(points);
  } else if (ext === 'geojson' || ext === 'json') {
    let geometry = JSON.parse(text);
    if (geometry.type === 'FeatureCollection') {
      if (geometry.features.length !== 1) throw Error('Use a GeoJSON FeatureCollection with a single lap.');
      geometry = geometry.features[0];
    }
    if (geometry.type === 'Feature') geometry = geometry.geometry;
    if (geometry?.type !== 'LineString') throw Error('GeoJSON must contain a single LineString for one lap.');
    points = geometry.coordinates;
    checkCoordinates(points);
    points = geographic(points);
  } else if (ext === 'csv') {
    const lines = text.replace(/^\uFEFF/,'').trim().split(/\r?\n/).filter(line => line.trim());
    const divider = lines[0]?.includes(';') ? ';' : lines[0]?.includes('\t') ? '\t' : ',';
    const read = line => line.split(divider).map(t => t.trim().replace(/^"|"$/g,''));
    const headers = read(lines.shift() || '').map(s => s.toLowerCase().replace(/[^a-z\d]/g,''));
    const find = options => headers.findIndex(s => options.includes(s));
    const e = find(['elevation','elevationm','ele','alt','altitude','altitudem','z','zm']);
    const x = find(['x','xm','easting']), y = find(['y','ym','northing']);
    const lat = find(['lat','latitude']), lon = find(['lon','lng','longitude']);
    const geo = lat >= 0 && lon >= 0;
    if (!geo && (x < 0 || y < 0)) throw Error('CSV needs x,y in meters or latitude,longitude in degrees.');
    const num = (row, index) => row[index]?.trim() ? Number(row[index]) : NaN;
    const rows = lines.map(read);
    if (geo) {
      points = rows.map(row => [num(row,lon), num(row,lat), num(row,e)]);
      checkCoordinates(points);
      points = geographic(points);
    } else {
      points = rows.map(row => ({x:num(row,x),y:num(row,y),z:e < 0 ? 0 : num(row,e) || 0}));
    }
  } else throw Error('Choose a GPX, GeoJSON or CSV track file.');
  return prepareTrack(points, name.replace(/\.[^.]+$/,''), 'Imported track');
}

function checkCoordinates(points) {
  if (!Array.isArray(points) || !points.length || points.some(row =>
    !Array.isArray(row) || !Number.isFinite(row[0]) || Math.abs(row[0]) > 180 ||
    !Number.isFinite(row[1]) || Math.abs(row[1]) > 90)) {
    throw Error('Check that every longitude and latitude is a valid number in degrees.');
  }
}

export function prepareTrack(raw, name, type = 'Synthetic circuit') {
  if (!raw || raw.length < 5 || raw.some(p => !Number.isFinite(p.x) || !Number.isFinite(p.y))) {
    throw Error('The track needs at least five valid centerline coordinates.');
  }
  const source = [];
  for (const p of raw) {
    if (!source.length || distance(p, source.at(-1)) > 0.30) source.push(p);
  }
  if (source.length > 1 && distance(source[0],source.at(-1)) < 0.3) source.pop();
  if (source.length < 5) throw Error('The track needs at least five distinct coordinates.');
  const cumulative = [0];
  for (let i = 0; i < source.length; i++) {
    cumulative.push(cumulative[i] + distance(source[i],source[(i + 1) % source.length]));
  }
  const length = cumulative.at(-1);
  const gap = length - cumulative.at(-2);
  if (type === 'Imported track' && gap > Math.max(12, Math.min(80, length * 0.07))) {
    throw Error('The start and end are too far apart. Import one closed lap with nearby endpoints.');
  }
  if (length < 120 || length > 30000) throw Error('Enter a closed circuit between 120 m and 30 km.');
  const count = Math.min(2000, Math.ceil(length / 5));
  const ds = length / count;
  let j = 0;
  const points = Array.from({length:count}, (_,i) => {
    const s = ds * i;
    while (cumulative[j+1] < s) j++;
    const p = source[j], q = source[(j+1)%source.length];
    const t = (s - cumulative[j]) / (cumulative[j+1] - cumulative[j]);
    return {x:p.x + (q.x-p.x)*t, y:p.y + (q.y-p.y)*t, z:(p.z||0) + ((q.z||0)-(p.z||0))*t};
  });
  const maxGap = cumulative.slice(1).reduce((max, d, i) => Math.max(max, d - cumulative[i]), gap);
  const sample = i => points[(i+count)%count];
  const smoothed = points.map((p,i) => ({
    x: (sample(i-1).x+2*p.x+sample(i+1).x)/4,
    y: (sample(i-1).y+2*p.y+sample(i+1).y)/4
  }));
  const stride = Math.max(1, Math.round(10 / ds));
  const curve = smoothed.map((b,i) => {
    const a = smoothed[(i-stride+count)%count], c = smoothed[(i+stride)%count];
    const cross = (b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x);
    const denom = distance(a,b)*distance(b,c)*distance(c,a);
    return denom < 1e-6 ? 0 : clamp(2*cross/denom,-0.35,0.35);
  });
  const grade = points.map((_,i) => clamp((sample(i+2).z-sample(i-2).z)/(4*ds),-.16,.16));
  return {name,type,length,points,count,ds,curve,grade,maxGap,gap,sourceCount:source.length};
}

function lap(track, car, cuts = new Float64Array(track.count), simulated = false) {
  const {count, ds, curve, grade} = track;
  const mass = car.mass;
  const grip = car.grip * (simulated ? .985 : 1) * G;
  const power = car.power * 1000 * (simulated ? .95 : 1);
  const dragK = .5 * RHO * car.cd * car.area * (simulated ? 1.035 : 1);
  const top = car.top / 3.6;
  const speed = Float64Array.from(curve,k=>Math.min(top,Math.sqrt(grip/Math.max(Math.abs(k),1e-6))));
  const driveFactor = Float64Array.from(curve, (_,i) => simulated
    ? 1 + .055 * Math.sin(i * ds / 61 + .72) + .035 * Math.sin(i * ds / 23) : 1);
  const drag = (i,v) => dragK*v*v + mass*G*(car.rr+grade[i]);
  const spareGrip = (i,v) => Math.sqrt(Math.max(.035, 1 - (v*v*Math.abs(curve[i])/grip)**2));
  const accel = (i,v) => {
    const force = Math.min(car.drive*G*mass*spareGrip(i,v), power*driveFactor[i]/Math.max(4,v));
    return (force*(1-cuts[i])-drag(i,v))/mass;
  };
  const brake = (i,v) => Math.max(.2, car.brake*G*spareGrip(i,v)+drag(i,v)/mass);
  for (let cycle=0;cycle<24;cycle++) {
    let maxChange=0;
    for (let i=count-1;i>=0;i--) {
      const next=(i+1)%count;
      const limit=Math.sqrt(Math.max(2, speed[next]**2+2*ds*brake(i,speed[next])));
      if (limit<speed[i]) {maxChange=Math.max(maxChange,speed[i]-limit);speed[i]=limit;}
    }
    for (let i=0;i<count;i++) {
      const next=(i+1)%count;
      const a=accel(i,speed[i]);
      let estimate=Math.sqrt(Math.max(2,speed[i]**2+2*ds*a));
      if (estimate>speed[i]) {
        estimate=Math.sqrt(Math.max(2,speed[i]**2+2*ds*accel(i,(estimate+speed[i])/2)));
      }
      if (estimate<speed[next]) {maxChange=Math.max(maxChange,speed[next]-estimate);speed[next]=estimate;}
    }
    if (maxChange<.001) break;
  }
  const force = new Float64Array(count), fuel = new Float64Array(count), time = new Float64Array(count);
  const acceleration = new Float64Array(count), cumulativeTime=new Float64Array(count+1), cumulativeFuel=new Float64Array(count+1);
  for (let i=0;i<count;i++) {
    const next=(i+1)%count, v=(speed[i]+speed[next])/2;
    const a=(speed[next]**2-speed[i]**2)/(2*ds);
    acceleration[i]=a;
    force[i]=Math.max(0,mass*a+drag(i,v));
    time[i]=ds/Math.max(1,v);
    const wheelWatts=force[i]*v;
    const load=clamp(wheelWatts/power,0,1);
    const correction=simulated ? 1.045 + .11*(1-load) + .045*Math.sin(i*ds/78) : 1;
    const firing = force[i]>1 || v<9;
    fuel[i]=firing ? time[i]*(car.idle + wheelWatts/1000/car.efficiency*car.bsfc*correction/3600) : 0;
    cumulativeTime[i+1]=cumulativeTime[i]+time[i];
    cumulativeFuel[i+1]=cumulativeFuel[i]+fuel[i];
  }
  return {speed,force,fuel,time,acceleration,cumulativeTime,cumulativeFuel,cuts,
    seconds:cumulativeTime[count],grams:cumulativeFuel[count]};
}

function findZones(track, reference, windowMeters = 85) {
  const {count,ds,curve}=track;
  const straight=i=>Math.abs(curve[i])<0.014 && reference.speed[i]**2*Math.abs(curve[i])<.54*G;
  const braking=i=>reference.acceleration[i]<-1.22 && reference.force[i]<1;
  const wrap=i=>(i+count)%count;
  const zones=[], assigned=new Set();
  for(let start=0;start<count;start++) {
    if(!braking(start)||braking(wrap(start-1))) continue;
    const items=[];
    for(let k=1;k<=Math.floor(windowMeters/ds);k++) {
      const i=wrap(start-k);
      if(!straight(i)||braking(i)||assigned.has(i)) break;
      items.unshift(i);
    }
    if(items.length*ds<20)continue;
    // Leave the upstream portion of a short straight for corner exit and throttle recovery.
    if(items.length*ds<55)items.splice(0,Math.ceil(items.length*.33));
    if(items.length*ds<15)continue;
    for(const i of items)assigned.add(i);
    zones.push({items,at:items[0]*ds,end:wrap(items.at(-1)+1)*ds,brakeAt:start*ds,meters:items.length*ds});
  }
  return zones.sort((a,b)=>a.at-b.at).map((z,i)=>({...z,id:i,label:'Zone '+(i+1)}));
}

function trimProfile(track,zones,map) {
  const cuts=new Float64Array(track.count);
  zones.forEach((zone,z)=>zone.items.forEach((i,k)=>{
    const enter=smooth((k+.5)*track.ds/16);
    const exit=smooth((zone.items.length-k-.5)*track.ds/8);
    cuts[i]=map[z]*enter*exit;
  }));
  return cuts;
}

const delta=(baseline, test)=>({cost:test.seconds-baseline.seconds,saved:baseline.grams-test.grams});
const rbf=(x,y)=>Math.exp(-.5*((x-y)/.40)**2);

function cholesky(grid) {
  const n=grid.length,L=Array.from({length:n},()=>new Float64Array(n));
  for(let i=0;i<n;i++)for(let j=0;j<=i;j++){
    let s=grid[i][j];
    for(let k=0;k<j;k++)s-=L[i][k]*L[j][k];
    L[i][j]=i===j?Math.sqrt(Math.max(1e-10,s)):s/L[j][j];
  }
  return L;
}
function forward(L, r) {
  const v=new Float64Array(L.length);
  for(let i=0;i<L.length;i++){
    let s=r[i];for(let j=0;j<i;j++)s-=L[i][j]*v[j];
    v[i]=s/L[i][i];
  }
  return v;
}
function dot(a,b) {let s=0;for(let i=0;i<a.length;i++)s+=a[i]*b[i];return s;}

function forecast(probes,prior,observations,maxCut) {
  const train=[{cut:0,cost:0,saved:0},...observations];
  const L=cholesky(train.map((a,i)=>train.map((b,j)=>rbf(a.cut/maxCut,b.cut/maxCut)+(i===j?.007:0))));
  const metric=(name,floor)=>{
    const scale=Math.max(floor,...prior.map(p=>Math.abs(p[name])))*.47;
    return {scale, vector:forward(L,train.map(p=>{
      const q=prior.find(k=>k.cut===p.cut);
      return (p[name]-(q?.[name]??0))/scale;
    }))};
  };
  const time=metric('cost',.025),fuel=metric('saved',.35);
  return probes.map((cut,i)=>{
    if(!cut)return {cut:0,cost:0,saved:0,costSd:0,fuelSd:0};
    const w=forward(L,train.map(p=>rbf(cut/maxCut,p.cut/maxCut)));
    const std=Math.sqrt(Math.max(0,1-dot(w,w)));
    return {cut,cost:Math.max(.0001,prior[i].cost+time.scale*dot(w,time.vector)),
      saved:prior[i].saved+fuel.scale*dot(w,fuel.vector),costSd:time.scale*std,fuelSd:fuel.scale*std};
  });
}

function chooseMap(estimates,budget) {
  const bins=160;
  const unit=budget/bins;
  if(budget<=0)return {map:estimates.map(()=>0),saved:0,cost:0};
  let frontier=new Array(bins+1);
  frontier[0]={saved:0,cost:0,map:[]};
  for(const zone of estimates){
    const next=new Array(bins+1);
    for(let i=0;i<=bins;i++){
      const state=frontier[i];if(!state)continue;
      for(const e of zone){
        const j=i+Math.ceil((e.cost+1.0*e.costSd)/unit);
        if(j>bins||e.saved<0)continue;
        const saved=state.saved+e.saved;
        if(!next[j]||next[j].saved<saved)next[j]={saved,cost:state.cost+e.cost,map:[...state.map,e.cut]};
      }
    }
    frontier=next;
  }
  return frontier.reduce((best,p)=>p&&(!best||p.saved>best.saved)?p:best,null)
    ?? {map:estimates.map(()=>0),saved:0,cost:0};
}

export function runSimulation(track,car) {
  for(const k of Object.keys(defaults))if(!Number.isFinite(car[k]))throw Error('Enter a valid number for each setting.');
  if(car.mass<=0||car.power<=0||car.budget<0||car.maxCut<10||car.maxCut>80||car.laps<5||car.laps>36)throw Error('Check the car settings and practice-lap count.');
  const nominal=lap(track,car), baseline=lap(track,car,undefined,true);
  const zones=findZones(track,baseline);
  const noCuts=zones.map(()=>0);
  const maxCut=car.maxCut/100;
  const levels=[0,.25,.50,.75,1].map(n=>n*maxCut);
  const candidateLap=(map,actual)=>lap(track,car,trimProfile(track,zones,map),actual);
  const isolated=(z,cut)=>noCuts.map((_,i)=>i===z?cut:0);
  const priors=zones.map((_,z)=>levels.map(cut=>({cut,...(cut?delta(nominal,candidateLap(isolated(z,cut),false)):{cost:0,saved:0})})));
  const observations=zones.map(()=>[]);
  const forecasts=()=>zones.map((_,z)=>forecast(levels,priors[z],observations[z],maxCut));
  let estimates=forecasts(), suggested=chooseMap(estimates,car.budget);
  const history=[
    {lap:1,phase:'Baseline',title:'Locate and record',detail:'Torque limiting stays off. Simulated speed and fuel establish the reference lap.',run:baseline,map:noCuts,prediction:0},
    {lap:2,phase:'Baseline',title:'Classify the lap',detail:zones.length+' eligible straight-end zones found from baseline braking and lateral load.',run:baseline,map:noCuts,prediction:suggested.saved}
  ];
  let signature='', stableFrom=null, repeated=0;
  while(history.length<car.laps && zones.length && car.budget>0){
    let choice;
    estimates.forEach((zone,z)=>zone.forEach(p=>{
      if(!p.cut||observations[z].some(o=>o.cut===p.cut))return;
      if(p.cost-p.costSd>Math.max(.08,car.budget*1.6))return;
      const pacePenalty=p.cost/Math.max(.08,car.budget);
      const value=(p.saved+1.7*p.fuelSd)/(1+2*pacePenalty)+.45*p.fuelSd+(observations[z].length===0?.13:0);
      if(!choice||value>choice.value)choice={...p,z,value};
    }));
    if(!choice)break;
    const map=isolated(choice.z,choice.cut);
    const run=candidateLap(map,true), observed=delta(baseline,run);
    observations[choice.z].push({cut:choice.cut,...observed});
    estimates=forecasts();suggested=chooseMap(estimates,car.budget);
    const next=suggested.map.map(x=>x.toFixed(4)).join(',');
    if(next===signature)repeated++;else{signature=next;repeated=1;stableFrom=null;}
    if(repeated===3 && suggested.map.some(Boolean))stableFrom=history.length-1;
    history.push({lap:history.length+1,phase:'Learning',title:'Practice · '+zones[choice.z].label,
      detail:'Tested a '+Math.round(choice.cut*100)+'% peak torque ceiling reduction in one zone. Updated the fuel and time estimates after the lap.',
      run,map,prediction:suggested.saved,observation:observed,suggestedMap:suggested.map,
      beforeTrial:{cost:choice.cost,saved:choice.saved,fuelSd:choice.fuelSd},
      afterTrial:estimates[choice.z].find(p=>p.cut===choice.cut)});
  }
  const practiceLaps=history.length;
  // Fixed comparison is a uniform cut across eligible zones, tuned against the same simulated budget.
  let fixed=baseline, fixedMap=noCuts;
  if(zones.length && car.budget>0)for(let i=1;i<=24;i++){
    const map=zones.map(()=>maxCut*i/24);
    const run=candidateLap(map,true);
    if(run.seconds-baseline.seconds<=car.budget+.00001&&run.grams<fixed.grams){fixed=run;fixedMap=map;}
  }
  let applied=suggested.map, learned=baseline, validationAttempts=0, backedOff=false;
  if(applied.some(Boolean)){
    for(let i=0;i<6;i++){
      validationAttempts++;
      const run=candidateLap(applied,true), result=delta(baseline,run);
      const accepted=result.cost<=car.budget+.00001 && result.saved>0;
      history.push({lap:history.length+1,phase:'Validation',title:accepted?'Frozen map validated':'Validation · reduce the cut',
        detail:accepted?'The held map met the simulated pace budget and saved fuel.':'This map missed the pace or fuel target. Reduce the cut before trying again.',
        run,map:applied,prediction:suggested.saved});
      if(accepted){learned=run;break;}
      backedOff=true;applied=applied.map(x=>x*.76);
    }
  }
  if(learned===baseline)applied=noCuts;
  history.push({lap:history.length+1,phase:'Active',title:learned===baseline?'Baseline map retained':'Learned map in use',
    detail:learned===baseline?'No validated fuel-saving map was available for this setup and budget.':'Replay of the validated map. Torque ceilings stay fixed during the run.',
    run:learned,map:applied,prediction:suggested.saved});
  return {track,car,zones,baseline,fixed,fixedMap,learned,finalMap:applied,history,practiceLaps,validationAttempts,stableFrom,backedOff,
    difference:delta(baseline,learned),fixedDifference:delta(baseline,fixed),observationCount:observations.reduce((n,o)=>n+o.length,0),
    observations,estimates,liters:grams=>grams/GASOLINE_G_PER_L};
}
