"""Experimental source-derived replacements. Never writes a production movie."""
from pathlib import Path
from math import sin, cos, radians, ceil
import argparse, time, subprocess, json
import cv2 as cv
import numpy as np
from PIL import Image, ImageDraw
from render_fonts import bold_caption_font

ROOT=Path(__file__).resolve().parents[1]
LAB=ROOT/'out/plate-lab'
SIZE=(1920,1080)

def clip(u):
    return max(0,min(1,u))

def smooth(t,d,l):
    u=clip((t-d)/l)
    return u*u*(3-2*u)

def quad(x,y,w,h,z,ry,rz,scale,perspective):
    """CSS transform origin at box center, perspective at canvas center."""
    result=[]
    for u,v in [(-w/2,-h/2),(w/2,-h/2),(w/2,h/2),(-w/2,h/2)]:
        a=u*cos(rz)-v*sin(rz)
        b=u*sin(rz)+v*cos(rz)
        f=perspective/(perspective-z+a*sin(ry))
        result.append([960+(x+w/2-960+a*scale*cos(ry))*f,540+(y+h/2-540+b*scale)*f])
    return np.float32(result)

def rect(w,h):
    return np.float32([(0,0),(w,0),(w,h),(0,h)])

def phone(frame,i,name):
    t=i/30
    if t<3.725:return frame
    push=smooth(t,3.23,.88)
    settle=smooth(t,4.36,1.32)
    typing=clip((t-3.99)/1.44)
    q=quad(620+138*push-430*settle,248-87*push-20*settle,400,752,
           60+t*16+push*1000-settle*710,radians(-12+13*push-14*settle),
           radians(-6+6*push-10*settle),.84+.16*push-.09*settle,1900)
    H=cv.getPerspectiveTransform(rect(400,752),q)
    # Search input starts after border, padding, inner offset, icon and gap.
    mask=Image.new('L',(1080,208))
    d=ImageDraw.Draw(mask)
    font=bold_caption_font(120)
    split=len(name)
    if font.getlength(name)>1700 and ' ' in name:
        split=min((i for i,c in enumerate(name) if c==' '),key=lambda i:abs(i-len(name)/2))
    lines=[name[:split],name[split:].strip()] if split<len(name) else [name]
    width=max(font.getlength(line) for line in lines)
    size=min(88 if len(lines)>1 else 120,int(120*1040/width))
    if size<44:raise ValueError('Use a shorter verified trading name')
    font=bold_caption_font(size)
    remaining=ceil(len(name)*typing)
    for idx,part in enumerate(lines):
        y=104 if len(lines)==1 else 54+idx*98
        line=part[:remaining]
        d.text((0,y),line,fill=255,font=font,anchor='lm')
        if remaining<=len(part):
            if typing<1:
                x=round(d.textlength(line,font=font))
                d.rectangle((x,y-size//2,x+7,y+size//2),fill=205)
            break
        remaining-=len(part)+1
    H=H@np.array([[.25,0,84],[0,.25,366.5],[0,0,1]])
    x,y,w,h=cv.boundingRect(cv.perspectiveTransform(rect(1080,208)[None],H))
    H[:2]-=np.array([[x],[y]])*H[2]
    alpha=cv.warpPerspective(np.asarray(mask),H,(w,h))
    roi=frame[y:y+h,x:x+w]
    roi[:]=cv.add(roi,cv.multiply(255-roi,cv.cvtColor(alpha,cv.COLOR_GRAY2BGR),scale=1/255))
    return frame

def alignment(img):
    view=cv.resize(img,(800,500))
    contours=cv.findContours(cv.inRange(view,(0,24,40),(38,85,125)),cv.RETR_EXTERNAL,cv.CHAIN_APPROX_SIMPLE)[0]
    buttons=sorted((x,y) for x,y,w,h in map(cv.boundingRect,contours) if 65<w<80 and 21<h<32)
    if len(buttons)!=3 or any(abs(x-t)>3 or abs(y-buttons[0][1])>2 for (x,y),t in zip(buttons,[399,504,610])):
        raise ValueError('Unrecognized board layout. Review capture before rendering.')
    return buttons[0][1]-344

def dashboard(black,white,i,img,dy):
    a=(855+i)/30-28.49
    z=smooth(a,1.42,2.43)
    pan=smooth(a,4.37,2.47)
    back=smooth(a,7.04,2.31)
    factor=2.02+z*2.36-back*1.42+a*.034
    target=400+z*39+pan*109-back*49
    x=960-target*factor+18*sin(a*1.6)
    y=493+9*sin(a*1.12)-(225+z*(130+dy)-back*18)*factor
    offset=-(1-clip(a/.62))**4
    q=quad(x,y,800*factor,500*factor,offset*520,radians(offset*10),0,1,1850)
    H=cv.getPerspectiveTransform(rect(img.shape[1],img.shape[0]),q)
    shot=cv.warpPerspective(img,H,SIZE,borderMode=cv.BORDER_REPLICATE)
    transmission=cv.subtract(white,black)
    transmission[transmission<5]=0
    return cv.add(black,cv.multiply(shot,transmission,scale=1/255))

def render(kind,name,img,out):
    started=time.perf_counter()
    paths=['phone'] if kind=='phone' else ['black','white']
    dy=alignment(img) if kind=='dashboard' else 0
    frames=209 if kind=='phone' else 288
    caps=[cv.VideoCapture(str(LAB/(k+'.mkv'))) for k in paths]
    dest=out/(kind+'.mp4')
    with subprocess.Popen(['ffmpeg','-v','error','-y','-f','rawvideo','-pix_fmt','bgr24','-s','1920x1080',
        '-r','30','-i','-','-an','-c:v','libx264','-threads','3','-preset','veryfast','-crf','14','-pix_fmt','yuv420p',dest],stdin=subprocess.PIPE) as enc:
        for i in range(frames):
            inputs=[cap.read()[1] for cap in caps]
            if any(f is None for f in inputs):raise RuntimeError('Missing or incomplete plate: '+kind)
            frame=phone(inputs[0],i,name) if kind=='phone' else dashboard(*inputs,i,img,dy)
            enc.stdin.write(memoryview(frame))
        enc.stdin.close()
        if enc.wait():raise RuntimeError('Encoding failed')
    for cap in caps:cap.release()
    print(kind,frames,round(time.perf_counter()-started,2),'seconds',flush=True)

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--props',type=Path,required=True)
    parser.add_argument('--out',type=Path,required=True)
    parser.add_argument('--scene',choices=['phone','dashboard','both'],default='both')
    args=parser.parse_args()
    data=json.loads(args.props.read_text(encoding='utf-8'))
    name=data['prospect']['company']['name'].strip()
    path=(ROOT/'public'/data['appScreenshots']['inbox']).resolve()
    if not name or not path.is_relative_to(args.props.parent.resolve()):raise ValueError('Check prospect inputs')
    img=cv.imread(str(path))
    if img is None or img.shape[1]*5!=img.shape[0]*8:raise ValueError('Use 16:10 inbox capture')
    args.out.mkdir(parents=True,exist_ok=True)
    cv.setNumThreads(3)
    for kind in ['phone','dashboard']:
        if args.scene in (kind,'both'):render(kind,name,img,args.out)
