#!/usr/bin/env bash
# LZ Scopes' own minimal ffmpeg build: FFmpeg + x264 + x265 (10 bit) + libsrt + librist + mbedTLS + zlib,
# everything static, GPLv3, no nonfree.
# With LZS_FFMPEG_LICENSE=lgpl: the LGPL-2.1-or-later build for apps that must not ship GPL code
# (LZ Loops, LZ Streamer, LZ Transition Designer): no --enable-gpl, no x264/x265, no librist, no nonfree,
# LGPL-3.0-or-later because of mbedTLS (Apache-2.0, needs --enable-version3);
# instead libsnappy (HAP encoder) and the system encoders – VideoToolbox (macOS), Media Foundation
# + NVENC + AMF (Windows), NVENC (Linux). NVENC/AMF are headers only, the drivers are loaded at run
# time. Revision suffix "lgpl", e.g. ffmpeg-9.0.2-lgpl1-darwin-arm64.zip. Optional with LZS_FFMPEG_JPEGXS=1: SVT-JPEG-XS (JPEG XS
# decoder for ST 2110-22 and VSF TR-07, #233) – not in the release build until the JPEG XS patent
# question is settled (docs/research/ffmpeg-lizenz.md). Sources and checksums: sources.txt (same folder).
#
#   scripts/ffmpeg-build/build.sh <target> [out-dir]
#     darwin-arm64   on an Apple Silicon Mac (macos-latest)
#     darwin-x64     on an Intel Mac (macos-15-intel)
#     win32-x64      on Linux with mingw-w64 (cross)
#     linux-x64      on Linux x64 (Linux app; glibc of the build host)
#     linux-arm64    on Linux arm64 (Linux app for Raspberry Pi 5, Jetson; glibc of the build host)
#
# Linux: ALSA input device, linked dynamically against the system's libasound (LGPL-2.1; every
# desktop with Electron has it). Everything else stays static.
#
# Needs: curl, tar, make, cmake, nasm (x86), pkg-config, meson, ninja; mingw-w64 for win32-x64; libasound2-dev for Linux.
# Result: <out>/ffmpeg-<version>-<target>.zip with ffmpeg, ffprobe, BUILD-INFO.txt.
# Research and licence duties: docs/research/ffmpeg-lizenz.md
set -euo pipefail

TARGET="${1:?Ziel: darwin-arm64 | darwin-x64 | win32-x64 | linux-x64 | linux-arm64 | --sources-only}"
HERE="$(cd "$(dirname "$0")" && pwd)"
BASE="${FFBUILD_DIR:-$PWD/ffbuild}"
OUT="${2:-$BASE/out}"
SRC="$BASE/sources"
WORK="$BASE/$TARGET"
PREFIX="$WORK/prefix"
LZS_REV="lzs3" # bump when the build changes without a new FFmpeg version
LICENSE_MODE="${LZS_FFMPEG_LICENSE:-gpl}"
case "$LICENSE_MODE" in
  gpl) ;;
  lgpl) LZS_REV="lgpl1" ;; # bump when the LGPL build changes without a new FFmpeg version
  *) echo "LZS_FFMPEG_LICENSE: gpl oder lgpl" >&2; exit 1 ;;
esac
JPEGXS="${LZS_FFMPEG_JPEGXS:-0}"
[[ $JPEGXS == 1 && $LICENSE_MODE == lgpl ]] && { echo "JPEG XS nur im GPL-Testbau" >&2; exit 1; }
[[ $JPEGXS == 1 ]] && LZS_REV="${LZS_REV}jxs" # never mistaken for the release build
JOBS="$(getconf _NPROCESSORS_ONLN 2>/dev/null || echo 4)"

sha256() { if command -v sha256sum >/dev/null; then sha256sum "$1" | cut -d' ' -f1; else shasum -a 256 "$1" | cut -d' ' -f1; fi; }

# ---- sources: download once, verify always (bash 3.2 on macOS: no associative arrays)
# url "git+<repo>#<commit>": the archive is made from that commit with `git archive`
# (forge archives such as GitLab's are not byte-stable); the commit hash is the check.
mkdir -p "$SRC" "$OUT"
# the sources of this build only (they go into BUILD-INFO.txt and the release)
SOURCES="$BASE/sources-$LICENSE_MODE.txt"
grep -v '^#' "$HERE/sources.txt" | grep . | while IFS='|' read -r file _rest; do
  case "$LICENSE_MODE:$file" in
    lgpl:x264-*|lgpl:x265*|lgpl:librist-*|lgpl:SVT-JPEG-XS-*) ;;
    gpl:snappy-*|gpl:nv-codec-headers-*|gpl:AMF-headers-*) ;;
    *) echo "$file|$_rest" ;;
  esac
done > "$SOURCES"
while IFS='|' read -r file url sum _lic; do
  [[ -z "$file" || "$file" == \#* ]] && continue
  if [[ "$url" == git+* ]]; then
    repo="${url#git+}"; commit="${repo##*#}"; repo="${repo%#*}"
    if [[ ! -f "$SRC/$file" ]]; then
      tmp="$(mktemp -d)"
      git init -q "$tmp" && git -C "$tmp" fetch -q --depth 1 "$repo" "$commit"
      [[ "$(git -C "$tmp" rev-parse FETCH_HEAD)" == "$commit" ]] || { echo "Commit $file stimmt nicht" >&2; exit 1; }
      git -C "$tmp" archive --format=tar --prefix="${file%.tar.gz}/" FETCH_HEAD | gzip -n > "$SRC/$file"
      rm -rf "$tmp"
    fi
    continue
  fi
  [[ -f "$SRC/$file" ]] || curl -fsSL --retry 3 -o "$SRC/$file" "$url"
  got="$(sha256 "$SRC/$file")"
  [[ "$got" == "$sum" ]] || { echo "SHA-256 $file: $got, erwartet $sum" >&2; exit 1; }
done < "$SOURCES"
[[ "$TARGET" == --sources-only ]] && { echo "Quellen → $SRC"; exit 0; }
# archive of a library by name prefix (ffmpeg, x264, x265, srt, mbedtls, zlib, SVT-JPEG-XS)
srcfile() { echo "$SRC/$(cut -d'|' -f1 "$SOURCES" | grep -m1 "^$1[-_]")"; }
FFVER="$(basename "$(srcfile ffmpeg)" .tar.xz)"; FFVER="${FFVER#ffmpeg-}"

rm -rf "$WORK"; mkdir -p "$WORK/build" "$PREFIX"
unpack() { local f; f="$(srcfile "$1")"; tar -xf "$f" -C "$WORK/build"; { tar -tf "$f" || true; } | head -1 | cut -d/ -f1; }

# ---- toolchain
CMAKE_ARGS=(-DCMAKE_BUILD_TYPE=Release -DCMAKE_INSTALL_PREFIX="$PREFIX" -DCMAKE_PREFIX_PATH="$PREFIX"
  -DCMAKE_POSITION_INDEPENDENT_CODE=ON -DBUILD_SHARED_LIBS=OFF -DCMAKE_POLICY_VERSION_MINIMUM=3.5 -DCMAKE_INSTALL_LIBDIR=lib)
FF_ARGS=()
HOST=""
case "$TARGET" in
  darwin-arm64|darwin-x64)
    want=$([[ $TARGET == darwin-arm64 ]] && echo arm64 || echo x86_64)
    [[ "$(uname -m)" == "$want" ]] || { echo "$TARGET muss auf einem $want-Mac gebaut werden" >&2; exit 1; }
    export MACOSX_DEPLOYMENT_TARGET=12.0
    export CC=clang CXX=clang++
    CMAKE_ARGS+=(-DCMAKE_OSX_DEPLOYMENT_TARGET=12.0)
    FF_ARGS+=(--enable-avfoundation --enable-audiotoolbox --enable-videotoolbox --enable-bzlib)
    ;;
  linux-x64|linux-arm64)
    want=$([[ $TARGET == linux-arm64 ]] && echo aarch64 || echo x86_64)
    [[ "$(uname -m)" == "$want" ]] || { echo "$TARGET muss auf $want-Linux gebaut werden" >&2; exit 1; }
    # CC/CXX from outside: linux-arm64 is built on Ubuntu 22.04 with GCC 12 (x265's SVE2 code needs -march=armv9-a)
    export CC="${CC:-gcc}" CXX="${CXX:-g++}"
    # ALSA: explicit despite --disable-autodetect; -lasound from the system (PKG_CONFIG_LIBDIR only sees $PREFIX)
    FF_ARGS+=(--enable-alsa --cc="$CC" --cxx="$CXX")
    ;;
  win32-x64)
    HOST=x86_64-w64-mingw32
    export CC=$HOST-gcc CXX=$HOST-g++ AR=$HOST-ar RANLIB=$HOST-ranlib
    CMAKE_ARGS+=(-DCMAKE_SYSTEM_NAME=Windows -DCMAKE_SYSTEM_PROCESSOR=x86_64 -DCMAKE_C_COMPILER=$CC -DCMAKE_CXX_COMPILER=$CXX
      -DCMAKE_RC_COMPILER=$HOST-windres -DCMAKE_FIND_ROOT_PATH="$PREFIX" -DCMAKE_FIND_ROOT_PATH_MODE_PROGRAM=NEVER
      -DCMAKE_FIND_ROOT_PATH_MODE_LIBRARY=ONLY -DCMAKE_FIND_ROOT_PATH_MODE_INCLUDE=ONLY)
    FF_ARGS+=(--target-os=mingw32 --arch=x86_64 --cross-prefix=$HOST- --enable-cross-compile --extra-ldexeflags=-static --extra-libs="-lws2_32 -lbcrypt")
    ;;
  *) echo "unbekanntes Ziel $TARGET" >&2; exit 1 ;;
esac
export PKG_CONFIG_PATH="$PREFIX/lib/pkgconfig" PKG_CONFIG_LIBDIR="$PREFIX/lib/pkgconfig"

# ---- zlib (PNG/EXR/TIFF deflate, HTTP)
d=$(unpack zlib)
if [[ $TARGET == win32-x64 ]]; then
  make -C "$WORK/build/$d" -f win32/Makefile.gcc PREFIX=$HOST- -j"$JOBS" libz.a
  install -D -m644 "$WORK/build/$d/libz.a" "$PREFIX/lib/libz.a"
  install -m644 "$WORK/build/$d/zlib.h" "$WORK/build/$d/zconf.h" -t "$PREFIX/include" 2>/dev/null || { mkdir -p "$PREFIX/include"; cp "$WORK/build/$d/zlib.h" "$WORK/build/$d/zconf.h" "$PREFIX/include/"; }
else
  (cd "$WORK/build/$d" && ./configure --static --prefix="$PREFIX" && make -j"$JOBS" && make install)
fi

# ---- mbedTLS (TLS for ffmpeg, encryption for SRT)
d=$(unpack mbedtls)
cmake -S "$WORK/build/$d" -B "$WORK/build/$d/b" "${CMAKE_ARGS[@]}" -DENABLE_PROGRAMS=OFF -DENABLE_TESTING=OFF \
  -DUSE_SHARED_MBEDTLS_LIBRARY=OFF -DUSE_STATIC_MBEDTLS_LIBRARY=ON -DMBEDTLS_FATAL_WARNINGS=OFF
cmake --build "$WORK/build/$d/b" -j"$JOBS" && cmake --install "$WORK/build/$d/b"

# ---- librist (the same mbedcrypto as libsrt, no HTTP tools or shared host dependencies)
if [[ $LICENSE_MODE == gpl ]]; then
d=$(unpack librist)
RIST_ARGS=(--wrap-mode=nodownload)
if [[ $TARGET == win32-x64 ]]; then
  cat > "$WORK/mingw.ini" <<EOF
[binaries]
c = '$CC'
cpp = '$CXX'
ar = '$AR'
strip = '$HOST-strip'
windres = '$HOST-windres'
pkgconfig = 'pkg-config'
cmake = 'cmake'
[built-in options]
c_args = ['-I$PREFIX/include']
c_link_args = ['-L$PREFIX/lib']
[host_machine]
system = 'windows'
cpu_family = 'x86_64'
cpu = 'x86_64'
endian = 'little'
EOF
  RIST_ARGS+=(--cross-file "$WORK/mingw.ini" -Dhave_mingw_pthreads=true)
fi
CFLAGS="-I$PREFIX/include" LDFLAGS="-L$PREFIX/lib" meson setup "$WORK/build/$d/b" "$WORK/build/$d" \
  --prefix="$PREFIX" --libdir=lib --buildtype=release --default-library=static \
  -Dtest=false -Dbuilt_tools=false -Dbuiltin_lz4=true -Dbuiltin_cjson=true -Dfallback_builtin=false \
  -Dcmake_prefix_path="$PREFIX" "${RIST_ARGS[@]}"
meson compile -C "$WORK/build/$d/b" -j "$JOBS"
meson install -C "$WORK/build/$d/b"
pc="$PREFIX/lib/pkgconfig/librist.pc"
extra="-lmbedcrypto"
[[ $TARGET == win32-x64 ]] && extra="$extra -liphlpapi -lws2_32 -lbcrypt -lwinpthread"
sed -i.bak "s/^Libs.private:.*/& $extra/" "$pc" && rm -f "$pc.bak"
grep -q '^Libs.private:' "$pc" || echo "Libs.private: $extra" >> "$pc"
fi

# ---- libsrt
d=$(unpack srt)
cmake -S "$WORK/build/$d" -B "$WORK/build/$d/b" "${CMAKE_ARGS[@]}" -DENABLE_SHARED=OFF -DENABLE_STATIC=ON -DENABLE_APPS=OFF \
  -DENABLE_CXX_DEPS=ON -DUSE_ENCLIB=mbedtls -DMBEDTLS_PREFIX="$PREFIX" -DENABLE_UNITTESTS=OFF
cmake --build "$WORK/build/$d/b" -j"$JOBS" && cmake --install "$WORK/build/$d/b"
# srt.pc does not list mbedTLS for static linking; GNU ld needs it after -lsrt (Apple ld does not care)
extra="-lmbedtls -lmbedx509 -lmbedcrypto"; [[ $TARGET == win32-x64 ]] && extra="$extra -lws2_32 -lbcrypt"
sed -i.bak "s|^Libs.private:.*|& $extra|" "$PREFIX/lib/pkgconfig/srt.pc" && rm -f "$PREFIX/lib/pkgconfig/srt.pc.bak"
grep -q '^Libs.private:' "$PREFIX/lib/pkgconfig/srt.pc" || echo "Libs.private: $extra" >> "$PREFIX/lib/pkgconfig/srt.pc"
cat "$PREFIX/lib/pkgconfig/srt.pc"

if [[ $LICENSE_MODE == gpl ]]; then
# ---- x264 (8 bit, H.264 push and the WebCodecs path)
d=$(unpack x264)
(cd "$WORK/build/$d" && ./configure --prefix="$PREFIX" --enable-static --enable-pic --disable-cli --disable-opencl \
  ${HOST:+--host=$HOST --cross-prefix=$HOST-} && make -j"$JOBS" && make install)

# ---- x265 (10 bit only: HEVC Main 10 and Main 4:2:2 10 of the 10-bit stream)
d=$(unpack x265)
cmake -S "$WORK/build/$d/source" -B "$WORK/build/$d/b" "${CMAKE_ARGS[@]}" -DENABLE_SHARED=OFF -DENABLE_CLI=OFF \
  -DHIGH_BIT_DEPTH=ON -DMAIN12=OFF -DENABLE_HDR10_PLUS=OFF
cmake --build "$WORK/build/$d/b" -j"$JOBS" && cmake --install "$WORK/build/$d/b"
# The .pc files of the C++ libraries (x265, srt) name the shared libgcc_s (CMake implicit
# libs); in a static mingw exe that defines _Unwind_Resume twice (libgcc_eh + libgcc_s).
if [[ $TARGET == win32-x64 ]]; then
  for pc in "$PREFIX"/lib/pkgconfig/*.pc; do
    sed -i.bak -E "s/(^| )-lgcc_s( |$)/ /g; s/(^| )-lgcc_s( |$)/ /g" "$pc" && rm -f "$pc.bak"
  done
  FF_ARGS+=(--extra-ldflags="-static-libgcc -static-libstdc++")
fi
grep -h "^Libs" "$PREFIX/lib/pkgconfig/x265.pc" "$PREFIX/lib/pkgconfig/srt.pc"
FF_ARGS+=(--enable-gpl --enable-version3 --enable-librist --enable-libx264 --enable-libx265)
else
# ---- LGPL build: snappy (HAP), NVENC/AMF headers, system encoders
# libsrt is C++: link libstdc++ statically into the Windows exe (Linux: system libstdc++ as before)
if [[ $TARGET == win32-x64 ]]; then
  # as in the GPL build: srt.pc must not name the shared libgcc_s
  sed -i.bak -E "s/(^| )-lgcc_s( |$)/ /g; s/(^| )-lgcc_s( |$)/ /g" "$PREFIX/lib/pkgconfig/srt.pc" && rm -f "$PREFIX/lib/pkgconfig/srt.pc.bak"
  FF_ARGS+=(--extra-ldflags="-static-libgcc -static-libstdc++")
fi
d=$(unpack snappy)
cmake -S "$WORK/build/$d" -B "$WORK/build/$d/b" "${CMAKE_ARGS[@]}" -DSNAPPY_BUILD_TESTS=OFF -DSNAPPY_BUILD_BENCHMARKS=OFF
cmake --build "$WORK/build/$d/b" -j"$JOBS" && cmake --install "$WORK/build/$d/b"
# --enable-version3: mbedTLS (TLS, SRT encryption) is Apache-2.0, so the result is LGPL-3.0-or-later
FF_ARGS+=(--enable-version3 --enable-libsnappy)
if [[ $TARGET == darwin-* ]]; then
  # ffmpeg's snappy check links -lstdc++, which macOS no longer has; libc++ does the job
  echo 'void lzs_empty(void){}' | $CC -x c -c - -o "$WORK/empty.o"
  ar rc "$PREFIX/lib/libstdc++.a" "$WORK/empty.o" && FF_ARGS+=(--extra-libs=-lc++)
fi
if [[ $TARGET == win32-x64 || $TARGET == linux-* ]]; then
  d=$(unpack nv-codec-headers)
  make -C "$WORK/build/$d" PREFIX="$PREFIX" install
  FF_ARGS+=(--enable-ffnvcodec --enable-nvenc)
fi
if [[ $TARGET == win32-x64 ]]; then
  d=$(unpack AMF-headers)
  cp -R "$WORK/build/$d/AMF" "$PREFIX/include/"
  # mfenc and AMF need the D3D11 hardware context (ffmpeg 9.0 no longer builds h264_mf without it)
  FF_ARGS+=(--enable-d3d11va --enable-dxva2 --enable-amf --enable-mediafoundation)
fi
fi

# ---- SVT-JPEG-XS (JPEG XS, BSD-2-Clause-Patent; on x86 with Google's cpuinfo, BSD-2-Clause)
# ffmpeg 9.0 wants SvtJpegxs >= 0.10.0. Library only: no apps, no tests, no LTO (static archive
# for another linker), no PGO.
if [[ $JPEGXS == 1 ]]; then
d=$(unpack SVT-JPEG-XS)
cmake -S "$WORK/build/$d" -B "$WORK/build/$d/b" "${CMAKE_ARGS[@]}" -DBUILD_APPS=OFF -DBUILD_TESTING=OFF -DJPEGXS_LTO=OFF -DNATIVE=OFF
cmake --build "$WORK/build/$d/b" -j"$JOBS" && cmake --install "$WORK/build/$d/b"
# static linking: cpuinfo (x86) is a separate archive the .pc file does not name
if [[ -f "$WORK/build/$d/b/third_party/cpuinfo/libcpuinfo.a" ]]; then
  install -m644 "$WORK/build/$d/b/third_party/cpuinfo/libcpuinfo.a" "$PREFIX/lib/" 2>/dev/null || cp "$WORK/build/$d/b/third_party/cpuinfo/libcpuinfo.a" "$PREFIX/lib/"
fi
pc="$PREFIX/lib/pkgconfig/SvtJpegxs.pc"
if ! grep -q "lSvtJpegxs" "$pc"; then echo "SvtJpegxs.pc ohne -lSvtJpegxs" >&2; exit 1; fi
if [[ -f "$PREFIX/lib/libcpuinfo.a" ]] && ! nm "$PREFIX/lib/libSvtJpegxs.a" 2>/dev/null | grep -q ' T cpuinfo_initialize'; then
  sed -i.bak "s|^Libs.private:.*|& -lcpuinfo|" "$pc" && rm -f "$pc.bak"
fi
[[ $TARGET == win32-x64 ]] && { sed -i.bak "s|-lpthread||" "$pc"; rm -f "$pc.bak"; }
cat "$pc"
FF_ARGS+=(--enable-libsvtjpegxs)
fi

# ---- FFmpeg
d=$(unpack ffmpeg)
if [[ $LICENSE_MODE == gpl ]]; then
# Report the receiver's own per-flow counters without recording peer addresses or secrets.
python3 - "$WORK/build/$d/libavformat/librist.c" <<'STATS'
from pathlib import Path
import sys
p = Path(sys.argv[1])
s = p.read_text()
a = 'static int librist_open('
b = 'ret = rist_receiver_set_output_fifo_size('
assert s.count(a) == s.count(b) == 1
# FFmpeg 9.0.2 translates even rist_destroy's success (0) into AVERROR_EXTERNAL.
# Only translate errors on close. Other risterr2ret callers handle setup/read failures.
close = 's->ctx = NULL;\n\n    return risterr2ret(ret);'
assert s.count(close) == 1
s = s.replace(close, close.replace('return risterr2ret(ret);', 'return ret == 0 ? 0 : risterr2ret(ret);'))
s = s.replace(a, r'''static int lzs_stats(void *opaque, const struct rist_stats *stats)
{
    if (stats->stats_type == RIST_STATS_RECEIVER_FLOW) {
        const struct rist_stats_receiver_flow *f = &stats->stats.receiver_flow;
        fprintf(stderr, "LZS_RIST %u %u %u\n", f->recovered, f->lost, f->rtt);
    }
    rist_stats_free(stats);
    return 0;
}

'''+a)
p.write_text(s.replace(b,'rist_stats_callback_set(s->ctx, 1000, lzs_stats, NULL);\n        '+b))
STATS
fi
(cd "$WORK/build/$d" && ./configure --prefix="$PREFIX" --pkg-config=pkg-config --pkg-config-flags=--static \
  --extra-version="$LZS_REV" --extra-cflags="-I$PREFIX/include" --extra-ldflags="-L$PREFIX/lib" \
  --disable-autodetect --disable-debug --disable-doc --disable-ffplay \
  --enable-zlib --enable-mbedtls --enable-libsrt "${FF_ARGS[@]}" \
  || { tail -50 ffbuild/config.log; exit 1; })
make -C "$WORK/build/$d" -j"$JOBS"
make -C "$WORK/build/$d" install

# ---- package
exe=""; [[ $TARGET == win32-x64 ]] && exe=.exe
pkg="$WORK/pkg"; rm -rf "$pkg"; mkdir -p "$pkg"
cp "$PREFIX/bin/ffmpeg$exe" "$PREFIX/bin/ffprobe$exe" "$pkg/"
if [[ $TARGET == win32-x64 ]]; then $HOST-strip "$pkg"/*.exe; else strip "$pkg/ffmpeg" "$pkg/ffprobe" 2>/dev/null || true; fi
conf="$(grep -m1 'FFMPEG_CONFIGURATION' "$WORK/build/$d/config.h" | sed 's/^#define FFMPEG_CONFIGURATION "//; s/"$//')"
{
  echo "LZ Scopes ffmpeg build $FFVER-$LZS_REV for $TARGET"
  echo "built $(date -u +%Y-%m-%dT%H:%M:%SZ) on $(uname -sm), compiler: $($CC --version | head -1)"
  echo "build script: scripts/ffmpeg-build/build.sh of github.com/larszu/lz-scopes"
  echo; echo "configuration: $conf"; echo; echo "sources (SHA-256 checked):"
  cut -d'|' -f1,3,4 "$SOURCES" | sed 's/|/  /g'
} > "$pkg/BUILD-INFO.txt"
if grep -q -- '--enable-nonfree' "$pkg/BUILD-INFO.txt"; then echo "nonfree im Build" >&2; exit 1; fi
if [[ $LICENSE_MODE == lgpl ]] && grep -Eq -- '--enable-(gpl|nonfree|libx26[45]|libfdk)' <<<"$conf"; then echo "GPL im LGPL-Build" >&2; exit 1; fi
zipname="ffmpeg-$FFVER-$LZS_REV-$TARGET.zip"
rm -f "$OUT/$zipname"
(cd "$pkg" && zip -q -9 "$OUT/$zipname" ./*)
echo "→ $OUT/$zipname ($(du -h "$OUT/$zipname" | cut -f1))"
