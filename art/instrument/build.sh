#!/bin/sh
# Build the complete upright from the dimensions and materials in this folder.
set -eu
cd "$(dirname "$0")/../.."

task="${1:-bake}"
case "$task" in
  bake|model|mesh) ;;
  *) printf '%s\n' 'Usage: sh art/instrument/build.sh [bake|model|mesh]' >&2
     exit 2 ;;
esac

blender -b -t "${THREADS:-6}" --factory-startup --disable-autoexec --python-exit-code 1 \
  --python art/instrument/studio.py -- 3840 192 treble,bass,touch,level,intimate,pov "$task"
if [ "$task" = bake ]; then
  sh art/instrument/textures.sh
fi
