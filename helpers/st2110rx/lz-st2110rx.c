// lz-st2110rx – Linux receive helper for ST 2110 / ST 2022-6 RTP flows (#228 stage 2, #229, #231).
//
// Receives the UDP packets of one flow (one or two legs, ST 2022-7) and hands every RTP packet
// together with its receive time stamp to the bridge (server/st2110/rxhelper.mjs). It does not
// assemble pictures; that stays in server/st2110/ (video.mjs, sdi.mjs, timing.mjs).
//
// Paths:
// - sockets: recvmmsg() in batches with SO_TIMESTAMPING. Hardware time stamps when the network card
//   delivers them (SIOCSHWTSTAMP rx_filter ALL, needs CAP_NET_ADMIN), else the kernel's software
//   time stamp. The kind is sent per packet. IP_RECVTOS/IP_RECVTTL give DSCP and TTL.
// - AF_XDP (only when built with libxdp + libbpf, -DLZ_ST2110RX_XDP): an XDP program redirects
//   exactly the UDP packets of the legs into AF_XDP sockets on every receive queue, everything else
//   passes to the kernel. Time stamps there are user space times of the batch (software).
//
// Output on stdout, helper protocol of docs/frame-protocol.md (4-byte tag, uint32 LE length):
//   RXHI  JSON  {path, timestamps, hw:{…}, xdp:{…}, legs:[…]}         once at start
//   PKTS  binary  packets, see docs/frame-protocol.md "ST 2110 receive helper"
//   RXST  JSON  {packets, bytes, kernelDrops, truncated, hardware, software, user}  once a second
//   ERR   JSON  {message, code}                                         fatal, exits afterwards
//
//   lz-st2110rx --leg 239.1.1.1:5004[:198.51.100.7] [--leg …] [--iface 192.0.2.10 | --ifname eth0]
//               [--hw auto|off] [--xdp auto|on|off] [--batch 64]
//   lz-st2110rx --list       JSON: version, xdp compiled in, interfaces with time stamp capabilities
//   lz-st2110rx --selftest   loopback 127.0.0.1: sends RTP packets to itself, checks them (JSON)
//
// C11, glibc and Linux UAPI headers only (plus libxdp/libbpf for the optional AF_XDP path).

#define _GNU_SOURCE
#include <arpa/inet.h>
#include <errno.h>
#include <ifaddrs.h>
#include <linux/errqueue.h>
#include <linux/ethtool.h>
#include <linux/if_ether.h>
#include <linux/net_tstamp.h>
#include <linux/sockios.h>
#include <net/if.h>
#include <netinet/in.h>
#include <netinet/ip.h>
#include <poll.h>
#include <signal.h>
#include <stdarg.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/ioctl.h>
#include <sys/socket.h>
#include <sys/types.h>
#include <time.h>
#include <unistd.h>

#ifdef LZ_ST2110RX_XDP
#include <bpf/bpf.h>
#include <bpf/libbpf.h>
#include <linux/bpf.h>
#include <linux/if_link.h>
#include <sys/mman.h>
#include <xdp/xsk.h>
#endif

#define VERSION "1.0.0"
#define MAX_LEGS 2
#define MAX_BATCH 256
#define PKT_MAX 9000 // jumbo frames (ST 2110-22 may use them); standard flows stay below 1500
#define HDR_BYTES 16

#ifndef SO_TIMESTAMPING
#define SO_TIMESTAMPING 37
#endif
#ifndef SCM_TIMESTAMPING
#define SCM_TIMESTAMPING SO_TIMESTAMPING
#endif

enum { TS_USER = 0, TS_SOFTWARE = 1, TS_HARDWARE = 2 };

typedef struct {
  struct in_addr group, source;
  int port, multicast, has_source, fd;
} Leg;

static Leg legs[MAX_LEGS];
static int nlegs = 0;
static volatile sig_atomic_t stop_flag = 0;
static char ifname[IF_NAMESIZE] = "";
static struct in_addr ifaddr = {0};
static int batch = 64;

static struct {
  uint64_t packets, bytes, truncated, hw, sw, user, kernel_drops;
} stats;

// ---------------------------------------------------------------- output

static void write_all(const void *p, size_t n) {
  const uint8_t *b = p;
  while (n) {
    ssize_t w = write(1, b, n);
    if (w < 0) {
      if (errno == EINTR) continue;
      exit(0); // the bridge closed the pipe
    }
    b += w; n -= (size_t)w;
  }
}

static void record(const char *tag, const void *body, uint32_t len) {
  uint8_t h[8];
  memcpy(h, tag, 4);
  h[4] = len & 0xff; h[5] = (len >> 8) & 0xff; h[6] = (len >> 16) & 0xff; h[7] = (len >> 24) & 0xff;
  write_all(h, 8);
  if (len) write_all(body, len);
}

static void record_json(const char *tag, const char *json) { record(tag, json, (uint32_t)strlen(json)); }

static void fatal(const char *code, const char *fmt, ...) __attribute__((format(printf, 2, 3)));
static void fatal(const char *code, const char *fmt, ...) {
  char msg[400], out[600];
  va_list ap;
  va_start(ap, fmt); vsnprintf(msg, sizeof msg, fmt, ap); va_end(ap);
  for (char *c = msg; *c; c++) if (*c == '"' || *c == '\\') *c = '\'';
  snprintf(out, sizeof out, "{\"message\":\"%s\",\"code\":\"%s\"}", msg, code);
  record_json("ERR ", out);
  exit(1);
}

// PKTS body under construction
static uint8_t *obuf;
static size_t olen = 0, ocap = 0;

static void put_le(uint8_t *p, uint64_t v, int n) { for (int i = 0; i < n; i++) p[i] = (uint8_t)(v >> (8 * i)); }

/** One packet: int64 ns, uint16 length, uint8 leg, uint8 kind|flags, uint8 tos, uint8 ttl, uint16 0. */
static int count_only = 0; // self test: count, write nothing
static uint64_t seq_errors = 0;
static int last_seq = -1;

static void add_packet(int64_t ns, int leg, int kind, int tos, int ttl, const uint8_t *data, size_t len) {
  if (count_only) {
    stats.packets++; stats.bytes += len;
    if (kind == TS_HARDWARE) stats.hw++; else if (kind == TS_SOFTWARE) stats.sw++; else stats.user++;
    int seq = len >= 4 ? (data[2] << 8 | data[3]) : -1;
    if (last_seq >= 0 && seq != ((last_seq + 1) & 0xffff)) seq_errors++;
    last_seq = seq;
    (void)ns; (void)leg; (void)tos; (void)ttl;
    return;
  }
  if (olen + HDR_BYTES + len > ocap) { record("PKTS", obuf, (uint32_t)olen); olen = 0; }
  uint8_t *p = obuf + olen;
  put_le(p, (uint64_t)ns, 8);
  put_le(p + 8, len, 2);
  p[10] = (uint8_t)leg;
  p[11] = (uint8_t)(kind | (tos >= 0 ? 0x80 : 0) | (ttl >= 0 ? 0x40 : 0));
  p[12] = (uint8_t)(tos >= 0 ? tos : 0);
  p[13] = (uint8_t)(ttl >= 0 ? ttl : 0);
  p[14] = p[15] = 0;
  memcpy(p + HDR_BYTES, data, len);
  olen += HDR_BYTES + len;
  stats.packets++; stats.bytes += len;
  if (kind == TS_HARDWARE) stats.hw++; else if (kind == TS_SOFTWARE) stats.sw++; else stats.user++;
}

static void flush_packets(void) { if (olen) { record("PKTS", obuf, (uint32_t)olen); olen = 0; } }

static int64_t now_ns(clockid_t c) { struct timespec t; clock_gettime(c, &t); return (int64_t)t.tv_sec * 1000000000LL + t.tv_nsec; }

// ---------------------------------------------------------------- interface and hardware time stamps

/** Interface name of an IPv4 address (getifaddrs). */
static int ifname_of(struct in_addr a, char *out) {
  struct ifaddrs *list, *i;
  if (getifaddrs(&list) < 0) return -1;
  int found = -1;
  for (i = list; i; i = i->ifa_next) {
    if (!i->ifa_addr || i->ifa_addr->sa_family != AF_INET) continue;
    if (((struct sockaddr_in *)i->ifa_addr)->sin_addr.s_addr == a.s_addr) { snprintf(out, IF_NAMESIZE, "%s", i->ifa_name); found = 0; break; }
  }
  freeifaddrs(list);
  return found;
}

static struct { int ok, changed, phc; struct hwtstamp_config old, now; char reason[64]; } hw;

/** Time stamping capabilities of an interface (ETHTOOL_GET_TS_INFO). */
static int ts_info(int fd, const char *name, struct ethtool_ts_info *info) {
  struct ifreq ifr;
  memset(&ifr, 0, sizeof ifr); memset(info, 0, sizeof *info);
  snprintf(ifr.ifr_name, IF_NAMESIZE, "%s", name);
  info->cmd = ETHTOOL_GET_TS_INFO;
  ifr.ifr_data = (char *)info;
  return ioctl(fd, SIOCETHTOOL, &ifr);
}

/**
 * Hardware receive time stamps for all packets: rx_filter HWTSTAMP_FILTER_ALL. A filter set by
 * ptp4l (PTP only) is widened to ALL, which keeps the PTP packets stamped; the old setting comes
 * back at exit. Without CAP_NET_ADMIN or without support the helper stays with software stamps.
 */
static void hw_enable(int fd) {
  hw.phc = -1;
  if (!ifname[0]) { snprintf(hw.reason, sizeof hw.reason, "no interface given"); return; }
  struct ethtool_ts_info info;
  if (ts_info(fd, ifname, &info) == 0) {
    hw.phc = info.phc_index;
    if (!(info.so_timestamping & SOF_TIMESTAMPING_RX_HARDWARE) || !(info.rx_filters & (1u << HWTSTAMP_FILTER_ALL))) {
      snprintf(hw.reason, sizeof hw.reason, "%s", (info.so_timestamping & SOF_TIMESTAMPING_RX_HARDWARE) ? "card stamps PTP only" : "not supported by the card");
      if (!(info.so_timestamping & SOF_TIMESTAMPING_RX_HARDWARE)) return;
    }
  }
  struct ifreq ifr;
  memset(&ifr, 0, sizeof ifr);
  snprintf(ifr.ifr_name, IF_NAMESIZE, "%s", ifname);
  ifr.ifr_data = (char *)&hw.old;
  if (ioctl(fd, SIOCGHWTSTAMP, &ifr) < 0) { memset(&hw.old, 0, sizeof hw.old); }
  if (hw.old.rx_filter == HWTSTAMP_FILTER_ALL) { hw.ok = 1; hw.now = hw.old; return; }
  hw.now = hw.old;
  hw.now.flags = 0;
  hw.now.rx_filter = HWTSTAMP_FILTER_ALL;
  ifr.ifr_data = (char *)&hw.now;
  if (ioctl(fd, SIOCSHWTSTAMP, &ifr) < 0) {
    snprintf(hw.reason, sizeof hw.reason, "%s", errno == EPERM ? "needs CAP_NET_ADMIN" : errno == EOPNOTSUPP || errno == ERANGE || errno == EINVAL ? "not supported by the card" : strerror(errno));
    return;
  }
  // the driver may answer with a wider filter (anything not NONE stamps our packets if it is ALL)
  hw.ok = hw.now.rx_filter == HWTSTAMP_FILTER_ALL;
  hw.changed = 1;
  if (!hw.ok) snprintf(hw.reason, sizeof hw.reason, "card answered rx_filter %d", hw.now.rx_filter);
}

static void hw_restore(void) {
  if (!hw.changed) return;
  int fd = socket(AF_INET, SOCK_DGRAM, 0);
  struct ifreq ifr;
  memset(&ifr, 0, sizeof ifr);
  snprintf(ifr.ifr_name, IF_NAMESIZE, "%s", ifname);
  ifr.ifr_data = (char *)&hw.old;
  ioctl(fd, SIOCSHWTSTAMP, &ifr);
  close(fd);
  hw.changed = 0;
}

// ---------------------------------------------------------------- sockets path

static int parse_leg(const char *s, Leg *l) {
  char buf[128], *a, *b, *c;
  snprintf(buf, sizeof buf, "%s", s);
  a = buf; b = strchr(a, ':');
  if (!b) return -1;
  *b++ = 0; c = strchr(b, ':');
  if (c) *c++ = 0;
  memset(l, 0, sizeof *l);
  if (inet_pton(AF_INET, a, &l->group) != 1) return -1;
  l->port = atoi(b);
  if (l->port <= 0 || l->port > 65535) return -1;
  if (c && *c) { if (inet_pton(AF_INET, c, &l->source) != 1) return -1; l->has_source = 1; }
  l->multicast = IN_MULTICAST(ntohl(l->group.s_addr));
  l->fd = -1;
  return 0;
}

static void open_leg(Leg *l, int hw_flags) {
  int fd = socket(AF_INET, SOCK_DGRAM | SOCK_NONBLOCK | SOCK_CLOEXEC, 0);
  if (fd < 0) fatal("st2110rx.socket", "socket: %s", strerror(errno));
  int one = 1;
  setsockopt(fd, SOL_SOCKET, SO_REUSEADDR, &one, sizeof one);
  int rcv = 64 * 1024 * 1024;
  if (setsockopt(fd, SOL_SOCKET, SO_RCVBUFFORCE, &rcv, sizeof rcv) < 0) setsockopt(fd, SOL_SOCKET, SO_RCVBUF, &rcv, sizeof rcv);
  struct sockaddr_in sa = { .sin_family = AF_INET, .sin_port = htons((uint16_t)l->port) };
  // binding to the group filters other groups on the same port
  sa.sin_addr.s_addr = l->multicast ? l->group.s_addr : htonl(INADDR_ANY);
  if (bind(fd, (struct sockaddr *)&sa, sizeof sa) < 0) fatal("st2110rx.bind", "bind %s:%d: %s", inet_ntoa(l->group), l->port, strerror(errno));
  if (l->multicast) {
    int r;
    if (l->has_source) {
      struct ip_mreq_source m = { .imr_multiaddr = l->group, .imr_interface = ifaddr, .imr_sourceaddr = l->source };
      r = setsockopt(fd, IPPROTO_IP, IP_ADD_SOURCE_MEMBERSHIP, &m, sizeof m);
    } else {
      struct ip_mreq m = { .imr_multiaddr = l->group, .imr_interface = ifaddr };
      r = setsockopt(fd, IPPROTO_IP, IP_ADD_MEMBERSHIP, &m, sizeof m);
    }
    if (r < 0) fatal("st2110rx.join", "join %s: %s", inet_ntoa(l->group), strerror(errno));
  }
  int flags = SOF_TIMESTAMPING_RX_SOFTWARE | SOF_TIMESTAMPING_SOFTWARE | hw_flags;
  if (setsockopt(fd, SOL_SOCKET, SO_TIMESTAMPING, &flags, sizeof flags) < 0) {
    flags = SOF_TIMESTAMPING_RX_SOFTWARE | SOF_TIMESTAMPING_SOFTWARE;
    setsockopt(fd, SOL_SOCKET, SO_TIMESTAMPING, &flags, sizeof flags);
  }
  setsockopt(fd, IPPROTO_IP, IP_RECVTOS, &one, sizeof one);
  setsockopt(fd, IPPROTO_IP, IP_RECVTTL, &one, sizeof one);
  setsockopt(fd, SOL_SOCKET, SO_RXQ_OVFL, &one, sizeof one);
  l->fd = fd;
}

#define CTRL_BYTES 256
static struct mmsghdr msgs[MAX_BATCH];
static struct iovec iovs[MAX_BATCH];
static uint8_t (*bufs)[PKT_MAX];
static uint8_t ctrls[MAX_BATCH][CTRL_BYTES];
static uint32_t last_ovfl[MAX_LEGS];

/** Receives what is waiting on one leg; returns the number of packets. */
static int drain_leg(int li) {
  Leg *l = &legs[li];
  for (int i = 0; i < batch; i++) {
    iovs[i].iov_base = bufs[i]; iovs[i].iov_len = PKT_MAX;
    memset(&msgs[i].msg_hdr, 0, sizeof msgs[i].msg_hdr);
    msgs[i].msg_hdr.msg_iov = &iovs[i]; msgs[i].msg_hdr.msg_iovlen = 1;
    msgs[i].msg_hdr.msg_control = ctrls[i]; msgs[i].msg_hdr.msg_controllen = CTRL_BYTES;
  }
  int n = recvmmsg(l->fd, msgs, (unsigned)batch, MSG_DONTWAIT, NULL);
  if (n <= 0) return 0;
  int64_t user = -1;
  for (int i = 0; i < n; i++) {
    struct msghdr *m = &msgs[i].msg_hdr;
    int64_t ns = -1; int kind = TS_USER, tos = -1, ttl = -1;
    if (m->msg_flags & MSG_TRUNC) { stats.truncated++; continue; }
    for (struct cmsghdr *c = CMSG_FIRSTHDR(m); c; c = CMSG_NXTHDR(m, c)) {
      if (c->cmsg_level == SOL_SOCKET && c->cmsg_type == SCM_TIMESTAMPING) {
        struct timespec ts[3];
        memcpy(ts, CMSG_DATA(c), sizeof ts);
        if (ts[2].tv_sec || ts[2].tv_nsec) { ns = (int64_t)ts[2].tv_sec * 1000000000LL + ts[2].tv_nsec; kind = TS_HARDWARE; }
        else if (ts[0].tv_sec || ts[0].tv_nsec) { ns = (int64_t)ts[0].tv_sec * 1000000000LL + ts[0].tv_nsec; kind = TS_SOFTWARE; }
      } else if (c->cmsg_level == SOL_SOCKET && c->cmsg_type == SO_RXQ_OVFL) {
        uint32_t d; memcpy(&d, CMSG_DATA(c), 4);
        if (d > last_ovfl[li]) { stats.kernel_drops += d - last_ovfl[li]; last_ovfl[li] = d; }
      } else if (c->cmsg_level == IPPROTO_IP && c->cmsg_type == IP_TOS) {
        tos = *(uint8_t *)CMSG_DATA(c);
      } else if (c->cmsg_level == IPPROTO_IP && c->cmsg_type == IP_TTL) {
        int v; memcpy(&v, CMSG_DATA(c), sizeof v); ttl = v;
      }
    }
    if (ns < 0) { if (user < 0) user = now_ns(CLOCK_REALTIME); ns = user; kind = TS_USER; }
    add_packet(ns, li, kind, tos, ttl, bufs[i], msgs[i].msg_len);
  }
  return n;
}

// ---------------------------------------------------------------- AF_XDP path

#ifdef LZ_ST2110RX_XDP
#define XDP_FRAMES 2048
#define XDP_FRAME_SIZE XSK_UMEM__DEFAULT_FRAME_SIZE
#define XDP_MAX_QUEUES 64

typedef struct {
  struct xsk_umem *umem;
  struct xsk_socket *xsk;
  struct xsk_ring_prod fill;
  struct xsk_ring_cons comp, rx;
  void *area;
} XdpQueue;

static struct {
  int active, ifindex, prog_fd, map_fd, queues, zerocopy;
  uint32_t mode;
  XdpQueue q[XDP_MAX_QUEUES];
  char reason[96];
} xdp;

// BPF instruction helpers (the kernel's macros in linux/filter.h are not UAPI)
#define I(c, d, s, o, i) ((struct bpf_insn){ .code = (c), .dst_reg = (d), .src_reg = (s), .off = (o), .imm = (i) })
#define LDX(sz, d, s, o) I(BPF_LDX | BPF_MEM | (sz), d, s, o, 0)
#define MOV64_REG(d, s) I(BPF_ALU64 | BPF_MOV | BPF_X, d, s, 0, 0)
#define MOV64_IMM(d, i) I(BPF_ALU64 | BPF_MOV | BPF_K, d, 0, 0, i)
#define ADD64_IMM(d, i) I(BPF_ALU64 | BPF_ADD | BPF_K, d, 0, 0, i)
#define JMP_REG(op, d, s, o) I(BPF_JMP | (op) | BPF_X, d, s, o, 0)
#define JMP_IMM(op, d, i, o) I(BPF_JMP | (op) | BPF_K, d, 0, o, i)
#define JMP32_IMM(op, d, i, o) I(BPF_JMP32 | (op) | BPF_K, d, 0, o, i) // 32-bit compare: no sign extension of imm
#define CALL(f) I(BPF_JMP | BPF_CALL, 0, 0, 0, f)
#define EXIT() I(BPF_JMP | BPF_EXIT, 0, 0, 0, 0)

/**
 * XDP program: IPv4 without options, UDP, destination address and port of one of the legs →
 * bpf_redirect_map(xsks, rx_queue_index, XDP_PASS); everything else XDP_PASS (PTP, ARP, IGMP,
 * other flows keep reaching the kernel). Assembled by hand so the build needs no BPF compiler.
 */
static int xdp_program(struct bpf_insn *p, int map_fd) {
  int n = 0;
  p[n++] = MOV64_REG(BPF_REG_6, BPF_REG_1);                       // r6 = ctx
  p[n++] = LDX(BPF_W, BPF_REG_2, BPF_REG_6, 0);                   // r2 = data
  p[n++] = LDX(BPF_W, BPF_REG_3, BPF_REG_6, 4);                   // r3 = data_end
  p[n++] = MOV64_REG(BPF_REG_4, BPF_REG_2);
  p[n++] = ADD64_IMM(BPF_REG_4, 42);                              // eth 14 + ip 20 + udp 8
  int jbound = n; p[n++] = JMP_REG(BPF_JGT, BPF_REG_4, BPF_REG_3, 0);
  int jumps[4 + 3 * MAX_LEGS], nj = 0;
  jumps[nj++] = jbound;
  p[n++] = LDX(BPF_H, BPF_REG_5, BPF_REG_2, 12);                  // ethertype (network order as loaded)
  jumps[nj++] = n; p[n++] = JMP_IMM(BPF_JNE, BPF_REG_5, htons(ETH_P_IP), 0);
  p[n++] = LDX(BPF_B, BPF_REG_5, BPF_REG_2, 14);                  // version / IHL
  jumps[nj++] = n; p[n++] = JMP_IMM(BPF_JNE, BPF_REG_5, 0x45, 0);
  p[n++] = LDX(BPF_B, BPF_REG_5, BPF_REG_2, 23);                  // protocol
  jumps[nj++] = n; p[n++] = JMP_IMM(BPF_JNE, BPF_REG_5, IPPROTO_UDP, 0);
  p[n++] = LDX(BPF_W, BPF_REG_7, BPF_REG_2, 30);                  // destination address
  p[n++] = LDX(BPF_H, BPF_REG_8, BPF_REG_2, 36);                  // destination port
  int hits[MAX_LEGS], nh = 0;
  for (int i = 0; i < nlegs; i++) {
    // next leg when the address differs; redirect when the port matches too
    int skip = n; p[n++] = JMP32_IMM(BPF_JNE, BPF_REG_7, (int32_t)legs[i].group.s_addr, 0);
    hits[nh++] = n; p[n++] = JMP_IMM(BPF_JEQ, BPF_REG_8, htons((uint16_t)legs[i].port), 0);
    p[skip].off = (int16_t)(n - skip - 1);
  }
  // no leg matched: pass
  int jpass_end = n; p[n++] = JMP_IMM(BPF_JA, 0, 0, 0);
  int redirect = n;
  p[n++] = LDX(BPF_W, BPF_REG_2, BPF_REG_6, 16);                  // rx_queue_index
  p[n++] = I(BPF_LD | BPF_DW | BPF_IMM, BPF_REG_1, BPF_PSEUDO_MAP_FD, 0, map_fd);
  p[n++] = I(0, 0, 0, 0, 0);
  p[n++] = MOV64_IMM(BPF_REG_3, XDP_PASS);                        // fallback when the queue has no socket
  p[n++] = CALL(BPF_FUNC_redirect_map);
  p[n++] = EXIT();
  int pass = n;
  p[n++] = MOV64_IMM(BPF_REG_0, XDP_PASS);
  p[n++] = EXIT();
  for (int i = 0; i < nj; i++) p[jumps[i]].off = (int16_t)(pass - jumps[i] - 1);
  for (int i = 0; i < nh; i++) p[hits[i]].off = (int16_t)(redirect - hits[i] - 1);
  p[jpass_end].off = (int16_t)(pass - jpass_end - 1);
  return n;
}

static int queue_count(void) {
  int fd = socket(AF_INET, SOCK_DGRAM, 0);
  struct ethtool_channels ch = { .cmd = ETHTOOL_GCHANNELS };
  struct ifreq ifr;
  memset(&ifr, 0, sizeof ifr);
  snprintf(ifr.ifr_name, IF_NAMESIZE, "%s", ifname);
  ifr.ifr_data = (char *)&ch;
  int q = 1;
  if (ioctl(fd, SIOCETHTOOL, &ifr) == 0) q = (int)(ch.combined_count + ch.rx_count);
  close(fd);
  if (q < 1) q = 1;
  return q > XDP_MAX_QUEUES ? XDP_MAX_QUEUES : q;
}

static void xdp_close(void) {
  for (int i = 0; i < xdp.queues; i++) {
    if (xdp.q[i].xsk) xsk_socket__delete(xdp.q[i].xsk);
    if (xdp.q[i].umem) xsk_umem__delete(xdp.q[i].umem);
    if (xdp.q[i].area) munmap(xdp.q[i].area, (size_t)XDP_FRAMES * XDP_FRAME_SIZE);
    memset(&xdp.q[i], 0, sizeof xdp.q[i]);
  }
  if (xdp.prog_fd > 0) { bpf_xdp_detach(xdp.ifindex, xdp.mode, NULL); close(xdp.prog_fd); }
  if (xdp.map_fd > 0) close(xdp.map_fd);
  xdp.prog_fd = xdp.map_fd = 0;
  xdp.active = 0;
}

static int xdp_fail(const char *why) {
  snprintf(xdp.reason, sizeof xdp.reason, "%s", why);
  xdp_close();
  return -1;
}

static int xdp_open_queue(int qi) {
  XdpQueue *q = &xdp.q[qi];
  size_t size = (size_t)XDP_FRAMES * XDP_FRAME_SIZE;
  q->area = mmap(NULL, size, PROT_READ | PROT_WRITE, MAP_PRIVATE | MAP_ANONYMOUS, -1, 0);
  if (q->area == MAP_FAILED) { q->area = NULL; return -1; }
  struct xsk_umem_config uc = { .fill_size = XDP_FRAMES, .comp_size = 64, .frame_size = XDP_FRAME_SIZE, .frame_headroom = 0 };
  if (xsk_umem__create(&q->umem, q->area, size, &q->fill, &q->comp, &uc)) return -1;
  struct xsk_socket_config sc = { .rx_size = XDP_FRAMES / 2, .tx_size = 0, .libxdp_flags = XSK_LIBXDP_FLAGS__INHIBIT_PROG_LOAD, .xdp_flags = xdp.mode };
  // zero copy where the driver can, else copy mode
  sc.bind_flags = XDP_ZEROCOPY | XDP_USE_NEED_WAKEUP;
  if (xsk_socket__create(&q->xsk, ifname, (uint32_t)qi, q->umem, &q->rx, NULL, &sc)) {
    sc.bind_flags = XDP_COPY | XDP_USE_NEED_WAKEUP;
    if (xsk_socket__create(&q->xsk, ifname, (uint32_t)qi, q->umem, &q->rx, NULL, &sc)) return -1;
  } else if (qi == 0) xdp.zerocopy = 1;
  uint32_t idx;
  if (xsk_ring_prod__reserve(&q->fill, XDP_FRAMES, &idx) != XDP_FRAMES) return -1;
  for (uint32_t i = 0; i < XDP_FRAMES; i++) *xsk_ring_prod__fill_addr(&q->fill, idx++) = (uint64_t)i * XDP_FRAME_SIZE;
  xsk_ring_prod__submit(&q->fill, XDP_FRAMES);
  int key = qi, fd = xsk_socket__fd(q->xsk);
  if (bpf_map_update_elem(xdp.map_fd, &key, &fd, 0)) return -1;
  return 0;
}

/** Sets up the AF_XDP path on `ifname`; returns 0 when active. */
static int xdp_open(int required) {
  (void)required;
  libbpf_set_print(NULL); // reasons go into RXHI, not onto stderr
  if (!ifname[0]) return xdp_fail("no interface given");
  xdp.ifindex = (int)if_nametoindex(ifname);
  if (!xdp.ifindex) return xdp_fail("unknown interface");
  xdp.queues = queue_count();
  xdp.map_fd = bpf_map_create(BPF_MAP_TYPE_XSKMAP, "lz_st2110_xsks", 4, 4, (uint32_t)xdp.queues, NULL);
  if (xdp.map_fd < 0) { xdp.map_fd = 0; return xdp_fail(errno == EPERM ? "needs CAP_NET_ADMIN, CAP_BPF" : "XSKMAP not available"); }
  struct bpf_insn prog[64];
  int n = xdp_program(prog, xdp.map_fd);
  char log[4096] = "";
  LIBBPF_OPTS(bpf_prog_load_opts, po, .log_buf = log, .log_size = sizeof log, .log_level = 0);
  xdp.prog_fd = bpf_prog_load(BPF_PROG_TYPE_XDP, "lz_st2110rx", "Dual BSD/GPL", prog, (size_t)n, &po);
  if (xdp.prog_fd < 0) { xdp.prog_fd = 0; return xdp_fail("XDP program rejected by the kernel"); }
  // driver mode first, generic (skb) mode where the driver has no XDP; never replace a foreign program
  xdp.mode = XDP_FLAGS_UPDATE_IF_NOEXIST | XDP_FLAGS_DRV_MODE;
  if (bpf_xdp_attach(xdp.ifindex, xdp.prog_fd, xdp.mode, NULL)) {
    xdp.mode = XDP_FLAGS_UPDATE_IF_NOEXIST | XDP_FLAGS_SKB_MODE;
    if (bpf_xdp_attach(xdp.ifindex, xdp.prog_fd, xdp.mode, NULL)) { int e = errno; close(xdp.prog_fd); xdp.prog_fd = 0; return xdp_fail(e == EBUSY || e == EEXIST ? "another XDP program is attached" : "XDP attach failed"); }
  }
  for (int i = 0; i < xdp.queues; i++) if (xdp_open_queue(i)) return xdp_fail("AF_XDP socket failed");
  xdp.active = 1;
  return 0;
}

/** Leg of a frame by destination address and port; −1 when it is not ours. */
static int xdp_leg(const uint8_t *f, uint32_t len, const uint8_t **payload, uint32_t *plen, int *tos, int *ttl) {
  if (len < 42 || f[12] != 0x08 || f[13] != 0x00 || (f[14] >> 4) != 4) return -1;
  uint32_t ihl = (uint32_t)(f[14] & 15) * 4;
  if (f[23] != IPPROTO_UDP || len < 14 + ihl + 8) return -1;
  uint32_t dst; memcpy(&dst, f + 30, 4);
  const uint8_t *udp = f + 14 + ihl;
  uint16_t port = (uint16_t)(udp[2] << 8 | udp[3]), ulen = (uint16_t)(udp[4] << 8 | udp[5]);
  for (int i = 0; i < nlegs; i++) {
    if (legs[i].group.s_addr != dst || legs[i].port != port) continue;
    if (ulen < 8 || 14 + ihl + ulen > len) return -1;
    *payload = udp + 8; *plen = ulen - 8u; *tos = f[15]; *ttl = f[22];
    return i;
  }
  return -1;
}

static int xdp_drain(int qi) {
  XdpQueue *q = &xdp.q[qi];
  uint32_t idx = 0, n = xsk_ring_cons__peek(&q->rx, (uint32_t)batch, &idx);
  if (!n) {
    if (xsk_ring_prod__needs_wakeup(&q->fill)) recvfrom(xsk_socket__fd(q->xsk), NULL, 0, MSG_DONTWAIT, NULL, NULL);
    return 0;
  }
  int64_t t = now_ns(CLOCK_REALTIME);
  uint32_t fidx;
  while (xsk_ring_prod__reserve(&q->fill, n, &fidx) != n) { /* the fill ring holds every frame, cannot stay full */ }
  for (uint32_t i = 0; i < n; i++) {
    const struct xdp_desc *d = xsk_ring_cons__rx_desc(&q->rx, idx + i);
    const uint8_t *f = xsk_umem__get_data(q->area, d->addr), *pl; uint32_t pn; int tos, ttl;
    int li = xdp_leg(f, d->len, &pl, &pn, &tos, &ttl);
    if (li >= 0) add_packet(t, li, TS_USER, tos, ttl, pl, pn);
    *xsk_ring_prod__fill_addr(&q->fill, fidx + i) = xsk_umem__extract_addr(d->addr);
  }
  xsk_ring_prod__submit(&q->fill, n);
  xsk_ring_cons__release(&q->rx, n);
  return (int)n;
}
#endif

// ---------------------------------------------------------------- list, selftest

static void list_interfaces(void) {
  struct ifaddrs *list, *i;
  int fd = socket(AF_INET, SOCK_DGRAM, 0);
  printf("{\"ok\":true,\"version\":\"%s\",\"xdp\":%s,\"interfaces\":[", VERSION,
#ifdef LZ_ST2110RX_XDP
         "true"
#else
         "false"
#endif
  );
  int first = 1;
  if (getifaddrs(&list) == 0) {
    for (i = list; i; i = i->ifa_next) {
      if (!i->ifa_addr || i->ifa_addr->sa_family != AF_INET) continue;
      char a[INET_ADDRSTRLEN];
      inet_ntop(AF_INET, &((struct sockaddr_in *)i->ifa_addr)->sin_addr, a, sizeof a);
      struct ethtool_ts_info info;
      int ok = ts_info(fd, i->ifa_name, &info) == 0;
      printf("%s{\"name\":\"%s\",\"address\":\"%s\",\"phc\":%d,\"rxHardware\":%s,\"filterAll\":%s}", first ? "" : ",", i->ifa_name, a,
             ok ? info.phc_index : -1, ok && (info.so_timestamping & SOF_TIMESTAMPING_RX_HARDWARE) ? "true" : "false",
             ok && (info.rx_filters & (1u << HWTSTAMP_FILTER_ALL)) ? "true" : "false");
      first = 0;
    }
    freeifaddrs(list);
  }
  printf("]}\n");
  close(fd);
}

/** Loopback self test: 2000 RTP packets to itself, every one with a kernel time stamp. */
static int selftest(void) {
  Leg l;
  parse_leg("127.0.0.1:0", &l);
  int fd = socket(AF_INET, SOCK_DGRAM, 0);
  struct sockaddr_in sa = { .sin_family = AF_INET, .sin_addr.s_addr = htonl(INADDR_LOOPBACK) };
  bind(fd, (struct sockaddr *)&sa, sizeof sa);
  socklen_t sl = sizeof sa;
  getsockname(fd, (struct sockaddr *)&sa, &sl);
  close(fd);
  l.port = ntohs(sa.sin_port);
  legs[0] = l; nlegs = 1;
  open_leg(&legs[0], 0);
  int tx = socket(AF_INET, SOCK_DGRAM, 0);
  uint8_t pkt[1200];
  int sent = 0, got = 0, stamped = 0, order_ok = 1;
  int64_t first = 0, last = 0, prev = 0;
  uint16_t expect = 0;
  bufs = calloc(MAX_BATCH, PKT_MAX);
  for (int k = 0; k < 2000; k++) {
    memset(pkt, 0, sizeof pkt);
    pkt[0] = 0x80; pkt[1] = 96; pkt[2] = (uint8_t)(k >> 8); pkt[3] = (uint8_t)k;
    if (sendto(tx, pkt, sizeof pkt, 0, (struct sockaddr *)&sa, sizeof sa) == sizeof pkt) sent++;
    if (k % 32 == 31 || k == 1999) {
      usleep(200);
      for (;;) {
        for (int i = 0; i < batch; i++) {
          iovs[i].iov_base = bufs[i]; iovs[i].iov_len = PKT_MAX;
          memset(&msgs[i].msg_hdr, 0, sizeof msgs[i].msg_hdr);
          msgs[i].msg_hdr.msg_iov = &iovs[i]; msgs[i].msg_hdr.msg_iovlen = 1;
          msgs[i].msg_hdr.msg_control = ctrls[i]; msgs[i].msg_hdr.msg_controllen = CTRL_BYTES;
        }
        int n = recvmmsg(legs[0].fd, msgs, (unsigned)batch, MSG_DONTWAIT, NULL);
        if (n <= 0) break;
        for (int i = 0; i < n; i++) {
          struct msghdr *m = &msgs[i].msg_hdr;
          uint16_t seq = (uint16_t)(bufs[i][2] << 8 | bufs[i][3]);
          if (seq != expect) order_ok = 0;
          expect = (uint16_t)(seq + 1);
          got++;
          for (struct cmsghdr *c = CMSG_FIRSTHDR(m); c; c = CMSG_NXTHDR(m, c)) {
            if (c->cmsg_level != SOL_SOCKET || c->cmsg_type != SCM_TIMESTAMPING) continue;
            struct timespec ts[3];
            memcpy(ts, CMSG_DATA(c), sizeof ts);
            int64_t ns = (int64_t)ts[0].tv_sec * 1000000000LL + ts[0].tv_nsec;
            if (ns > 0) { stamped++; if (!first) first = ns; if (ns < prev) order_ok = 0; prev = last = ns; }
          }
        }
      }
    }
  }
  int64_t skew = now_ns(CLOCK_REALTIME) - last;
  int ok = sent == 2000 && got == sent && stamped == got && order_ok && skew >= 0 && skew < 5000000000LL;
  printf("{\"ok\":%s,\"sent\":%d,\"received\":%d,\"stamped\":%d,\"ordered\":%s,\"spanUs\":%lld,\"timestamps\":\"software\"}\n", ok ? "true" : "false", sent, got, stamped,
         order_ok ? "true" : "false", (long long)((last - first) / 1000));
  return ok ? 0 : 1;
}

#ifdef LZ_ST2110RX_XDP
/**
 * AF_XDP self test on the loopback interface (needs root, or CAP_NET_ADMIN + CAP_BPF + CAP_NET_RAW):
 * the XDP program in generic mode on `lo` redirects the test flow, everything else passes.
 */
static int selftest_xdp(void) {
  Leg l;
  parse_leg("127.0.0.1:0", &l);
  l.port = 20000 + (int)(getpid() % 20000);
  legs[0] = l; nlegs = 1;
  snprintf(ifname, sizeof ifname, "lo");
  bufs = calloc(MAX_BATCH, PKT_MAX);
  open_leg(&legs[0], 0);
  count_only = 1;
  if (xdp_open(1)) { printf("{\"ok\":false,\"path\":\"xdp\",\"reason\":\"%s\"}\n", xdp.reason); return 1; }
  int tx = socket(AF_INET, SOCK_DGRAM, 0);
  struct sockaddr_in sa = { .sin_family = AF_INET, .sin_port = htons((uint16_t)l.port), .sin_addr.s_addr = htonl(INADDR_LOOPBACK) };
  uint8_t pkt[1200];
  int sent = 0;
  for (int k = 0; k < 2000; k++) {
    memset(pkt, 0, sizeof pkt);
    pkt[0] = 0x80; pkt[1] = 96; pkt[2] = (uint8_t)(k >> 8); pkt[3] = (uint8_t)k;
    if (sendto(tx, pkt, sizeof pkt, 0, (struct sockaddr *)&sa, sizeof sa) == sizeof pkt) sent++;
    if (k % 32 == 31) for (int q = 0; q < xdp.queues; q++) while (xdp_drain(q) > 0) {}
  }
  int64_t until = now_ns(CLOCK_MONOTONIC) + 500000000LL;
  while (stats.packets < (uint64_t)sent && now_ns(CLOCK_MONOTONIC) < until) for (int q = 0; q < xdp.queues; q++) xdp_drain(q);
  // what reached the socket instead was not redirected
  uint64_t via_xdp = stats.packets;
  drain_leg(0);
  uint64_t via_socket = stats.packets - via_xdp;
  int ok = sent == 2000 && via_xdp == (uint64_t)sent && seq_errors == 0;
  printf("{\"ok\":%s,\"path\":\"xdp\",\"mode\":\"%s\",\"zerocopy\":%s,\"queues\":%d,\"sent\":%d,\"viaXdp\":%llu,\"viaSocket\":%llu,\"sequenceErrors\":%llu}\n",
         ok ? "true" : "false", (xdp.mode & XDP_FLAGS_SKB_MODE) ? "generic" : "driver", xdp.zerocopy ? "true" : "false", xdp.queues, sent,
         (unsigned long long)via_xdp, (unsigned long long)via_socket, (unsigned long long)seq_errors);
  xdp_close();
  return ok ? 0 : 1;
}
#endif

// ---------------------------------------------------------------- main

static void on_signal(int s) { (void)s; stop_flag = 1; }

static void hello(const char *path, int hw_wanted) {
  char out[2048], lg[512] = "";
  size_t o = 0;
  for (int i = 0; i < nlegs; i++) {
    char g[INET_ADDRSTRLEN], s[INET_ADDRSTRLEN] = "";
    inet_ntop(AF_INET, &legs[i].group, g, sizeof g);
    if (legs[i].has_source) inet_ntop(AF_INET, &legs[i].source, s, sizeof s);
    o += (size_t)snprintf(lg + o, sizeof lg - o, "%s{\"group\":\"%s\",\"port\":%d%s%s%s}", i ? "," : "", g, legs[i].port, s[0] ? ",\"source\":\"" : "", s, s[0] ? "\"" : "");
  }
  const char *xr = "not built in";
#ifdef LZ_ST2110RX_XDP
  xr = xdp.reason[0] ? xdp.reason : "";
#endif
  snprintf(out, sizeof out,
           "{\"version\":\"%s\",\"path\":\"%s\",\"timestamps\":\"%s\",\"ifname\":\"%s\","
           "\"hw\":{\"wanted\":%s,\"ok\":%s,\"phc\":%d,\"reason\":\"%s\"},\"xdp\":{\"built\":%s,\"active\":%s,\"zerocopy\":%s,\"queues\":%d,\"reason\":\"%s\"},\"legs\":[%s]}",
           VERSION, path, strcmp(path, "xdp") == 0 ? "software" : hw.ok ? "hardware" : "software", ifname, hw_wanted ? "true" : "false", hw.ok ? "true" : "false", hw.phc, hw.reason,
#ifdef LZ_ST2110RX_XDP
           "true", xdp.active ? "true" : "false", xdp.zerocopy ? "true" : "false", xdp.queues,
#else
           "false", "false", "false", 0,
#endif
           xr, lg);
  record_json("RXHI", out);
}

int main(int argc, char **argv) {
  int hw_mode = 1, xdp_mode = 1; // auto
  for (int i = 1; i < argc; i++) {
    const char *a = argv[i], *v = i + 1 < argc ? argv[i + 1] : NULL;
    if (!strcmp(a, "--list")) { list_interfaces(); return 0; }
    if (!strcmp(a, "--selftest")) return selftest();
    if (!strcmp(a, "--selftest-xdp")) {
#ifdef LZ_ST2110RX_XDP
      return selftest_xdp();
#else
      printf("{\"ok\":false,\"path\":\"xdp\",\"reason\":\"not built in\"}\n");
      return 1;
#endif
    }
    if (!strcmp(a, "--version")) { printf("%s\n", VERSION); return 0; }
    if (!v) fatal("st2110rx.args", "%s needs a value", a);
    if (!strcmp(a, "--leg")) {
      if (nlegs >= MAX_LEGS) fatal("st2110rx.args", "at most %d legs", MAX_LEGS);
      if (parse_leg(v, &legs[nlegs])) fatal("st2110rx.args", "--leg %s: expected group:port[:source]", v);
      nlegs++;
    } else if (!strcmp(a, "--iface")) {
      if (inet_pton(AF_INET, v, &ifaddr) != 1) fatal("st2110rx.args", "--iface %s: IPv4 address", v);
      if (!ifname[0] && ifname_of(ifaddr, ifname)) fatal("st2110rx.iface", "no interface has the address %s", v);
    } else if (!strcmp(a, "--ifname")) {
      snprintf(ifname, sizeof ifname, "%s", v);
    } else if (!strcmp(a, "--hw")) hw_mode = strcmp(v, "off") != 0;
    else if (!strcmp(a, "--xdp")) xdp_mode = !strcmp(v, "off") ? 0 : !strcmp(v, "on") ? 2 : 1;
    else if (!strcmp(a, "--batch")) { batch = atoi(v); if (batch < 1) batch = 1; if (batch > MAX_BATCH) batch = MAX_BATCH; }
    else fatal("st2110rx.args", "unknown option %s", a);
    i++;
  }
  if (!nlegs) fatal("st2110rx.args", "--leg group:port missing");
  bufs = calloc(MAX_BATCH, PKT_MAX);
  ocap = 1 << 20;
  obuf = malloc(ocap);
  if (!bufs || !obuf) fatal("st2110rx.memory", "out of memory");
  struct sigaction sa = { .sa_handler = on_signal };
  sigaction(SIGTERM, &sa, NULL); sigaction(SIGINT, &sa, NULL);
  signal(SIGPIPE, SIG_IGN);

  int probe = socket(AF_INET, SOCK_DGRAM, 0);
  if (hw_mode) hw_enable(probe);
  else snprintf(hw.reason, sizeof hw.reason, "switched off");
  close(probe);
  atexit(hw_restore);
  int hw_flags = hw.ok ? SOF_TIMESTAMPING_RX_HARDWARE | SOF_TIMESTAMPING_RAW_HARDWARE : 0;
  for (int i = 0; i < nlegs; i++) open_leg(&legs[i], hw_flags); // also joins the groups for the XDP path

  const char *path = "sockets";
#ifdef LZ_ST2110RX_XDP
  if (xdp_mode && xdp_open(xdp_mode == 2) == 0) path = "xdp";
  else if (xdp_mode == 2) fatal("st2110rx.xdp", "AF_XDP: %s", xdp.reason);
  if (!xdp_mode) snprintf(xdp.reason, sizeof xdp.reason, "switched off");
#else
  if (xdp_mode == 2) fatal("st2110rx.xdp", "AF_XDP: not built in (libxdp/libbpf missing at build time)");
#endif
  hello(path, hw_mode);

  struct pollfd pf[MAX_LEGS + 64];
  int npf = 0;
#ifdef LZ_ST2110RX_XDP
  if (xdp.active) for (int i = 0; i < xdp.queues; i++) pf[npf++] = (struct pollfd){ .fd = xsk_socket__fd(xdp.q[i].xsk), .events = POLLIN };
#endif
  int sock_base = npf;
  for (int i = 0; i < nlegs; i++) pf[npf++] = (struct pollfd){ .fd = legs[i].fd, .events = POLLIN };
  int64_t next_stat = now_ns(CLOCK_MONOTONIC) + 1000000000LL;
  while (!stop_flag) {
    int r = poll(pf, (nfds_t)npf, 50);
    if (r < 0 && errno != EINTR) fatal("st2110rx.poll", "poll: %s", strerror(errno));
    if (r > 0) {
#ifdef LZ_ST2110RX_XDP
      for (int i = 0; i < sock_base; i++) if (pf[i].revents & POLLIN) while (xdp_drain(i) == batch) {}
#endif
      // the sockets also deliver on the XDP path: packets the program passes (e.g. IP options)
      for (int i = sock_base; i < npf; i++) if (pf[i].revents & POLLIN) while (drain_leg(i - sock_base) == batch) {}
      flush_packets();
    }
    int64_t t = now_ns(CLOCK_MONOTONIC);
    if (t >= next_stat) {
      next_stat = t + 1000000000LL;
      char st[400];
      snprintf(st, sizeof st, "{\"packets\":%llu,\"bytes\":%llu,\"kernelDrops\":%llu,\"truncated\":%llu,\"hardware\":%llu,\"software\":%llu,\"user\":%llu}",
               (unsigned long long)stats.packets, (unsigned long long)stats.bytes, (unsigned long long)stats.kernel_drops, (unsigned long long)stats.truncated,
               (unsigned long long)stats.hw, (unsigned long long)stats.sw, (unsigned long long)stats.user);
      record_json("RXST", st);
    }
  }
#ifdef LZ_ST2110RX_XDP
  xdp_close();
#endif
  hw_restore();
  return 0;
}
