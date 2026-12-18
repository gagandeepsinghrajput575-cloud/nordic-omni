"""Stereo editorial mix from original camera audio. Master after all transitions."""
from pathlib import Path
import json,subprocess as sp,os,re
os.chdir(Path(__file__).resolve().parents[1])
os.makedirs('out/qa',exist_ok=True)
ff=['ffmpeg','-y','-hide_banner','-nostats']
inputs=['-i','public/video/Scalix_Elite_Master_Edited.mp4','-i','public/audio/calm_documentary_bed.wav']
mix=['[0:a]atrim=0:38.1,highpass=f=68,acompressor=threshold=0.115:ratio=1.9:attack=12:release=130:makeup=1.18[vo]','[1:a]atrim=0:38.1,equalizer=f=2000:t=q:w=1.3:g=-2,volume=-9dB,afade=in:d=0.48,afade=out:st=37.15:d=.95[bed]']
labels='[vo][bed]'
for i,(t,s,v) in enumerate([(1.82,'card_slide',-9),(3.15,'ui_click',-6),(3.43,'sub_whoosh',-15),*[(4+j*.157,'ui_click',-13-j%3) for j in range(9)],(5.97,'card_slide',-9),(7,'sub_whoosh',-15),(8.72,'card_slide',-7),(10.32,'ui_click',-7),(12.42,'card_slide',-10),(13.55,'card_slide',-10),(14.68,'sub_whoosh',-13),(15.7,'card_slide',-6),(17.12,'card_slide',-7),(18.45,'card_slide',-6),(20.86,'card_slide',-10),(23.46,'card_slide',-4),(24.29,'card_slide',-6),(27.407,'stamp',-9),(28.56,'sub_whoosh',-13),(32.19,'ui_click',-10),(34.77,'ui_click',-11)]):
 inputs+=['-i','public/audio/sfx_'+s+'.wav']
 mix.append(f'[{i+2}:a]volume={v}dB,adelay={round(t*1000)}:all=1[x{i}]')
 labels+=f'[x{i}]'
mix.append(labels+f'amix=inputs={i+3}:normalize=0:duration=first,afade=out:st=37.93:d=0.17[all]')
sp.run(ff+['-v','error']+inputs+['-filter_complex',';'.join(mix).replace('d=.95','d=0.95'),'-map','[all]','-ar','48000','-ac','2','-c:a','pcm_f32le','out/mix.wav'],check=True)
norm='loudnorm=I=-14:TP=-1.7:LRA=5:print_format=json'
cmd=ff+['-i','out/mix.wav','-af']
raw=sp.run(cmd+[norm,'-f','null','-'],stderr=sp.PIPE,check=True,text=True).stderr
m=json.loads(re.findall(r'\{[^{}]*"input_i"[^{}]*\}',raw)[-1]);Path('out/qa/loudnorm.json').write_text(json.dumps(m,indent=2))
stats=':'.join('measured_'+k+'='+m['input_'+k.lower()] for k in ['I','TP','LRA','thresh'])
sp.run(cmd+[norm+':linear=true:'+stats+':offset='+m['target_offset'],'-ar','48000','-b:a','256k','out/master.m4a'],check=True)
