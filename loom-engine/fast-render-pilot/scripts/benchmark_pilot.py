"""Local, offline pilot only. No app, cloud account or production job is needed."""
from pathlib import Path
import json, subprocess as sp, sys, time, platform, tempfile
from pilot_composite import ROOT, LAB

def run(*args):
    sp.run([sys.executable,*args],check=True)

def measure():
    report={'system':platform.platform(),'cpu':platform.processor(),'runs':[]}
    for slug,caller in [('heide-aps','gagan'),('toemrer-snedker-bjarne-kirkegaard','tanishka')]:
        src=ROOT/'public/prospect'/slug
        dest=LAB/slug
        dest.mkdir(exist_ok=True)
        started=time.perf_counter()
        run(ROOT/'scripts/loom_intro.py','--caller',caller,'--clip',ROOT/f'takes/intro-{caller}.mov',
            '--master',LAB/'one-second-body.mp4','--prospect',src,'--out',dest/'opening-with-handle.mp4')
        split=time.perf_counter()
        run(ROOT/'scripts/pilot_composite.py','--props',src/'render_props.json','--out',dest)
        end=time.perf_counter()
        for name,expected in [('opening-with-handle',336),('phone',209),('dashboard',288)]:
            raw=sp.check_output(['ffprobe','-v','error','-select_streams','v:0','-show_entries',
                'stream=width,height,r_frame_rate,nb_frames','-of','json',dest/(name+'.mp4')])
            v=json.loads(raw)['streams'][0]
            if (v['width'],v['height'],v['r_frame_rate'],int(v['nb_frames']))!=(1920,1080,'30/1',expected):
                raise ValueError((name,v))
        report['runs'].append(dict(slug=slug,caller=caller,opening_seconds=split-started,
            phone_and_dashboard_seconds=end-split,total_seconds=end-started))
    print(json.dumps(report,indent=2))
    (ROOT/'results.json').write_text(json.dumps(report,indent=2))
if __name__=='__main__':measure()
