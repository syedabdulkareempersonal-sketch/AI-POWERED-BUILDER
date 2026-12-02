import subprocess, json, sys, numpy as np
f=sys.argv[1]
p=json.loads(subprocess.run(['ffprobe','-v','error','-show_streams','-show_format','-of','json',f],capture_output=True,text=True).stdout)
v=[s for s in p['streams'] if s['codec_type']=='video'][0]; a=[s for s in p['streams'] if s['codec_type']=='audio'][0]
print('video',v['codec_name'],v['width'],'x',v['height'],v['r_frame_rate'],v.get('pix_fmt'),'frames',v.get('nb_frames'),'dur',p['format']['duration'])
print('audio',a['codec_name'],a['sample_rate'],a.get('channels'),a.get('bit_rate'))
# per-frame mean luma & frame-to-frame difference at 180x320
W,H=180,320
raw=subprocess.run(['ffmpeg','-v','error','-i',f,'-vf',f'scale={W}:{H}','-f','rawvideo','-pix_fmt','gray','-'],capture_output=True).stdout
fr=np.frombuffer(raw,np.uint8).reshape(-1,H,W).astype(np.float32)
n=len(fr); mean=fr.mean(axis=(1,2)); diff=np.abs(np.diff(fr,axis=0)).mean(axis=(1,2))
print('decoded frames',n)
black=np.where(mean<4)[0]; print('near-black frames (<4):',len(black), (black[:5]/30).round(2), '...' if len(black)>5 else '')
frozen=np.where(diff<0.05)[0]; print('frozen pairs (<0.05):',len(frozen), (frozen[:10]/30).round(2))
# group frozen runs
runs=[];s=None
for i in range(n-1):
    if diff[i]<0.05:
        s=i if s is None else s
    elif s is not None: runs.append((s/30,i/30)); s=None
if s is not None: runs.append((s/30,(n-1)/30))
print('frozen runs >=0.5s:',[(round(a,2),round(b,2)) for a,b in runs if b-a>=0.5])
big=np.where(diff>60)[0]; print('hard cuts (diff>60):',(big/30).round(2))
out=subprocess.run(['ffmpeg','-v','info','-i',f,'-filter_complex','ebur128=peak=true','-f','null','-'],capture_output=True,text=True).stderr
print([l.strip() for l in out.splitlines() if 'I:' in l or 'Peak:' in l][-3:])
