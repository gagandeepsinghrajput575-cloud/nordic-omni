"""Derive edit windows from the renderer. Frame indices are zero based, end excluded."""
import json
from render_prospect import CUTS, VIDEO, fingerprint
from math import ceil

def manifest():
    body=VIDEO/'out/master/intro/body.mp4'
    entries=[]
    def add(a,b,keys,mode='existing renderer'):
        entries.append(dict(id=len(entries)+1,start=a,end=b,inputs=keys.split(),mode=mode))
    add(0,306,'caller site optionalProfile firstBodyFrame','pilot: source camera and website')
    add(306,525,'name','pilot through frame 514, then existing transition')
    add(515,1010,'p0 p1 p2')
    start=0
    reusable=[]
    for end,keys in CUTS:
        if start>=704:
            if keys:
                add(start+306,end+306,keys,'pilot: two passes' if start==855 else 'existing renderer')
            else: reusable.append([start+306,end+306])
        start=end
    # 15 frames crossfade the assistant with the closing take.
    closing=306+start-15
    marks=[closing+ceil(t*30) for t in (0,4.82,13.2,16.93,29.7)]
    for a,b,key in zip(marks,marks[1:],['aiAssistant','setup','formalQuoteVat','setup']):
        add(a,b,key+' closingCamera')
    assert len(entries)==27 and marks[-1]==9177
    covered={i for e in entries for i in range(e['start'],e['end'])}
    assert len(covered)==5678 and covered.isdisjoint(i for a,b in reusable for i in range(a,b))
    return dict(fps=30,size=[1920,1080],frames=9177,body_sha256=fingerprint(body),
                convention='zero-based [start,end); overlapping points share transition frames, do not concatenate rows',
                closing_crossfade_seconds_each_side=.13,shared=reusable,points=entries)
if __name__=='__main__':
    print(json.dumps(manifest(),indent=2))
