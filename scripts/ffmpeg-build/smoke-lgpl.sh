#!/usr/bin/env bash
# Smoke test of the LGPL ffmpeg build (LZS_FFMPEG_LICENSE=lgpl):
#   scripts/ffmpeg-build/smoke-lgpl.sh <zip> <dir>
# Unpacks the zip into <dir> and checks licence, configure line and what the apps need:
# HAP/HAP Q/HAP Alpha, DXV, ProRes, PNG (Loops), SRT and the lavfi movie source (Streamer),
# WAV/AAC (Transition Designer) and the system H.264 encoders being compiled in.
set -euo pipefail
zip="$1"; dir="$2"
mkdir -p "$dir"
if command -v unzip >/dev/null; then unzip -q -o "$zip" -d "$dir"; else 7z x -y -o"$dir" "$zip" >/dev/null; fi
ff="$dir/ffmpeg"; [[ -x "$ff.exe" ]] && ff="$ff.exe"
probe="$dir/ffprobe"; [[ -x "$probe.exe" ]] && probe="$probe.exe"
"$ff" -hide_banner -version | head -3
lic="$("$ff" -hide_banner -L | head -5)"
echo "$lic"
grep -q 'GNU Lesser General Public License' <<<"$lic" || { echo "keine LGPL-Lizenz" >&2; exit 1; }
conf="$("$ff" -hide_banner -buildconf)"
for bad in --enable-gpl --enable-nonfree --enable-libx264 --enable-libx265 --enable-libfdk-aac; do
  if grep -q -- "$bad" <<<"$conf"; then echo "$bad im LGPL-Build" >&2; exit 1; fi
done
enc="$("$ff" -hide_banner -encoders)"
need=(hap dxv prores_ks png aac pcm_s24le)
case "$(uname -s)" in
  Darwin) need+=(h264_videotoolbox hevc_videotoolbox prores_videotoolbox) ;;
  Linux) need+=(h264_nvenc hevc_nvenc) ;;
  *) need+=(h264_mf hevc_mf h264_nvenc h264_amf) ;;
esac
for e in "${need[@]}"; do
  grep -Eq "^ [A-Z.]{6} $e( |$)" <<<"$enc" || { echo "Encoder $e fehlt" >&2; exit 1; }
done
"$ff" -hide_banner -protocols | grep -qw srt || { echo "srt fehlt" >&2; exit 1; }
t=".smoke-lgpl"; rm -rf "$t"; mkdir -p "$t" # relative: ffmpeg.exe on Windows does not know /tmp
for c in "hap -format hap" "hap -format hap_q" "hap -format hap_alpha -pix_fmt rgba" "dxv -format dxt1" "prores_ks -profile:v 3 -pix_fmt yuv422p10le"; do
  "$ff" -hide_banner -loglevel error -f lavfi -i testsrc2=s=640x360:r=25 -frames:v 5 -c:v $c "$t/x.mov" -y
  "$probe" -v error -show_entries stream=codec_name -of csv=p=0 "$t/x.mov"
done
"$ff" -hide_banner -loglevel error -f lavfi -i sine=d=1 -c:a aac "$t/a.m4a" -y
"$ff" -hide_banner -loglevel error -f lavfi -i "movie=$t/x.mov" -frames:v 1 -f null -
rm -rf "$t"
echo "LGPL-Build ok: ${need[*]}"
