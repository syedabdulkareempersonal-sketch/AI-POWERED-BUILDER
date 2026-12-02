import sys,glob,os
from PIL import Image
d,out,cols=sys.argv[1],sys.argv[2],int(sys.argv[3]) if len(sys.argv)>3 else 6
fs=sorted(glob.glob(os.path.join(d,'*.png')))
w=240;h=int(w*1920/1080);rows=(len(fs)+cols-1)//cols
S=Image.new('RGB',(cols*w,rows*h),(20,20,20))
for i,f in enumerate(fs):
    im=Image.open(f).convert('RGBA');bgc=Image.new('RGBA',im.size,(0,0,0,255));im=Image.alpha_composite(bgc,im).convert('RGB').resize((w,h),Image.LANCZOS)
    S.paste(im,((i%cols)*w,(i//cols)*h))
S.save(out,quality=88);print(len(fs),'frames')
