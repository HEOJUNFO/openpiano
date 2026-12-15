#!/bin/sh
set -eu
cd "$(dirname "$0")/../.."
mkdir -p public/stage/upright
for name in treble bass touch level intimate pov
do
    cwebp -quiet -q 96 -m 5 -sharp_yuv ".work/piano/$name.png" -o "public/stage/upright/$name.webp"
    cwebp -quiet -q 88 -m 5 -sharp_yuv ".work/piano/$name-open.png" -o "public/stage/upright/$name-open.webp"
done
