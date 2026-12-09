"""Step 2: render the seamless 12s loop (drifting clouds, valley mist, gear turning 60 deg).

Usage: run from the workdir prep.py filled:
  python3 render.py full <out.mp4>
  python3 render.py preview <frame> [<frame> ...]   # writes fNNN.png
"""
import sys, subprocess, numpy as np
from PIL import Image
from multiprocessing import Pool
FPS,T=24,12.0; N=int(FPS*T)
plate=np.asarray(Image.open('plate.png')).astype(np.float32)
H,W,_=plate.shape
alpha=np.load('alpha_sym.npy'); CEN=tuple(np.load('center.npy')); LOGO=np.array([46.,52.,64.],np.float32)
cx,cy,R=1920,1080,200
rng=np.random.default_rng(7)
def tile_noise(h,w,beta,cut,seed):
    r=np.random.default_rng(seed); z=r.normal(size=(h,w))
    fy=np.fft.fftfreq(h)[:,None]; fx=np.fft.fftfreq(w)[None,:]; f=np.hypot(fy,fx); f[0,0]=1
    amp=f**(-beta)*np.exp(-(f/cut)**2); amp[0,0]=0
    n=np.real(np.fft.ifft2(np.fft.fft2(z)*amp)); n=(n-n.mean())/n.std(); return n.astype(np.float32)
def up(a):  # low-res float -> full res
    return np.asarray(Image.fromarray(a,'F').resize((W,a.shape[0]*W//a.shape[1]),Image.BILINEAR))
def sstep(a,b,x):
    t=np.clip((x-a)/(b-a),0,1); return t*t*(3-2*t)
# --- cloud region ---
CY=1248
yy=np.arange(CY,dtype=np.float32)[:,None]; xx=np.arange(W,dtype=np.float32)[None,:]
n1=up(tile_noise(CY//8,W//8,1.0,0.03,1))[:CY]; n2=up(tile_noise(CY//8,W//8,1.0,0.03,2))[:CY]
Lb=plate[:CY].mean(2)
wc=(sstep(1200,700,yy)*sstep(60,95,Lb)).astype(np.float32)   # 0 on mountains / low haze
D=110.0
edge=sstep(0,500,xx)*sstep(0,250,yy)
vx=(D*(1+0.6*n1)*wc*edge).astype(np.float32); vy=(D*0.22*n2*wc*edge).astype(np.float32)
def bil(img,x,y):
    x=np.clip(x,0,img.shape[1]-1.001); y=np.clip(y,0,img.shape[0]-1.001)
    x0=x.astype(np.int32); y0=y.astype(np.int32); fx=(x-x0)[...,None]; fy=(y-y0)[...,None]
    a=img[y0,x0]; b=img[y0,x0+1]; c=img[y0+1,x0]; d=img[y0+1,x0+1]
    return (a*(1-fx)+b*fx)*(1-fy)+(c*(1-fx)+d*fx)*fy
# --- fog ---
FS=4; fh,fw=H//FS,W//FS
fogn=tile_noise(fh,fw,1.2,0.05,3)
fyy=np.arange(fh,dtype=np.float32)[:,None]*FS; fxx=np.arange(fw,dtype=np.float32)[None,:]
band=(sstep(1000,1300,fyy)*sstep(1800,1450,fyy)).astype(np.float32)
FOG=np.array([218.,222.,226.],np.float32); FD=220.0/FS
def wrap_bil(n,x,y):
    h,w=n.shape; x0=np.floor(x).astype(np.int32); y0=np.floor(y).astype(np.int32); fx=x-x0; fy=y-y0
    x0%=w; y0%=h; x1=(x0+1)%w; y1=(y0+1)%h
    return (n[y0,x0]*(1-fx)+n[y0,x1]*fx)*(1-fy)+(n[y1,x0]*(1-fx)+n[y1,x1]*fx)*fy
def flow_blend(t,sample):
    p1=(t/T)%1.0; p2=(p1+0.5)%1.0; lerp=abs((0.5-p1)/0.5)
    return sample(p1)*(1-lerp)+sample(p2)*lerp
def frame(i):
    t=i/FPS; out=plate.copy()
    out[:CY]=flow_blend(t,lambda p: bil(plate,xx-p*vx,yy-p*vy))
    f=flow_blend(t,lambda p: wrap_bil(fogn,fxx-p*FD+0*fyy,fyy/FS+0*fxx-p*FD*0.15))
    breath=0.8+0.2*np.sin(2*np.pi*t/T)
    fa=np.clip(0.5+0.35*f,0,1)*band*0.26*breath
    fa=up(fa.astype(np.float32))[:H,:,None]
    out=out*(1-fa)+FOG*fa
    # logo, 60 deg per loop (6-fold symmetry), clockwise
    ang=-60.0*t/T
    a=np.asarray(Image.fromarray(alpha,'F').rotate(ang,resample=Image.BICUBIC,center=CEN))
    a=np.clip(a,0,1)[...,None]
    reg=out[cy-R:cy+R,cx-R:cx+R]; out[cy-R:cy+R,cx-R:cx+R]=reg*(1-a)+LOGO*a
    # ordered dither to avoid banding
    out+=rng_d[(np.arange(H)%64)[:,None],(np.arange(W)%64)[None,:]][...,None]
    return np.clip(out+0.5,0,255).astype(np.uint8).tobytes()
rng_d=(np.random.default_rng(9).random((64,64)).astype(np.float32)-0.5)
if __name__=='__main__':
    mode=sys.argv[1]
    if mode=='preview':
        for i in map(int,sys.argv[2:]):
            Image.frombytes('RGB',(W,H),frame(i)).save(f'f{i:03d}.png')
    else:
        outp=sys.argv[2]
        ff=subprocess.Popen(['ffmpeg','-y','-loglevel','error','-f','rawvideo','-pix_fmt','rgb24','-s',f'{W}x{H}','-r',str(FPS),'-i','-',
            '-c:v','libx264','-preset','slow','-crf','14','-tune','film','-g','96','-bf','0','-pix_fmt','yuv420p','-movflags','+faststart',outp],stdin=subprocess.PIPE)
        with Pool(12) as pool:
            for k,b in enumerate(pool.imap(frame,range(N),chunksize=2)):
                ff.stdin.write(b)
                if k%24==0: print(k,flush=True)
        ff.stdin.close(); ff.wait(); print('done',ff.returncode)
