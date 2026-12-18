#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
out=out/master
mkdir -p "$out/qa"
final="$out/Scalix_Elite_Heide_Full.mp4"
python3 - <<'PY'
from pathlib import Path
from subprocess import check_output
import json
root=Path('out/master')
lines=[]
for part,count in [('../slice',1143),('calls',2136),('work',2436),('assistant',2280),('outro',710)]:
    src=root/(part+'.mp4')
    data=json.loads(check_output(['ffprobe','-v','error','-select_streams','v','-show_streams','-of','json',str(src)]))['streams'][0]
    assert (int(data['nb_frames']),data['width'],data['height'],data['r_frame_rate'],data['time_base'],data['codec_name'])==(count,1920,1080,'30/1','1/15360','h264'),(src,data)
    lines.extend([f"file '{src.name if part!='../slice' else '../slice.mp4'}'",f'duration {count/30:.9f}'])
(root/'parts.txt').write_text('\n'.join(lines)+'\n')
cues=Path('public/english.srt').read_text().strip().split('\n\n')
start=next(i for i,c in enumerate(json.loads(Path('public/english.json').read_text())) if c['start']>=266.5)
(root/'outro.srt').write_text('\n\n'.join(cues[start:])+'\n')
PY
# The first 266.5s carry burned-in captions. The graphics-free outro has a selectable track.
ffmpeg -nostdin -v error -y -f concat -safe 0 -i "$out/parts.txt" -i "$out/master.m4a" -i "$out/outro.srt" -map 0:v:0 -map 1:a:0 -map 2:s:0 -c:v copy -c:a copy -c:s mov_text -disposition:s:0 0 -metadata:s:s:0 language=eng -metadata:s:s:0 handler_name='English • closing remarks' -metadata title='Scalix Elite | Heide ApS' -t 290.166667 -movflags +faststart "$final"
ffprobe -v error -show_entries stream=codec_name,width,height,r_frame_rate,duration,nb_frames,sample_rate,start_time -of json "$final" >"$out/qa/streams.json"
ffmpeg -nostdin -hide_banner -nostats -i "$final" -filter_complex '[0:v]split=2[qa][sample];[qa]blackdetect=d=0.025:pic_th=0.98:pix_th=0.04,freezedetect=n=-50dB:d=0.6[v];[sample]fps=2,scale=320:180,tile=6x5:padding=3:color=gray[sheet]' -map '[v]' -map 0:a:0 -af 'ebur128=peak=true:framelog=verbose' -f null - -map '[sheet]' -an -q:v 2 -y "$out/qa/sheet-%02d.jpg" >"$out/qa/inspection.log" 2>&1
cat "$out/qa/streams.json"
tail -12 "$out/qa/inspection.log"
if grep -E 'black_start:|freeze_start:|non.monoton|Error while decoding' "$out/qa/inspection.log"; then exit 1; fi
python3 - <<'PY'
import json,subprocess
from pathlib import Path
qa=Path('out/master/qa')
v,a,s=json.loads((qa/'streams.json').read_text())['streams']
assert int(v['nb_frames'])==8705 and abs(float(v['duration'])-float(a['duration']))<.034 and s['codec_name']=='mov_text'
assert len(list(qa.glob('sheet-*.jpg')))==20
pts=subprocess.check_output(['ffprobe','-v','error','-select_streams','v:0','-show_entries','packet=pts','-of','csv=p=0','out/master/Scalix_Elite_Heide_Full.mp4']).splitlines()
assert sorted(map(int,pts))==list(range(0,8705*512,512))
PY
