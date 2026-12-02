import numpy as np, soundfile as sf
from scipy import signal
SR=44100; D=27.0; N=int(D*SR); t=np.arange(N)/SR; out=np.zeros((N,2))
def pluck(f,dur=1.2):
    n=int(dur*SR); tt=np.arange(n)/SR
    y=sum(np.sin(2*np.pi*f*k*tt)*np.exp(-tt*(2.5+k*1.5))/k for k in (1,2,3,4))
    return y*(1-np.exp(-tt*400))
def put(sig,at,g,pan=0):
    s=int(at*SR); e=min(N,s+len(sig)); a=(pan+1)*np.pi/4
    out[s:e,0]+=sig[:e-s]*g*np.cos(a); out[s:e,1]+=sig[:e-s]*g*np.sin(a)
# upbeat arpeggio bed at 112 bpm: C - G - Am - F
chords=[[261.6,329.6,392.0,523.3],[196.0,246.9,293.7,392.0],[220.0,261.6,329.6,440.0],[174.6,220.0,261.6,349.2]]
beat=60/112; k=0; tm=0.4
while tm<D-0.6:
    ch=chords[(k//8)%4]; f=ch[k%4] if k%2==0 else ch[(k//2)%4]
    put(pluck(f),tm,0.16 if k%4==0 else 0.11,pan=((k%3)-1)*0.4); tm+=beat/2; k+=1
# soft kick on beats
kick=np.sin(2*np.pi*55*np.arange(int(.3*SR))/SR*np.exp(-np.arange(int(.3*SR))/SR*8))*np.exp(-np.arange(int(.3*SR))/SR*14)
tm=0.4
while tm<D-1: put(kick,tm,0.35); tm+=beat
# engine hum during drive 16-22
n=int(6.5*SR); tt=np.arange(n)/SR; rpm=60+40*np.clip(tt/1.5,0,1)-20*np.clip((tt-4.8)/1.5,0,1)
hum=np.sin(2*np.pi*np.cumsum(rpm)/SR)*0.5+np.sin(2*np.pi*np.cumsum(rpm*2.01)/SR)*0.25
hum*=np.minimum(1,tt/0.8)*np.minimum(1,(6.5-tt)/0.8); put(hum,16.0,0.12)
# whooshes at scene cuts
def whoosh(dur=.7):
    n=int(dur*SR); x=np.random.default_rng(1).standard_normal(n); y=signal.sosfilt(signal.butter(2,[400,4000],btype='band',fs=SR,output='sos'),x)
    return y/np.abs(y).max()*np.sin(np.pi*np.arange(n)/n)**2
for at in (3.4,7.6,13.0,16.0,23.5): put(whoosh(),at-0.25,0.12)
# chime at arrival (Horsley Hills) and end
for f,at,g in ((1046.5,20.6,.18),(1318.5,20.75,.16),(1568,20.9,.16),(1046.5,24.0,.2),(1568,24.15,.18)): put(pluck(f,2.0),at,g)
# fades
env=np.ones(N); env[-int(1.2*SR):]=np.linspace(1,0,int(1.2*SR)); out*=env[:,None]
out/=max(1e-9,np.abs(out).max()/0.7)
sf.write('bed.wav',out.astype(np.float32),SR,subtype='FLOAT'); print('ok',np.abs(out).max())
