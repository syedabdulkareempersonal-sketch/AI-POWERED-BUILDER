import sys,glob,os
from PIL import Image
d=sys.argv[1]; out=sys.argv[2]; cols=int(sys.argv[3]) if len(sys.argv)>3 else 3; tw=int(sys.argv[4]) if len(sys.argv)>4 else 480
fs=sorted(glob.glob(os.path.join(d,'*.png')))
ims=[Image.open(f).convert('RGB') for f in fs]
th=int(tw*ims[0].height/ims[0].width)
rows=(len(ims)+cols-1)//cols
sheet=Image.new('RGB',(cols*tw,rows*th),(0,0,0))
for i,im in enumerate(ims):
    sheet.paste(im.resize((tw,th),Image.LANCZOS),((i%cols)*tw,(i//cols)*th))
sheet.save(out,quality=90)
print(out,sheet.size)
