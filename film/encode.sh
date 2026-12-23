#!/usr/bin/env bash
# Encode the rendered frames into the site's scroll-scrub films, posters, stills and the trailer.
set -euo pipefail
cd "$(dirname "$0")/.."
M=site/media; T=film/tmp; mkdir -p $M $T
X264="-vf hqdn3d=6:4:8:6 -c:v libx264 -preset slow -crf 26 -pix_fmt yuv420p -g 8 -keyint_min 8 -bf 0 -sc_threshold 0 -movflags +faststart -an"
VP9="-vf hqdn3d=6:4:8:6 -c:v libvpx-vp9 -crf 38 -b:v 0 -g 8 -deadline good -cpu-used 4 -row-mt 1 -an"
for o in land port; do
  ffmpeg -y -v error -framerate 24 -i film/frames/$o/f%05d.jpg $X264 $M/film-$o.mp4
  ffmpeg -y -v error -framerate 24 -i film/frames/$o/f%05d.jpg $VP9 $M/film-$o.webm
  cp film/frames/$o/f00024.jpg $M/poster-$o.jpg   # t = 1.0 s, the white glass world
done
# stills for reduced motion
i=1; for f in 72 240 389 516 744; do ffmpeg -y -v error -i film/frames/land/f$(printf %05d $f).jpg -q:v 3 $M/still-$i.jpg; i=$((i+1)); done
ffmpeg -y -v error -i film/frames/land/f00700.jpg -vf "scale=1200:-1,crop=1200:630" -q:v 3 $M/thumb.jpg

# ---- trailer (1280x720, ~45 s, with a synthesized score) ----
seg(){ # name startFrame frames
  ffmpeg -y -v error -framerate 24 -start_number $2 -i film/frames/land/f%05d.jpg -frames:v $3 \
    -vf "fade=in:0:8,fade=out:$(($3-8)):8" -c:v libx264 -crf 18 -pix_fmt yuv420p -r 24 $T/$1.mp4; }
card(){ # name png seconds
  local n=$(($3*24))
  ffmpeg -y -v error -loop 1 -i film/cards/$2.png -frames:v $n \
    -vf "scale=1280:720,zoompan=z='1+0.0006*on':d=1:s=1280x720:fps=24,noise=alls=7:allf=t,fade=in:0:10,fade=out:$(($n-10)):10" \
    -c:v libx264 -crf 18 -pix_fmt yuv420p -r 24 $T/$1.mp4; }
card c1 card-1 3
seg  s1 17 140
card c2 card-2 3
seg  s2 168 124
seg  s3 288 126
card c3 card-3 3
seg  s4 414 175
card c4 card-4 3
seg  s5 590 178
card c5 card-end 5
: > $T/list.txt; for s in c1 s1 c2 s2 s3 c3 s4 c4 s5 c5; do echo "file '$s.mp4'" >> $T/list.txt; done
ffmpeg -y -v error -f concat -safe 0 -i $T/list.txt -c copy $T/trailer-v.mp4
D=$(ffprobe -v error -show_entries format=duration -of csv=p=0 $T/trailer-v.mp4)
# score: brown-noise wind + low fifths, a swell at the dive, silence at the proof
ffmpeg -y -v error -f lavfi -i "anoisesrc=c=brown:a=0.35:d=$D" \
  -f lavfi -i "aevalsrc='0.10*sin(2*PI*55*t)*(0.6+0.4*sin(2*PI*0.05*t))+0.06*sin(2*PI*82.41*t)+0.035*sin(2*PI*110.3*t+sin(2*PI*0.2*t))':s=48000:d=$D" \
  -f lavfi -i "aevalsrc='0.08*sin(2*PI*440*t)*exp(-3*mod(t-21.75,100))*gte(t,21.75)+0.05*sin(2*PI*660*t)*exp(-2*mod(t-21.8,100))*gte(t,21.8)':s=48000:d=$D" \
  -filter_complex "[0]lowpass=f=500,volume=0.8[a];[1]volume=1[b];[2]aecho=0.8:0.7:400:0.4[c];[a][b][c]amix=inputs=3:normalize=0,afade=t=in:d=2,afade=t=out:st=$(echo "$D-3"|bc):d=3,alimiter=limit=0.8[o]" \
  -map "[o]" -c:a aac -b:a 160k $T/score.m4a
ffmpeg -y -v error -i $T/trailer-v.mp4 -i $T/score.m4a -vf hqdn3d=5:4:7:5 -c:v libx264 -preset slow -crf 22 -pix_fmt yuv420p -c:a copy -shortest -movflags +faststart $M/trailer.mp4
cp film/cards/card-end.png $M/poster-trailer.png
ffmpeg -y -v error -i film/cards/card-end.png -q:v 3 $M/poster-trailer.jpg
ls -la $M | grep -E "mp4|webm|jpg"
