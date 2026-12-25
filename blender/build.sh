#!/usr/bin/env bash
# Build models in parallel, three at a time: blender/build.sh planes camel spad ...
cd "$(dirname "$0")/.."; BL="${BLENDER:-/c/Program Files/Blender Foundation/Blender 5.3/blender.exe}"; s=$1; shift
printf '%s\n' "$@" | xargs -P 3 -I{} sh -c '"$0" -b --factory-startup -P blender/$1.py -- {} > blender/out/{}.log 2>&1; grep -HE "Error|EXPORT|Traceback|File \"" blender/out/{}.log' "$BL" "$s"
