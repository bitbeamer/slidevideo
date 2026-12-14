import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdir,readFile,writeFile,readdir,copyFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {parse,stringify} from 'yaml';
const example=resolve(import.meta.dirname,'..');
const root=resolve(example,'../../..');
const suite=join(root,'runs',`tests-${Date.now()}`);
await mkdir(suite,{recursive:true});
const load=async path=>JSON.parse(await readFile(path,'utf8'));
function cli(args){const child=spawnSync(process.execPath,[join(root,'dist/cli.js'),...args,'--json'],{cwd:root,encoding:'utf8',timeout:240000,maxBuffer:1024*1024});assert.ifError(child.error);let result;try{result=JSON.parse(child.stdout);}catch{assert.fail(`CLI stdout is not one JSON document: ${child.stdout}\n${child.stderr}`);}return{code:child.status,result,stderr:child.stderr};}
function ffmpeg(args){const child=spawnSync('ffmpeg',['-v','error','-xerror',...args],{cwd:root,maxBuffer:256*1024*1024,timeout:120000});assert.ifError(child.error);assert.equal(child.status,0,child.stderr.toString());return child.stdout;}
function samples(buffer){return Array.from({length:buffer.length/4},(_,i)=>buffer.readFloatLE(i*4));}
function windowAt(pcm,start,end){return pcm.slice(Math.round(start*48000),Math.round(end*48000));}
function rms(values){return Math.sqrt(values.reduce((n,x)=>n+x*x,0)/values.length);}
function toneFraction(values,hz){let sin=0,cos=0,energy=0;for(let i=0;i<values.length;i++){const x=values[i];sin+=x*Math.sin(2*Math.PI*hz*i/48000);cos+=x*Math.cos(2*Math.PI*hz*i/48000);energy+=x*x;}return 2*(sin*sin+cos*cos)/(values.length*energy);}

test('complete production delivers calibrated visuals and scheduled narration with source audio', {timeout:240000},async()=>{
 const run=join(suite,'success');
 const {code,result,stderr}=cli(['build','--mp4','--quality','high','--verify-timing','--storyboard',join(example,'slidevideo.yaml'),'--run',run,'--cache-dir',join(example,'fixtures/speech')]);
 await writeFile(join(suite,'success-result.json'),JSON.stringify(result,null,2));
 assert.equal(code,0,`${JSON.stringify(result)}\n${stderr}`);
 assert.deepEqual(result.completed_stages,['tts','resolve','record','assemble']);
 assert.equal(result.timing_status,'accepted');
 const schedule=await load(join(run,'timing/schedule.json'));const visual=await load(join(run,'recording/visual.json'));const report=await load(join(run,'assembly/report.json'));
 assert.equal(report.quality,'high');assert.equal(report.crf,14);
 const mismatch=cli(['build','--mp4','--resume','--quality','standard','--storyboard',join(example,'slidevideo.yaml'),'--run',run,'--cache-dir',join(example,'fixtures/speech')]);
 assert.equal(mismatch.result.errors[0].code,'RUN_MODE_MISMATCH');
 assert.equal(report.decode,'passed');assert.equal(report.properties.width,1920);assert.equal(report.properties.height,1080);assert.equal(report.properties.has_audio,true);assert.ok(Math.abs(report.properties.duration_ms-schedule.duration_ms)<100);
 for(const id of ['opening:slide','phrase-slide','reveal-benefit','show-clip','clip-playback','clip-playback:ended','conclusion-speech'])assert.ok(visual.events.some(e=>e.id===id),`Missing observed event ${id}`);
 for(const id of ['phrase-slide','reveal-benefit','show-clip','clip-playback-500','clip-playback-1500']){const check=visual.timing.checks.find(c=>c.id===id);assert.ok(check,`Missing decoded evidence ${id}`);assert.ok(Math.abs(check.error_ms)+(check.uncertainty_ms??visual.timing.uncertainty_ms)<=100,`Timing exceeds target for ${id}`);}
 assert.equal(visual.timing.checks.filter(c=>c.id.startsWith('marker:')).length,6);
 const speech=await load(join(run,'speech/manifest.json'));assert.equal(speech.assets.length,2);
 const fixtureNames=await readdir(join(example,'fixtures/speech'));
 for(const asset of speech.assets){const fixture=await load(join(example,'fixtures/speech',`${asset.key}.json`));assert.equal(asset.sha256,fixture.sha256);assert.ok(fixtureNames.includes(`${asset.key}.mp3`));}
 ffmpeg(['-i',result.artifacts.video,'-f','null','-']);
 const thumbnails=ffmpeg(['-i',result.artifacts.video,'-vf','scale=8:8','-pix_fmt','rgb24','-fps_mode','passthrough','-f','rawvideo','-']);
 const colors=[[255,0,255],[0,255,255],[255,255,0],[0,255,0],[255,0,0],[0,0,255]];
 for(let frame=0;frame<thumbnails.length;frame+=192){const center=frame+(4*8+4)*3;for(const color of colors)assert.ok(!color.every((v,c)=>Math.abs(thumbnails[center+c]-v)<35),'Calibration material leaked into final video');}
 const finalPixels=ffmpeg(['-i',result.artifacts.video,'-vf','scale=320:180','-pix_fmt','rgb24','-fps_mode','passthrough','-f','rawvideo','-']);
 for(const check of visual.timing.checks.filter(c=>!c.id.startsWith('marker:'))){
   const expected=ffmpeg(['-i',check.evidence,...(check.capture_ms == null ? [] : ['-ss',String(check.capture_ms/1000)]),'-vf','scale=320:180','-frames:v','1','-pix_fmt','rgb24','-f','rawvideo','-']);
   const frame=Math.round((check.observed_ms+report.audio_origin_ms)/1000*30);const bytes=320*180*3;
   let difference=0;for(let i=0;i<bytes;i++)difference+=Math.abs(finalPixels[frame*bytes+i]-expected[i]);
   assert.ok(difference/bytes<6,`Delivered visual timing differs from accepted evidence for ${check.id}`);
 }
 const pcm=samples(ffmpeg(['-i',result.artifacts.video,'-vn','-ac','1','-ar','48000','-f','f32le','-']));
 const clip=schedule.actions.find(a=>a.id==='clip-playback');const conclusion=schedule.actions.find(a=>a.id==='conclusion-speech');
 assert.ok(toneFraction(windowAt(pcm,(clip.start_ms+500)/1000,(clip.start_ms+2500)/1000),880)>0.8,'Recognizable clip source sound is missing or covered by narration');
 assert.ok(rms(windowAt(pcm,8.1,8.4))<0.002,'The authored narration gap contains unexpected sound');
 assert.ok(rms(windowAt(pcm,1,3))>0.01,'Introduction is missing');assert.ok(rms(windowAt(pcm,(conclusion.start_ms+500)/1000,(conclusion.start_ms+2500)/1000))>0.01,'Narration did not resume');
});

test('required phrase without alignment fails before recording', {timeout:30000},async()=>{
 const directory=join(suite,'failure');const cache=join(directory,'cache');await mkdir(cache,{recursive:true});
 for(const name of await readdir(join(example,'fixtures/speech'))){const from=join(example,'fixtures/speech',name);const to=join(cache,name);if(name.endsWith('.json')){const asset=await load(from);asset.alignment=null;await writeFile(to,JSON.stringify(asset));}else await copyFile(from,to);}
 const story=parse(await readFile(join(example,'slidevideo.yaml'),'utf8'));story.alignment={provider:'none'};story.deck=join(example,'slides.md');story.media[0].src=join(example,'public/clip.mp4');
 const file=join(directory,'slidevideo.yaml');await writeFile(file,stringify(story));
 const run=join(directory,'run');const {code,result}=cli(['build','--mp4','--storyboard',file,'--run',run,'--cache-dir',cache]);
 await writeFile(join(suite,'failure-result.json'),JSON.stringify(result,null,2));
 assert.equal(code,2);assert.equal(result.status,'failed');assert.equal(result.errors[0].code,'CUE_ALIGNMENT_REQUIRED');assert.equal(result.errors[0].cue,'phrase-slide');
 const entries=await readdir(run);assert.ok(!entries.includes('recording'));assert.ok(!entries.includes('final.mp4'));
 const manifest=await load(join(run,'manifest.json'));assert.equal(manifest.stages.tts.status,'completed');assert.equal(manifest.stages.resolve.status,'failed');assert.equal(manifest.stages.record,undefined);
});


test('imported slides produce named and fallback targets and retain input fingerprints', {timeout:240000},async()=>{
 const project=join(suite,'imports','project');await mkdir(join(project,'imports'),{recursive:true});await mkdir(join(project,'public'),{recursive:true});
 for(const name of ['slides.md','slides-imported.md','imports/sections.md','public/clip.mp4'])await copyFile(join(example,name),join(project,name));
 const story=parse(await readFile(join(example,'slidevideo.yaml'),'utf8'));story.deck=join(project,'slides-imported.md');story.media[0].src=join(project,'public/clip.mp4');story.cues[0].action.target='slide-2';
 const storyboard=join(suite,'imports','slidevideo.yaml');await writeFile(storyboard,stringify(story));const run=join(suite,'imports','run');
 const {code,result,stderr}=cli(['build','--mp4','--verify-timing','--storyboard',storyboard,'--run',run,'--cache-dir',join(example,'fixtures/speech')]);
 assert.equal(code,0,`${JSON.stringify(result)}\n${stderr}`);assert.equal(result.timing_status,'accepted');
 const visual=await load(join(run,'recording/visual.json'));const report=await load(join(run,'assembly/report.json'));const manifest=await load(join(run,'manifest.json'));
 assert.equal(report.decode,'passed');assert.equal(report.properties.has_audio,true);
 for(const id of ['phrase-slide','reveal-benefit','clip-playback-500'])assert.ok(visual.timing.checks.some(check=>check.id===id),`Missing imported decoded evidence ${id}`);
 for(const name of ['slides-imported.md','slides.md','imports/sections.md'])assert.ok(manifest.inputs[join(project,name)],`Missing imported input ${name}`);
 const section=join(project,'imports/sections.md');await writeFile(section,(await readFile(section,'utf8'))+'\n<!-- Changed imported input. -->\n');
 const resumed=cli(['build','--mp4','--resume','--storyboard',storyboard,'--run',run,'--cache-dir',join(example,'fixtures/speech')]);assert.equal(resumed.code,2);assert.equal(resumed.result.errors[0].code,'RUN_MISMATCH');
});

test('deck-free card storyboard builds branded MP4 and exports static web bundle', {timeout:60000},async()=>{
 const dir=join(suite,'branding-cards');await mkdir(dir,{recursive:true});
 const logoSvg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="6" fill="#38bdf8"/><circle cx="16" cy="16" r="8" fill="#0f172a"/></svg>';
 await writeFile(join(dir,'logo.svg'),logoSvg,'utf8');
 const yaml=`version: 1
branding:
  logo: ./logo.svg
  title: Acme Studio
  subtitle: Live Demo
  mode: frame
  accent: "#38bdf8"
  background: "#0f172a"
  font: sans
scenes:
  - id: intro
    title: Opening
    card:
      layout: title
      title: Acme Studio
      subtitle: Deck-free title card
      badge: v1.0
    duration_ms: 800
  - id: body
    title: Framed Card
    card:
      layout: section
      title: Inset Frame Mode
      subtitle: Branding stays cleanly outside content
    branding:
      mode: frame
    duration_ms: 800
annotations:
  - id: callout
    scene: body
    effect: highlight
    target: { type: region, x: 0.1, y: 0.35, width: 0.4, height: 0.15 }
    at: 100
    duration_ms: 500
    appearance:
      color: "#38bdf8"
      opacity: 0.35
      padding: { x: 0.01, y: 0.01 }
`;
 const storyboard=join(dir,'slidevideo.yaml');await writeFile(storyboard,yaml,'utf8');
 const run=join(dir,'run');const outMp4=join(dir,'out.mp4');
 const built=cli(['build','--mp4','--storyboard',storyboard,'--run',run,'--output',outMp4,'--width','640','--height','360','--fps','15']);
 assert.equal(built.code,0,`${JSON.stringify(built.result)}\n${built.stderr}`);
 const report=await load(join(run,'assembly/report.json'));
 assert.equal(report.properties.width,640);assert.equal(report.properties.height,360);assert.ok(Math.abs(report.properties.duration_ms-1600)<=120);
 const webDir=join(dir,'web');
 const exported=cli(['build','--storyboard',storyboard,'--output',webDir]);
 assert.equal(exported.code,0,`${JSON.stringify(exported.result)}\n${exported.stderr}`);
 assert.equal(exported.result.bundle,join(webDir,'webvideo.json'));
 const bundle=await load(exported.result.bundle);
 assert.equal(bundle.scenes[0].kind,'card');assert.equal(bundle.scenes[0].title,'Opening');assert.equal(bundle.branding.logo,'assets/branding/logo.svg');assert.equal(bundle.fonts,'assets/fonts/manifest.json');

 const {SlidevAdapter}=await import('../../../../dist/adapters/slidev.js');
 const {loadImage,createCanvas}=await import('@napi-rs/canvas');
 const posterDeck=join(dir,'slidev-poster-deck');await mkdir(posterDeck,{recursive:true});
 await writeFile(join(posterDeck,'index.html'),`<!doctype html><html><body style="margin:0"><script>function paint(){const h=location.hash||'#/1';document.body.style.background=h.startsWith('#/2')?'rgb(0,200,80)':'rgb(220,20,20)';}window.addEventListener('hashchange',paint);paint();</script></body></html>`,'utf8');
 const posterPng=await new SlidevAdapter().capturePoster({deckDir:posterDeck,slideIndex:2,click:1,viewport:{width:320,height:180}});
 assert.ok(posterPng,'SlidevAdapter.capturePoster returned empty buffer');
 const posterImg=await loadImage(posterPng);
 assert.equal(posterImg.width,320);assert.equal(posterImg.height,180);
 const pc=createCanvas(320,180);const pctx=pc.getContext('2d');pctx.drawImage(posterImg,0,0);
 const px=pctx.getImageData(160,90,1,1).data;
 assert.ok(px[1]>150&&px[0]<50,`expected green slide #2 pixel, got rgb(${px[0]},${px[1]},${px[2]})`);
});
