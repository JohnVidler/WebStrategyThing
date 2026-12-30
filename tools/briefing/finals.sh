#!/bin/sh
# Every room at full size, one after another (they share one graphics card): about five minutes on an M-series Mac.
cd "$(dirname "$0")"
for r in command ring ring.high ring.low bay; do node shoot.mjs keep $r "${SPP:-50}" 1920 1080 || exit 1; done
