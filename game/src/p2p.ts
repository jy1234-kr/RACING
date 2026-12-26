import Peer, { type DataConnection } from 'peerjs';
import type { CarLivery } from './carMesh';

export const MP_MAX_PLAYERS = 8;
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const PEER_PREFIX = 'rollingstart-p2p-';

export const MP_LIVERIES: CarLivery[] = [
  { sponsor: 'APEX', number: '01', primary: '#ff2442', secondary: '#ffe900', accent: '#121826', spoiler: '#ffe900' },
  { sponsor: 'CYAN', number: '07', primary: '#00c8ff', secondary: '#ffffff', accent: '#092347', spoiler: '#ffffff' },
  { sponsor: 'VOLT', number: '14', primary: '#ffd400', secondary: '#141824', accent: '#ff3b30', spoiler: '#141824' },
  { sponsor: 'MINT', number: '22', primary: '#00e599', secondary: '#092638', accent: '#ffffff', spoiler: '#00e599' },
  { sponsor: 'NOVA', number: '55', primary: '#b34dff', secondary: '#fff59d', accent: '#1d1033', spoiler: '#ff66cc' },
  { sponsor: 'SOLAR', number: '88', primary: '#ff7700', secondary: '#161b29', accent: '#fff4d6', spoiler: '#ffaa00' },
];

export interface PeerPlayer {
  id: string;
  name: string;
  liveryIndex: number;
  ready: boolean;
  isHost: boolean;
  gridSlot: number;
  rtt: number;
  finished: boolean;
  finishTime: number | null;
  totalDistance: number;
}

export interface RoomSettings {
  circuitId: string;
  mirror: boolean;
  laps: number;
  withAi: boolean;
}

export interface RemoteCarPacket {
  id: string;
  t: number;
  s: number;
  lateral: number;
  heading: number;
  speed: number;
  driftAngle: number;
  lap: number;
  dist: number;
  gear: number;
  brake: boolean;
  flying: boolean;
  finished: boolean;
  finishTime: number | null;
}

type NetMessage =
  | { type: 'hello'; player: Omit<PeerPlayer, 'isHost' | 'gridSlot' | 'rtt'> }
  | { type: 'lobby'; players: PeerPlayer[]; settings: RoomSettings; code: string }
  | { type: 'ready'; id: string; ready: boolean }
  | { type: 'profile'; id: string; name: string; liveryIndex: number }
  | { type: 'start'; settings: RoomSettings; players: PeerPlayer[]; startAt: number }
  | { type: 'state'; packet: RemoteCarPacket }
  | { type: 'finish'; id: string; finishTime: number; totalDistance: number }
  | { type: 'rematch' }
  | { type: 'ping'; sentAt: number; from: string }
  | { type: 'pong'; sentAt: number; from: string };

export type P2PStatus = 'idle' | 'connecting' | 'hosting' | 'joined' | 'error';

export interface P2PCallbacks {
  onStatus(status: P2PStatus, message?: string): void;
  onLobby(players: PeerPlayer[], settings: RoomSettings, code: string): void;
  onStart(settings: RoomSettings, players: PeerPlayer[], startAt: number): void;
  onRemoteState(packet: RemoteCarPacket): void;
  onFinish(id: string, finishTime: number, totalDistance: number): void;
  onRematch(): void;
  onPeerLeave(player: PeerPlayer): void;
}

function generateRoomCode(): string {
  let out = '';
  for (let i = 0; i < 4; i++) {
    out += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  }
  return out;
}

export function normalizeRoomCode(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^RS/, '').slice(0, 6);
}

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.cloudflare.com:3478' },
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
};

export class P2PNetwork {
  private peer?: Peer;
  private hostConn?: DataConnection;
  private readonly guestConns = new Map<string, DataConnection>();
  private pingTimer = 0;

  status: P2PStatus = 'idle';
  isHost = false;
  roomCode = '';
  selfId = '';
  selfName = 'DRIVER';
  selfLivery = 0;

  players: PeerPlayer[] = [];
  settings: RoomSettings = {
    circuitId: '777',
    mirror: false,
    laps: 3,
    withAi: true,
  };

  constructor(private readonly cb: P2PCallbacks) {
    try {
      const savedName = localStorage.getItem('rollingstart.mp.name');
      if (savedName) this.selfName = savedName.slice(0, 14);
      const savedLivery = Number(localStorage.getItem('rollingstart.mp.livery'));
      if (Number.isInteger(savedLivery) && savedLivery >= 0 && savedLivery < MP_LIVERIES.length) {
        this.selfLivery = savedLivery;
      }
    } catch { /* ignore */ }
  }

  get active(): boolean {
    return this.status === 'hosting' || this.status === 'joined';
  }

  get inviteUrl(): string {
    const url = new URL(window.location.href);
    url.searchParams.set('room', this.roomCode);
    return url.toString();
  }

  setProfile(name: string, liveryIndex: number) {
    this.selfName = (name.trim() || 'DRIVER').slice(0, 14);
    this.selfLivery = Math.max(0, Math.min(MP_LIVERIES.length - 1, liveryIndex));
    try {
      localStorage.setItem('rollingstart.mp.name', this.selfName);
      localStorage.setItem('rollingstart.mp.livery', String(this.selfLivery));
    } catch { /* ignore */ }

    if (this.isHost && this.selfId) {
      const self = this.players.find(p => p.id === this.selfId);
      if (self) {
        self.name = this.selfName;
        self.liveryIndex = this.selfLivery;
        this.broadcastLobby();
      }
    } else if (this.hostConn?.open) {
      this.send(this.hostConn, {
        type: 'profile',
        id: this.selfId,
        name: this.selfName,
        liveryIndex: this.selfLivery,
      });
    }
  }

  hostRoom(initialSettings: RoomSettings) {
    this.leave();
    this.isHost = true;
    this.settings = { ...initialSettings };
    this.roomCode = generateRoomCode();
    this.status = 'connecting';
    this.cb.onStatus('connecting', 'Creating P2P room...');

    const peerId = PEER_PREFIX + this.roomCode;
    const peer = new Peer(peerId, { config: RTC_CONFIG, debug: 0 });
    this.peer = peer;

    peer.on('open', id => {
      this.selfId = id;
      this.status = 'hosting';
      this.players = [{
        id,
        name: this.selfName,
        liveryIndex: this.selfLivery,
        ready: true,
        isHost: true,
        gridSlot: 0,
        rtt: 0,
        finished: false,
        finishTime: null,
        totalDistance: 0,
      }];
      this.cb.onStatus('hosting', `Room RS-${this.roomCode} ready`);
      this.broadcastLobby();
      this.startHeartbeat();
    });

    peer.on('connection', conn => {
      if (this.guestConns.size >= MP_MAX_PLAYERS - 1) {
        conn.on('open', () => conn.close());
        return;
      }
      this.guestConns.set(conn.peer, conn);
      conn.on('data', data => this.handleHostData(conn, data as NetMessage));
      conn.on('close', () => this.removeGuest(conn.peer));
      conn.on('error', () => this.removeGuest(conn.peer));
    });

    peer.on('error', err => {
      if (err.type === 'unavailable-id') {
        // Retry once with a fresh room code
        this.roomCode = generateRoomCode();
        this.hostRoom(this.settings);
        return;
      }
      this.status = 'error';
      this.cb.onStatus('error', err.message || 'Signaling server unavailable');
    });
  }

  joinRoom(rawCode: string) {
    const code = normalizeRoomCode(rawCode);
    if (!code) {
      this.cb.onStatus('error', 'Enter a valid 4-character room code');
      return;
    }
    this.leave();
    this.isHost = false;
    this.roomCode = code;
    this.status = 'connecting';
    this.cb.onStatus('connecting', `Joining RS-${code}...`);

    const peer = new Peer({ config: RTC_CONFIG, debug: 0 });
    this.peer = peer;

    peer.on('open', id => {
      this.selfId = id;
      const conn = peer.connect(PEER_PREFIX + code, { reliable: false });
      this.hostConn = conn;

      const timeout = window.setTimeout(() => {
        if (!conn.open && this.status === 'connecting') {
          this.status = 'error';
          this.cb.onStatus('error', `Room RS-${code} not found or NAT blocked`);
          this.leave(false);
        }
      }, 12000);

      conn.on('open', () => {
        window.clearTimeout(timeout);
        this.status = 'joined';
        this.cb.onStatus('joined', `Connected to RS-${code}`);
        this.send(conn, {
          type: 'hello',
          player: {
            id: this.selfId,
            name: this.selfName,
            liveryIndex: this.selfLivery,
            ready: true,
            finished: false,
            finishTime: null,
            totalDistance: 0,
          },
        });
        this.startHeartbeat();
      });

      conn.on('data', data => this.handleGuestData(data as NetMessage));
      conn.on('close', () => {
        window.clearTimeout(timeout);
        if (this.status !== 'idle') {
          this.status = 'error';
          this.cb.onStatus('error', 'Disconnected from host');
          this.leave(false);
        }
      });
      conn.on('error', () => {
        window.clearTimeout(timeout);
        this.status = 'error';
        this.cb.onStatus('error', 'Peer connection failed');
      });
    });

    peer.on('error', err => {
      this.status = 'error';
      this.cb.onStatus('error', err.message || 'Unable to connect to signaling server');
    });
  }

  updateSettings(patch: Partial<RoomSettings>) {
    if (!this.isHost) return;
    this.settings = { ...this.settings, ...patch };
    this.broadcastLobby();
  }

  toggleReady() {
    const self = this.players.find(p => p.id === this.selfId);
    if (!self) return;
    self.ready = !self.ready;
    if (this.isHost) {
      this.broadcastLobby();
    } else if (this.hostConn?.open) {
      this.send(this.hostConn, { type: 'ready', id: this.selfId, ready: self.ready });
    }
  }

  startRace() {
    if (!this.isHost) return;
    this.players.forEach((p, idx) => {
      p.gridSlot = idx;
      p.finished = false;
      p.finishTime = null;
      p.totalDistance = 0;
    });
    const startAt = Date.now() + 350;
    const msg: NetMessage = {
      type: 'start',
      settings: { ...this.settings },
      players: this.players.map(p => ({ ...p })),
      startAt,
    };
    this.broadcast(msg);
    this.cb.onStart(msg.settings, msg.players, startAt);
  }

  sendState(packet: RemoteCarPacket) {
    if (!this.active) return;
    const msg: NetMessage = { type: 'state', packet };
    if (this.isHost) {
      this.broadcast(msg);
    } else if (this.hostConn?.open) {
      this.send(this.hostConn, msg);
    }
  }

  sendFinish(finishTime: number, totalDistance: number) {
    if (!this.active) return;
    const self = this.players.find(p => p.id === this.selfId);
    if (self) {
      self.finished = true;
      self.finishTime = finishTime;
      self.totalDistance = totalDistance;
    }
    const msg: NetMessage = { type: 'finish', id: this.selfId, finishTime, totalDistance };
    if (this.isHost) {
      this.broadcast(msg);
    } else if (this.hostConn?.open) {
      this.send(this.hostConn, msg);
    }
    this.cb.onFinish(this.selfId, finishTime, totalDistance);
  }

  sendRematch() {
    if (!this.isHost) return;
    this.players.forEach(p => {
      p.finished = false;
      p.finishTime = null;
      p.totalDistance = 0;
    });
    this.broadcast({ type: 'rematch' });
    this.cb.onRematch();
    this.broadcastLobby();
  }

  leave(resetStatus = true) {
    if (this.pingTimer) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = 0;
    }
    for (const conn of this.guestConns.values()) {
      try { conn.close(); } catch { /* ignore */ }
    }
    this.guestConns.clear();
    if (this.hostConn) {
      try { this.hostConn.close(); } catch { /* ignore */ }
      this.hostConn = undefined;
    }
    if (this.peer) {
      try { this.peer.destroy(); } catch { /* ignore */ }
      this.peer = undefined;
    }
    this.isHost = false;
    this.players = [];
    if (resetStatus) {
      this.status = 'idle';
      this.roomCode = '';
      this.cb.onStatus('idle');
    }
  }

  private startHeartbeat() {
    if (this.pingTimer) window.clearInterval(this.pingTimer);
    this.pingTimer = window.setInterval(() => {
      if (!this.active) return;
      const msg: NetMessage = { type: 'ping', sentAt: performance.now(), from: this.selfId };
      if (this.isHost) {
        this.broadcast(msg);
      } else if (this.hostConn?.open) {
        this.send(this.hostConn, msg);
      }
    }, 2200);
  }

  private handleHostData(conn: DataConnection, msg: NetMessage) {
    if (!msg || typeof msg !== 'object') return;
    switch (msg.type) {
      case 'hello': {
        if (this.players.some(p => p.id === msg.player.id)) return;
        this.players.push({
          ...msg.player,
          isHost: false,
          gridSlot: this.players.length,
          rtt: 0,
        });
        this.broadcastLobby();
        break;
      }
      case 'ready': {
        const p = this.players.find(pl => pl.id === msg.id);
        if (p) {
          p.ready = msg.ready;
          this.broadcastLobby();
        }
        break;
      }
      case 'profile': {
        const p = this.players.find(pl => pl.id === msg.id);
        if (p) {
          p.name = msg.name.slice(0, 14);
          p.liveryIndex = Math.max(0, Math.min(MP_LIVERIES.length - 1, msg.liveryIndex));
          this.broadcastLobby();
        }
        break;
      }
      case 'state': {
        const p = this.players.find(pl => pl.id === msg.packet.id);
        if (p) {
          p.totalDistance = msg.packet.dist;
          p.finished = msg.packet.finished;
          p.finishTime = msg.packet.finishTime;
        }
        this.cb.onRemoteState(msg.packet);
        this.broadcast(msg, conn.peer);
        break;
      }
      case 'finish': {
        const p = this.players.find(pl => pl.id === msg.id);
        if (p) {
          p.finished = true;
          p.finishTime = msg.finishTime;
          p.totalDistance = msg.totalDistance;
        }
        this.cb.onFinish(msg.id, msg.finishTime, msg.totalDistance);
        this.broadcast(msg, conn.peer);
        break;
      }
      case 'ping': {
        this.send(conn, { type: 'pong', sentAt: msg.sentAt, from: this.selfId });
        break;
      }
      case 'pong': {
        const rtt = Math.max(1, Math.round(performance.now() - msg.sentAt));
        const p = this.players.find(pl => pl.id === conn.peer);
        if (p) p.rtt = rtt;
        break;
      }
    }
  }

  private handleGuestData(msg: NetMessage) {
    if (!msg || typeof msg !== 'object') return;
    switch (msg.type) {
      case 'lobby': {
        this.players = msg.players;
        this.settings = msg.settings;
        this.roomCode = msg.code;
        this.cb.onLobby(this.players, this.settings, this.roomCode);
        break;
      }
      case 'start': {
        this.players = msg.players;
        this.settings = msg.settings;
        this.cb.onStart(msg.settings, msg.players, msg.startAt);
        break;
      }
      case 'state': {
        const p = this.players.find(pl => pl.id === msg.packet.id);
        if (p) {
          p.totalDistance = msg.packet.dist;
          p.finished = msg.packet.finished;
          p.finishTime = msg.packet.finishTime;
        }
        this.cb.onRemoteState(msg.packet);
        break;
      }
      case 'finish': {
        const p = this.players.find(pl => pl.id === msg.id);
        if (p) {
          p.finished = true;
          p.finishTime = msg.finishTime;
          p.totalDistance = msg.totalDistance;
        }
        this.cb.onFinish(msg.id, msg.finishTime, msg.totalDistance);
        break;
      }
      case 'rematch': {
        this.players.forEach(p => {
          p.finished = false;
          p.finishTime = null;
          p.totalDistance = 0;
        });
        this.cb.onRematch();
        break;
      }
      case 'ping': {
        if (this.hostConn?.open) {
          this.send(this.hostConn, { type: 'pong', sentAt: msg.sentAt, from: this.selfId });
        }
        break;
      }
      case 'pong': {
        const rtt = Math.max(1, Math.round(performance.now() - msg.sentAt));
        const self = this.players.find(pl => pl.id === this.selfId);
        if (self) self.rtt = rtt;
        break;
      }
    }
  }

  private removeGuest(peerId: string) {
    this.guestConns.delete(peerId);
    const idx = this.players.findIndex(p => p.id === peerId);
    if (idx >= 0) {
      const [removed] = this.players.splice(idx, 1);
      this.cb.onPeerLeave(removed);
      this.broadcastLobby();
    }
  }

  private broadcastLobby() {
    this.players.forEach((p, idx) => { p.gridSlot = idx; });
    const msg: NetMessage = {
      type: 'lobby',
      players: this.players.map(p => ({ ...p })),
      settings: { ...this.settings },
      code: this.roomCode,
    };
    this.broadcast(msg);
    this.cb.onLobby(msg.players, msg.settings, msg.code);
  }

  private broadcast(msg: NetMessage, excludeId?: string) {
    for (const [id, conn] of this.guestConns) {
      if (id === excludeId || !conn.open) continue;
      this.send(conn, msg);
    }
  }

  private send(conn: DataConnection, msg: NetMessage) {
    try {
      conn.send(msg);
    } catch { /* ignore dropped packet */ }
  }
}
