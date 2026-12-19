"""One-time export of the blank search and black/white pipeline passes."""
from pathlib import Path
import json, subprocess, tempfile
from PIL import Image
from render_prospect import VIDEO, PUBLIC, REMOTION_CLI, browser_for_render

def build():
    out=VIDEO/'out/plate-lab'
    out.mkdir(parents=True,exist_ok=True)
    props=json.loads((PUBLIC/'prospect/heide-aps/render_props.json').read_text())
    props['prospect']['company']['name']=''
    with tempfile.TemporaryDirectory(dir=PUBLIC) as tmp:
        browser=browser_for_render(out)
        for name,start,end in [('phone',0,209),('black',855,1143),('white',855,1143)]:
            path=out/(name+'.mkv')
            if path.exists(): continue
            if name!='phone':
                img=Path(tmp)/(name+'.png')
                Image.new('RGB',(800,500),name).save(img)
                props['appScreenshots']['inbox']=img.relative_to(PUBLIC).as_posix()
            spec=out/'props.json'
            spec.write_text(json.dumps(props))
            dest=out/'building.mkv'
            subprocess.run(['node',str(REMOTION_CLI),'render','src/Opening.tsx','Opening',str(dest),
                '--props='+str(spec),f'--frames={start}-{end-1}','--concurrency=3','--muted','--codec=h264-mkv',
                '--image-format=png','--crf=10','--overwrite',*(['--browser-executable='+browser] if browser else [])],cwd=VIDEO,check=True)
            dest.replace(path)
if __name__=='__main__':build()
