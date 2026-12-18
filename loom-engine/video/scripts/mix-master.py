"""Stereo editorial mix from original camera audio. Master after all transitions."""
from pathlib import Path
import json,subprocess as sp,os,re
os.chdir(Path(__file__).resolve().parents[1])
os.makedirs('out/master/qa',exist_ok=True)
ff=['ffmpeg','-y','-hide_banner','-nostats']
inputs=['-i','public/video/Scalix_Elite_Master_Edited.mp4','-i','public/audio/calm_documentary_bed.wav']
mix=['[0:a]aresample=async=1:min_hard_comp=0.001:first_pts=0,apad=whole_dur=290.166667,atrim=0:290.16667,highpass=f=68,acompressor=threshold=0.115:ratio=1.9:attack=12:release=130:makeup=1.18[vo]',"[1:a]atrim=0:290.16667,equalizer=f=2000:t=q:w=1.3:g=-2,volume='0.355+0.122*clip((t-265)/3,0,1)':eval=frame,afade=in:d=0.48,afade=out:st=287.05:d=3.11[bed]"]
labels='[vo][bed]'
hits=[(1.82,'card_slide',-9),(3.15,'ui_click',-6),(3.43,'sub_whoosh',-15),*[(4+j*.157,'ui_click',-13-j%3) for j in range(9)],(5.97,'card_slide',-9),(7,'sub_whoosh',-15),(8.72,'card_slide',-7),(10.32,'ui_click',-7),(12.42,'card_slide',-10),(13.55,'card_slide',-10),(14.68,'sub_whoosh',-13),(15.7,'card_slide',-6),(17.12,'card_slide',-7),(18.45,'card_slide',-6),(20.86,'card_slide',-10),(23.46,'card_slide',-4),(24.29,'card_slide',-6),(27.407,'stamp',-9),(28.56,'sub_whoosh',-13),(32.19,'ui_click',-10),(34.77,'ui_click',-11)]
for name,db,times in [
 ('card_slide',-9,[38.12,43.68,50.68,60.66,83.58,109.27,114.39,129.47,132.29,136.14,152.24,160.34,161.31,162.05,173.68,179,183.78,184.6,185.4,190.47,207.57,213.04,223.06,241.68]),
 ('phone_buzz',-13,[39.58,59.55,251.38]),
 ('sub_whoosh',-15,[47.42,57.5,67.79,78.61,91.82,105.08,118.37,141.73,153.87,170.28,176.56,194.96,202.37,216.85,226.64,236.16,250.76,255.47,260.35]),
 ('ui_click',-10,[72.72,74.43,77.02,80.26,86.45,87.75,96.72,111.71,116.76,122.36,147.45,149.19,150.01,155.02,157.28,175.92,180.51,198.46,199.6,200.8,209.02,220.73,229.27,234.31,236.87,239.73,244.41,247.65,253.84,257.08,262.12])]:
 hits.extend((t,name,db) for t in times)
for i,(t,s,v) in enumerate(hits):
 inputs+=['-i','public/audio/sfx_'+s+'.wav']
 mix.append(f'[{i+2}:a]volume={v}dB,adelay={round(t*1000)}:all=1[x{i}]')
 labels+=f'[x{i}]'
mix.append(labels+f'amix=inputs={i+3}:normalize=0:duration=first,apad=whole_dur=290.166667,atrim=0:290.166667,afade=out:st=289.98:d=0.18[all]')
sp.run(ff+['-v','error']+inputs+['-filter_complex',';'.join(mix).replace('d=.95','d=0.95'),'-map','[all]','-ar','48000','-ac','2','-c:a','pcm_f32le','out/master/mix.wav'],check=True)
norm='loudnorm=I=-14:TP=-1.7:LRA=5:print_format=json'
cmd=ff+['-i','out/master/mix.wav','-af']
raw=sp.run(cmd+[norm,'-f','null','-'],stderr=sp.PIPE,check=True,text=True).stderr
m=json.loads(re.findall(r'\{[^{}]*"input_i"[^{}]*\}',raw)[-1]);Path('out/master/qa/loudnorm.json').write_text(json.dumps(m,indent=2))
stats=':'.join('measured_'+k+'='+m['input_'+k.lower()] for k in ['I','TP','LRA','thresh'])
sp.run(cmd+[norm+':linear=true:'+stats+':offset='+m['target_offset'],'-ar','48000','-b:a','256k','out/master/master.m4a'],check=True)
