import sys,glob
from PIL import Image
fs=sorted(glob.glob(sys.argv[1]+'/*.jpg')); cols=int(sys.argv[3]) if len(sys.argv)>3 else 4
ims=[Image.open(f) for f in fs]; w,h=ims[0].size; s=0.5 if w>=900 else 0.7
tw,th=int(w*s),int(h*s); rows=(len(ims)+cols-1)//cols
c=Image.new('RGB',(tw*cols,th*rows),(40,0,0))
for i,im in enumerate(ims): c.paste(im.resize((tw,th)),((i%cols)*tw,(i//cols)*th))
c.save(sys.argv[2])
