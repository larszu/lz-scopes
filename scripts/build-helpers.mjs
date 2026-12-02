// Builds the native capture helpers into helpers/bin/ (git-ignored; the desktop app
// ships whatever is there). Each helper is optional – missing SDKs are skipped.
//
//   DECKLINK_SDK_DIR=~/SDKs/Blackmagic_DeckLink_SDK_16.0 node scripts/build-helpers.mjs
//
// NDI: builds without the SDK (helpers/ndi/ndi-min.h); the NDI runtime is loaded at run
// time from the user's installation.
//
// AJA: libajantv2 (MIT) from scripts/aja-sdk-fetch.mjs (or AJA_SDK_DIR), built with CMake
// together with the helper and linked statically (helpers/aja/README.md).
//
// lz-wincap (Windows only, DXGI Desktop Duplication, no SDK): built on Windows by default, elsewhere
// as `node scripts/build-helpers.mjs wincap` (selftest only).
//
// DeckLink: the Desktop Video SDK is a free download from Blackmagic Design after
// registration and is not part of this repository. macOS and Linux build here with
// clang++/g++; Windows needs MIDL (see helpers/decklink/README.md).
//
// ST 2110 receive helper (Linux only): plain C, no SDK. With libxdp + libbpf (pkg-config) it gets
// the AF_XDP path as well; without them it is built without it (helpers/st2110rx/README.md).
// LZS_ST2110RX_XDP=0 forces the build without AF_XDP, =1 makes missing libraries an error.

import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, realpathSync, rmSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const bin = join(root, 'helpers', 'bin');
mkdirSync(bin, { recursive: true });
const only = process.argv.slice(2);
const want = (name) => !only.length || only.includes(name);
const run = (cmd, args) => { console.log(`> ${cmd} ${args.join(' ')}`); execFileSync(cmd, args, { stdio: 'inherit' }); };

function buildDeckLink() {
  // DECKLINK_SDK_DIR, else the include files fetched by scripts/decklink-sdk-fetch.mjs
  const fetched = join(root, 'vendor', 'decklink-sdk');
  const sdk = process.env.DECKLINK_SDK_DIR || (existsSync(fetched) ? fetched : '');
  if (!sdk) return console.log('decklink: übersprungen – erst npm run decklink:fetch (oder DECKLINK_SDK_DIR setzen)');
  const src = join(root, 'helpers', 'decklink', 'lz-decklink.cpp');
  if (process.platform === 'darwin') {
    const inc = [join(sdk, 'Mac', 'include'), sdk].find((d) => existsSync(join(d, 'DeckLinkAPI.h')));
    if (!inc) throw new Error(`DeckLinkAPI.h nicht gefunden unter ${sdk}/Mac/include`);
    run('clang++', ['-std=c++17', '-O2', '-arch', 'arm64', '-arch', 'x86_64', '-mmacosx-version-min=11.0', `-I${inc}`, src, join(inc, 'DeckLinkAPIDispatch.cpp'),
      '-framework', 'CoreFoundation', '-o', join(bin, 'lz-decklink')]);
  } else if (process.platform === 'linux') {
    const inc = [join(sdk, 'Linux', 'include'), sdk].find((d) => existsSync(join(d, 'DeckLinkAPI.h')));
    if (!inc) throw new Error(`DeckLinkAPI.h nicht gefunden unter ${sdk}/Linux/include`);
    run('g++', ['-std=c++17', '-O2', `-I${inc}`, src, join(inc, 'DeckLinkAPIDispatch.cpp'), '-ldl', '-lpthread', '-o', join(bin, 'lz-decklink')]);
  } else if (process.platform === 'win32') {
    // MSVC developer environment needed (midl, cl): "x64 Native Tools" console or, in CI, ilammy/msvc-dev-cmd
    const inc = join(sdk, 'Win', 'include');
    if (!existsSync(join(inc, 'DeckLinkAPI.idl'))) throw new Error(`DeckLinkAPI.idl nicht gefunden unter ${inc}`);
    const gen = join(root, 'helpers', 'decklink', 'win-gen');
    mkdirSync(gen, { recursive: true });
    run('midl', ['/nologo', '/env', 'x64', '/h', 'DeckLinkAPI.h', '/iid', 'DeckLinkAPI_i.c', '/out', gen, '/I', inc, join(inc, 'DeckLinkAPI.idl')]);
    run('cl', ['/nologo', '/EHsc', '/O2', '/std:c++17', '/utf-8', `/I${gen}`, src, join(gen, 'DeckLinkAPI_i.c'), `/Fo${gen}\\`,
      `/Fe${join(bin, 'lz-decklink.exe')}`, 'ole32.lib', 'oleaut32.lib']);
  } else {
    console.log(`decklink: ${process.platform} nicht unterstützt`);
  }
}

/**
 * macOS SDK path with a version in its name: libajantv2's CMakeOptions.cmake parses the major and
 * minor version out of CMAKE_OSX_SYSROOT, and CMake 4 leaves it empty (MacOSX.sdk has no version).
 */
export function versionedMacSdk() {
  const sdk = realpathSync(execFileSync('xcrun', ['--sdk', 'macosx', '--show-sdk-path'], { encoding: 'utf8' }).trim());
  if (/MacOSX\d+\.\d+/.test(basename(sdk))) return sdk;
  const ver = execFileSync('xcrun', ['--sdk', 'macosx', '--show-sdk-version'], { encoding: 'utf8' }).trim();
  const named = join(dirname(sdk), `MacOSX${/\./.test(ver) ? ver : `${ver}.0`}.sdk`);
  if (!existsSync(named)) throw new Error(`macOS-SDK mit Versionsnummer nicht gefunden (${named})`);
  return named;
}

function buildAja() {
  const fetched = join(root, 'vendor', 'libajantv2');
  const sdk = process.env.AJA_SDK_DIR || (existsSync(join(fetched, 'CMakeLists.txt')) ? fetched : '');
  if (!sdk) return console.log('aja: übersprungen – erst npm run aja:fetch (oder AJA_SDK_DIR setzen)');
  const src = join(root, 'helpers', 'aja'), out = join(src, 'build');
  const args = ['-S', src, '-B', out, '-DCMAKE_BUILD_TYPE=Release', `-DAJA_SDK_DIR=${resolve(sdk)}`];
  if (process.platform === 'darwin') args.push(`-DCMAKE_OSX_SYSROOT=${versionedMacSdk()}`, '-DCMAKE_OSX_ARCHITECTURES=arm64;x86_64', '-DCMAKE_OSX_DEPLOYMENT_TARGET=11.0');
  if (process.platform === 'win32') args.push('-A', 'x64');
  run('cmake', args);
  run('cmake', ['--build', out, '--config', 'Release', '--target', 'lz-aja', '--parallel']);
  const exe = process.platform === 'win32' ? 'lz-aja.exe' : 'lz-aja';
  const built = [join(out, 'Release', exe), join(out, exe)].find((f) => existsSync(f));
  if (!built) throw new Error(`aja: ${exe} nach dem Bau nicht gefunden unter ${out}`);
  copyFileSync(built, join(bin, exe));
}

// ColorSync display-profile helper (#17): Swift, public ColorSync API, macOS only, universal.
function buildColorSync() {
  if (process.platform !== 'darwin') return console.log('colorsync: nur macOS');
  const src = join(root, 'helpers', 'colorsync', 'lzs-colorsync.swift'), out = join(bin, 'lzs-colorsync');
  const parts = ['arm64', 'x86_64'].map((a) => { const o = `${out}-${a}`; run('swiftc', ['-O', '-target', `${a}-apple-macos11`, src, '-o', o]); return o; });
  run('lipo', ['-create', ...parts, '-output', out]);
  for (const p of parts) rmSync(p);
}

function buildNdi() {
  const dir = join(root, 'helpers', 'ndi');
  const src = join(dir, 'lz-ndi.cpp');
  if (process.platform === 'darwin') {
    run('clang++', ['-std=c++17', '-O2', '-arch', 'arm64', '-arch', 'x86_64', '-mmacosx-version-min=11.0', `-I${dir}`, src, '-o', join(bin, 'lz-ndi')]);
  } else if (process.platform === 'linux') {
    run('g++', ['-std=c++17', '-O2', `-I${dir}`, src, '-ldl', '-lpthread', '-o', join(bin, 'lz-ndi')]);
  } else {
    run('cl', ['/nologo', '/EHsc', '/O2', '/std:c++17', `/I${dir}`, src, `/Fe:${join(bin, 'lz-ndi.exe')}`, `/Fo:${join(bin, 'lz-ndi.obj')}`]);
  }
}

function buildSt2110rx() {
  if (process.platform !== 'linux') return console.log('st2110rx: nur Linux');
  const src = join(root, 'helpers', 'st2110rx', 'lz-st2110rx.c'), out = join(bin, 'lz-st2110rx');
  const cc = process.env.CC || 'gcc';
  const flags = ['-std=gnu11', '-O2', '-Wall', '-Wextra'];
  const wantXdp = process.env.LZS_ST2110RX_XDP;
  let xdp = null;
  if (wantXdp !== '0') {
    try {
      const pc = (a) => execFileSync('pkg-config', [a, 'libxdp', 'libbpf'], { encoding: 'utf8' }).trim().split(/\s+/).filter(Boolean);
      xdp = { cflags: pc('--cflags'), libs: pc('--libs') };
    } catch { if (wantXdp === '1') throw new Error('st2110rx: libxdp/libbpf nicht gefunden (pkg-config)'); }
  }
  if (xdp) run(cc, [...flags, '-DLZ_ST2110RX_XDP', ...xdp.cflags, src, ...xdp.libs, '-o', out]);
  else { console.log('st2110rx: ohne AF_XDP (libxdp/libbpf fehlen)'); run(cc, [...flags, src, '-o', out]); }
}

// Windows screen capture through DXGI Desktop Duplication (#204): no SDK, the system's d3d11/dxgi libraries.
// Built on Windows by default; elsewhere only when asked for by name (the --selftest of the conversion runs anywhere).
function buildWincap() {
  const src = join(root, 'helpers', 'wincap', 'lz-wincap.cpp');
  if (process.platform === 'win32') {
    run('cl', ['/nologo', '/EHsc', '/O2', '/std:c++17', '/utf-8', src, `/Fe:${join(bin, 'lz-wincap.exe')}`, `/Fo:${join(bin, 'lz-wincap.obj')}`,
      'd3d11.lib', 'dxgi.lib', 'user32.lib']);
  } else {
    run(process.platform === 'darwin' ? 'clang++' : 'g++', ['-std=c++17', '-O2', src, '-o', join(bin, 'lz-wincap')]);
  }
}

if (want('ndi')) buildNdi();
if (want('decklink')) buildDeckLink();
if (want('aja')) buildAja();
if (want('colorsync')) buildColorSync();
if (want('st2110rx')) buildSt2110rx();
if (only.includes('wincap') || (!only.length && process.platform === 'win32')) buildWincap();
