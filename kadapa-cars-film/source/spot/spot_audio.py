#!/usr/bin/env python3
"""Original score + sound design for the Kadapa Cars 25 s spot (procedural, numpy/scipy)."""
import numpy as np, soundfile as sf, sys
from scipy.signal import butter, sosfilt, fftconvolve
SR=48000; DUR=25.0; N=int(SR*DUR); T=np.arange(N)/SR
rng=np.random.default_rng(7)
mixL=np.zeros(N); mixR=np.zeros(N)

def idx(t): return int(max(0,min(N-1,round(t*SR))))
def add(sig,t0,gain=1.0,pan=0.0):
    i=idx(t0); n=min(len(sig),N-i)
    if n<=0: return
    l=np.sqrt(0.5*(1-pan)); r=np.sqrt(0.5*(1+pan))
    mixL[i:i+n]+=sig[:n]*gain*l; mixR[i:i+n]+=sig[:n]*gain*r
def env(n,a,d,s=1.0,r=0.1,sus_len=None):
    """ADSR in seconds -> array length n"""
    a_n,d_n,r_n=int(a*SR),int(d*SR),int(r*SR); e=np.ones(n)
    e[:a_n]=np.linspace(0,1,a_n,endpoint=False) if a_n else 1
    if d_n: e[a_n:a_n+d_n]=np.linspace(1,s,min(d_n,max(0,n-a_n)),endpoint=False)
    e[a_n+d_n:]=s
    if r_n and n>r_n: e[-r_n:]*=np.linspace(1,0,r_n)
    return e
def lp(sig,fc,order=2): return sosfilt(butter(order,min(fc,SR/2-100)/(SR/2),'low',output='sos'),sig)
def hp(sig,fc,order=2): return sosfilt(butter(order,max(fc,10)/(SR/2),'high',output='sos'),sig)
def bp(sig,lo,hi,order=2): return sosfilt(butter(order,[max(lo,10)/(SR/2),min(hi,SR/2-100)/(SR/2)],'band',output='sos'),sig)
def saw(f,n,detune=0.0):
    t=np.arange(n)/SR; out=np.zeros(n)
    for d in (1-detune,1,1+detune):
        ph=(t*f*d)%1.0; out+=2*ph-1
    return out/3
def sine(f,n,ph=0): return np.sin(2*np.pi*f*np.arange(n)/SR+ph)
def noise(n): return rng.standard_normal(n)
def swept_lp(sig,f0,f1,curve=1.0):
    """time-varying one-pole lowpass, cutoff f0->f1"""
    n=len(sig); k=np.linspace(0,1,n)**curve; fc=f0*(f1/f0)**k
    a=np.exp(-2*np.pi*fc/SR); out=np.empty(n); y=0.0
    for i in range(n):
        y=a[i]*y+(1-a[i])*sig[i]; out[i]=y
    return out
def midi(m): return 440*2**((m-69)/12)

# ---------------- music bed ----------------
# D minor -> D major at 19.6.  Chord stacks (MIDI)
def pad(chord,t0,t1,gain,f0=300,f1=1600,att=0.8,rel=1.2):
    n=int((t1-t0)*SR); sig=np.zeros(n)
    for m in chord:
        sig+=saw(midi(m),n,0.004)*(0.7 if m<50 else 1.0)
    sig=swept_lp(sig,f0,f1,0.6)*env(n,att,0.2,1.0,rel)
    add(sig,t0,gain*0.08,0.0)
Dm_low=[38,45,50,53]        # D2 A2 D3 F3
Dm_wide=[38,45,53,57,62]    # + A3 D4
DM=[38,45,54,57,62,66]      # D major with F#
pad(Dm_low,0.3,4.6,0.9,180,700,1.6,0.5)
pad(Dm_low,4.3,8.8,1.0,250,1200,0.4,0.4)
pad(Dm_wide,8.6,11.8,1.1,300,1600,0.3,0.4)
pad([36,43,51,55,58],11.6,15.2,1.0,250,1300,0.3,0.4)   # C minor-ish lift (Cm) for the map
pad([34,41,50,53,57],15.0,19.7,1.15,220,1500,0.4,0.5)  # Bb maj7 under the car
pad(DM,19.6,24.6,1.25,300,2400,0.3,1.4)                 # resolve: D major

# sub pulse + kick (120 BPM, beat .5 s) from 4.8 to 23.0
def kick(n=int(0.35*SR)):
    t=np.arange(n)/SR; f=48*np.exp(-t*9)+45
    ph=2*np.pi*np.cumsum(f)/SR; return np.sin(ph)*np.exp(-t*7)*(1-np.exp(-t*800))
def thump(n=int(0.5*SR)):
    t=np.arange(n)/SR; return lp(noise(n),120)*np.exp(-t*9)*6
beat=0.5
for b in np.arange(4.8,23.0,beat):
    strong=abs((b-4.8)%2.0)<1e-6
    add(kick(),b,(0.55 if strong else 0.32)*(0.6 if b<8.6 else 1.0),0.0)
# hats
for b in np.arange(8.6,19.6,beat/2):
    n=int(0.06*SR); h=hp(noise(n),7000)*np.exp(-np.arange(n)/SR*90)
    add(h,b,0.045 if (round((b-8.6)/beat*2)%2==0) else 0.03,0.25*(1 if (round((b-8.6)/beat*2)%2) else -1))
# bass notes on bars
bassline=[(4.8,38),(6.8,38),(8.8,38),(10.8,41),(11.8,36),(13.8,36),(15.0,34),(17.0,34),(19.6,38),(21.6,38)]
for (t0,m) in bassline:
    n=int(1.8*SR); s=sine(midi(m),n)*0.9+sine(midi(m)*2,n)*0.15; s=lp(s,180)*env(n,0.02,0.4,0.6,0.5)
    add(s,t0,0.42,0.0)
# soft arpeggio pluck (sparkle) during cards & type
def pluck(m,dur=0.5):
    n=int(dur*SR); t=np.arange(n)/SR; s=sine(midi(m),n)+0.35*sine(midi(m)*2,n)+0.1*sine(midi(m)*3,n)
    return lp(s*np.exp(-t*6),4000)
arp=[62,65,69,74,69,65]
k=0
for b in np.arange(8.7,11.4,beat/2):
    add(pluck(arp[k%6]),b,0.06,0.5*np.sin(k)); k+=1
arp2=[62,66,69,74,78,74,69,66]
k=0
for b in np.arange(19.7,23.1,beat/2):
    add(pluck(arp2[k%8],0.7),b,0.07,0.5*np.sin(k*1.3)); k+=1
# shimmering high strings in the final chord
n=int(5.0*SR); sh=np.zeros(n)
for m in [74,78,81,86]: sh+=saw(midi(m),n,0.006)
add(swept_lp(sh,800,5000,0.5)*env(n,1.2,0.5,1.0,1.8),19.8,0.025,0.0)

# ---------------- transitions ----------------
def riser(t0,t1,gain=1.0):
    n=int((t1-t0)*SR); t=np.arange(n)/SR; d=t1-t0
    s=bp(noise(n),300,6000)*np.linspace(0,1,n)**2.2
    tone=sine(np.linspace(0,1,n)**2*600+180,n) if False else np.sin(2*np.pi*np.cumsum(180*2**(np.linspace(0,1,n)**1.5*2.5))/SR)
    s=s+0.25*tone*np.linspace(0,1,n)**3
    add(s*env(n,0.1,0.0,1.0,0.02),t0,0.22*gain,0.0)
def impact(t0,gain=1.0,sub=True,bright=1.0):
    n=int(1.6*SR); t=np.arange(n)/SR
    s=lp(noise(n),140)*np.exp(-t*5)*5
    if sub: s+=np.sin(2*np.pi*np.cumsum(60*np.exp(-t*3)+32)/SR)*np.exp(-t*3.5)*1.4
    s+=bright*bp(noise(n),1500,9000)*np.exp(-t*25)*1.2
    add(s*(1-np.exp(-t*2000)),t0,0.5*gain,0.0)
def whoosh(t0,t1,gain=1.0,pan0=-0.6,pan1=0.6,lo=400,hi=5000):
    n=int((t1-t0)*SR); t=np.arange(n)/SR; w=np.sin(np.pi*np.linspace(0,1,n))**1.3
    s=bp(noise(n),lo,hi)*w
    s=swept_lp(s,lo*2,hi*1.5,1.0)
    for i,pn in enumerate(np.linspace(pan0,pan1,8)):
        seg=slice(i*n//8,(i+1)*n//8); add(s[seg],t0+(i*n//8)/SR,0.28*gain,pn)
def sparkle(t0,t1,density=40,gain=1.0,base=2000):
    for tt in np.sort(rng.uniform(t0,t1,int((t1-t0)*density))):
        n=int(0.12*SR); f=base*2**rng.uniform(0,2); s=sine(f,n)*np.exp(-np.arange(n)/SR*45)
        add(s,tt,0.02*gain,rng.uniform(-0.7,0.7))

# opening: spark hum, trail draw, burst
n=int(0.6*SR); add(sine(1200,n)*env(n,0.3,0,1,0.2)*0.4+bp(noise(n),3000,9000)*env(n,0.3,0,1,0.1)*0.3,0.05,0.12,0.0)
whoosh(0.45,2.0,1.0,-0.3,0.3,600,8000); sparkle(0.5,1.95,60,1.0,2500)
riser(1.1,2.0,0.8); impact(2.0,1.0,True,1.2); sparkle(2.0,2.6,120,1.3,3000)
# wordmark sheen
n=int(1.1*SR); add(bp(noise(n),4000,12000)*np.sin(np.pi*np.linspace(0,1,n))*0.5,2.9,0.05,0.2)
# phone in
riser(3.7,4.35,0.7); whoosh(4.25,5.0,0.9,0.0,0.0,200,3000); impact(4.45,0.45,True,0.5)
# trail around phone (airy)
whoosh(4.7,8.5,0.35,-0.5,0.5,1500,9000); sparkle(4.9,8.3,12,0.6,3500)
# UI sounds: scroll glide, tap, WhatsApp send
def blip(f0,f1,dur=0.09):
    n=int(dur*SR); ph=2*np.pi*np.cumsum(np.linspace(f0,f1,n))/SR; return np.sin(ph)*env(n,0.005,0,1,0.04)
whoosh(5.7,7.4,0.35,0.1,-0.1,800,5000)                      # page glides down
n=int(0.05*SR); add(lp(noise(n),3000)*np.exp(-np.arange(n)/SR*150)*3,7.96,0.3,0.1)   # tap
add(blip(700,1100,0.08),8.0,0.12,0.1)
# cards fan out
riser(7.95,8.6,0.7); impact(8.62,0.6,True,0.9); whoosh(8.6,9.4,0.9,-0.7,0.7,300,6000)
for i in range(4): add(blip(600+i*80,900+i*80,0.06),8.68+i*0.12,0.08,-0.5+i*0.33)
add(blip(500,800,0.07),9.4,0.12,0.0)                       # hero card lands
# button press + WhatsApp message slides in + "sent" two-tone
n=int(0.05*SR); add(lp(noise(n),2500)*np.exp(-np.arange(n)/SR*120)*3,10.42,0.3,0.0)
whoosh(10.7,11.2,0.6,0.0,0.0,300,4000)
add(blip(1046,1046,0.07),11.17,0.28,0.2); add(blip(1318,1318,0.11),11.25,0.28,0.2)
# map
riser(10.95,11.6,0.8); impact(11.62,0.55,True,0.7); whoosh(11.55,12.4,0.8,0.0,0.0,150,2500)
n=int(2.5*SR); hum=np.sin(2*np.pi*np.cumsum(300*2**(np.linspace(0,1,n)*1.2))/SR)*0.5+bp(noise(n),2000,7000)*0.4
add(hum*env(n,0.3,0,1,0.4),12.1,0.07,0.0); sparkle(12.2,14.5,25,0.7,3000)
add(pluck(86,1.2)+pluck(81,1.2)*0.6,14.52,0.18,0.3)          # arrival bell
# car
riser(14.3,15.0,1.0); impact(15.02,1.0,True,1.0)
n=int(4.8*SR); t=np.arange(n)/SR
hum=lp(noise(n),180)*env(n,1.0,0,1,1.2); add(hum,15.0,0.05,0.0)
whoosh(16.2,18.3,0.5,-0.4,0.4,1200,9000)
whoosh(15.3,17.4,1.2,-1.0,1.0,250,6000); whoosh(17.0,19.2,1.1,1.0,-1.0,250,6000)
sparkle(15.4,17.2,20,0.6,2500); sparkle(17.1,19.0,20,0.6,2500)
# type
riser(18.9,19.6,0.9); impact(19.62,0.8,True,1.1)
for tt,g in [(19.67,0.5),(19.9,0.5),(20.27,0.5),(20.5,0.55),(21.77,0.6),(22.02,0.65)]:
    n=int(0.4*SR); add(lp(noise(n),900)*np.exp(-np.arange(n)/SR*20)*2.5,tt,0.12*g,0.0)
whoosh(20.55,21.4,0.9,-0.8,0.8,500,7000); sparkle(20.6,21.3,50,0.9,3000)
whoosh(22.05,22.85,0.9,-0.8,0.8,500,7000); sparkle(22.1,22.75,50,0.9,3000)
# end
riser(22.5,23.2,1.0); impact(23.22,1.1,True,1.0); sparkle(23.2,23.8,80,1.0,3500)
n=int(1.4*SR); add(sine(2400,n)*env(n,0.02,0,1,1.2)*0.3,24.45,0.08,0.0)   # final light line

# ---------------- master ----------------
L,R=mixL,mixR
# synthetic hall IR
irn=int(1.8*SR); tt=np.arange(irn)/SR
ir=noise(irn)*np.exp(-tt*3.2); ir=lp(ir,6000); ir/=np.abs(ir).sum()**0.5*8
wet=0.22
L=L+wet*fftconvolve(L,ir)[:N]; R=R+wet*fftconvolve(R,ir+noise(irn)*np.exp(-tt*3.2)*0.0)[:N]
L=hp(L,30); R=hp(R,30)
# simple bus compressor (feed-forward, RMS)
def comp(x,thr=0.25,ratio=3.0,att=0.004,rel=0.15):
    n=len(x); a_a=np.exp(-1/(att*SR)); a_r=np.exp(-1/(rel*SR)); envl=0.0; g=np.ones(n); ax=np.abs(x)
    for i in range(n):
        envl=a_a*envl+(1-a_a)*ax[i] if ax[i]>envl else a_r*envl+(1-a_r)*ax[i]
        if envl>thr: g[i]=(thr+(envl-thr)/ratio)/envl
    return x*g
mono=(L+R)/2; g=comp(mono)/np.where(np.abs(mono)>1e-9,mono,1e-9)
gg=np.clip(np.abs(comp(np.abs(mono)+1e-9)/(np.abs(mono)+1e-9)),0,1)
L*=gg; R*=gg
# fades
L[:int(0.05*SR)]*=np.linspace(0,1,int(0.05*SR)); R[:int(0.05*SR)]*=np.linspace(0,1,int(0.05*SR))
fo=int(0.6*SR); L[-fo:]*=np.linspace(1,0,fo); R[-fo:]*=np.linspace(1,0,fo)
# gain to target & soft limit
target_gain=float(sys.argv[1]) if len(sys.argv)>1 else 1.0
L*=target_gain; R*=target_gain
def softclip(x,th=0.89):
    y=x.copy(); m=np.abs(x)>th; y[m]=np.sign(x[m])*(th+(1-th)*np.tanh((np.abs(x[m])-th)/(1-th))); return y
L=softclip(L); R=softclip(R)
pk=max(np.abs(L).max(),np.abs(R).max())
if pk>0.891: L*=0.891/pk; R*=0.891/pk
sf.write('spot_mix.wav',np.stack([L,R],1),SR,subtype='PCM_24')
print('peak dBFS',20*np.log10(max(np.abs(L).max(),np.abs(R).max())))
