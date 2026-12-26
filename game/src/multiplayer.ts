import * as THREE from 'three';
import { createStockCarMesh, type StockCarVisual } from './carMesh';
import type { Circuit, SpeedwayTrack } from './track';
import { formatTime } from './hud';
import {
  MP_LIVERIES,
  MP_MAX_PLAYERS,
  P2PNetwork,
  type P2PStatus,
  type PeerPlayer,
  type RemoteCarPacket,
  type RoomSettings,
} from './p2p';
import './multiplayer.css';

interface RemoteCarEntry {
  id: string;
  name: string;
  liveryIndex: number;
  visual: StockCarVisual;
  tag: THREE.Sprite;
  target: RemoteCarPacket;
  displayS: number;
  displayLateral: number;
  displayHeading: number;
  displaySpeed: number;
  displayDrift: number;
  worldPos: THREE.Vector3;
  lastSeenAt: number;
  wheelDistance: number;
}

function createNameTag(name: string, color: string): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = 'rgba(5, 18, 46, 0.85)';
  ctx.strokeStyle = color;
  ctx.lineWidth = 4;
  ctx.fillRect(10, 10, 236, 44);
  ctx.strokeRect(10, 10, 236, 44);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'italic 900 28px Arial Black, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(name.slice(0, 12).toUpperCase(), 128, 33);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(5.4, 1.35, 1);
  sprite.position.set(0, 3.1, 0);
  sprite.renderOrder = 20;
  return sprite;
}

export interface MultiplayerHost {
  circuits: readonly Circuit[];
  scene: THREE.Scene;
  getTrack(): SpeedwayTrack;
  onStartMatch(settings: RoomSettings, myGridSlot: number, totalPlayers: number): void;
  onReturnToLobby(): void;
  playChime(ok: boolean): void;
}

export class MultiplayerManager {
  readonly net: P2PNetwork;
  readonly group = new THREE.Group();
  private readonly remotes = new Map<string, RemoteCarEntry>();

  private readonly overlay = document.createElement('div');
  private readonly hudBoard = document.createElement('div');
  private readonly toastEl = document.createElement('div');
  private toastTimer = 0;

  private status: P2PStatus = 'idle';
  private statusText = 'Create a room or join with a friend’s code (WebRTC P2P).';
  private inMatch = false;
  private sendClock = 0;
  private hudClock = 0;

  constructor(private readonly host: MultiplayerHost) {
    this.net = new P2PNetwork({
      onStatus: (status, message) => {
        this.status = status;
        if (message) this.statusText = message;
        if (status === 'idle') this.clearRemotes();
        this.renderLobby();
      },
      onLobby: () => this.renderLobby(),
      onStart: (settings, players) => {
        this.inMatch = true;
        this.close();
        this.clearRemotes();
        const me = players.find(p => p.id === this.net.selfId);
        this.toast(`RACE START · ${players.length} PLAYERS`);
        this.host.onStartMatch(settings, me?.gridSlot ?? 0, players.length);
      },
      onRemoteState: packet => this.ingestRemoteState(packet),
      onFinish: (id, time) => {
        const player = this.net.players.find(p => p.id === id);
        if (player && id !== this.net.selfId) {
          this.toast(`${player.name} FINISHED · ${formatTime(time)}`);
        }
        this.renderHudBoard(0);
      },
      onRematch: () => {
        this.inMatch = false;
        this.clearRemotes();
        this.hudBoard.classList.add('hidden');
        this.open();
        this.host.onReturnToLobby();
      },
      onPeerLeave: player => {
        this.removeRemote(player.id);
        this.toast(`${player.name} LEFT`);
      },
    });

    this.host.scene.add(this.group);

    this.overlay.id = 'mp-overlay';
    this.overlay.className = 'hidden';
    document.body.append(this.overlay);

    this.hudBoard.id = 'mp-hud-board';
    this.hudBoard.className = 'hidden';
    document.body.append(this.hudBoard);

    this.toastEl.id = 'mp-toast';
    this.toastEl.className = 'hidden';
    this.toastEl.setAttribute('role', 'status');
    document.body.append(this.toastEl);

    // Auto-open lobby when visiting an invite link (?room=XXXX)
    const params = new URLSearchParams(window.location.search);
    const inviteCode = params.get('room');
    if (inviteCode) {
      window.setTimeout(() => {
        this.open(inviteCode);
      }, 300);
    }
  }

  get isOpen(): boolean {
    return !this.overlay.classList.contains('hidden');
  }

  get activeMatch(): boolean {
    return this.inMatch && this.net.active;
  }

  get withAi(): boolean {
    return !this.activeMatch || this.net.settings.withAi;
  }

  get remoteCount(): number {
    return this.remotes.size;
  }

  open(prefillCode?: string) {
    this.overlay.classList.remove('hidden');
    this.renderLobby(prefillCode);
  }

  close() {
    this.overlay.classList.add('hidden');
  }

  exitMatchToTitle() {
    this.inMatch = false;
    this.clearRemotes();
    this.hudBoard.classList.add('hidden');
  }

  leaveRoom() {
    this.inMatch = false;
    this.clearRemotes();
    this.hudBoard.classList.add('hidden');
    this.net.leave();
    this.renderLobby();
  }

  toast(msg: string) {
    this.toastEl.textContent = msg;
    this.toastEl.classList.remove('hidden');
    if (this.toastTimer) window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => this.toastEl.classList.add('hidden'), 3200);
  }

  broadcastLocalState(
    dt: number,
    state: {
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
  ) {
    if (!this.activeMatch) return;
    const self = this.net.players.find(p => p.id === this.net.selfId);
    if (self) {
      self.totalDistance = state.dist;
      self.finished = state.finished;
      self.finishTime = state.finishTime;
    }
    this.sendClock += dt;
    if (this.sendClock < 0.05) return; // 20 Hz WebRTC state broadcast
    this.sendClock = 0;

    this.net.sendState({
      id: this.net.selfId,
      t: performance.now(),
      ...state,
    });
  }

  notifyFinished(finishTime: number, totalDistance: number) {
    if (!this.activeMatch) return;
    this.net.sendFinish(finishTime, totalDistance);
  }

  updateRemotes(dt: number, track: SpeedwayTrack, playerDist: number, showHud: boolean) {
    if (!this.activeMatch) {
      this.hudBoard.classList.add('hidden');
      return;
    }
    const alpha = 1 - Math.exp(-12 * dt);
    const len = track.totalLength;

    for (const entry of this.remotes.values()) {
      const p = entry.target;
      // Dead-reckon slightly along track
      const age = Math.min(0.25, (performance.now() - entry.lastSeenAt) / 1000);
      const predictedS = track.wrapS(p.s + p.speed * age);

      // Shortest wrapped delta on loop
      let ds = predictedS - entry.displayS;
      if (ds > len * 0.5) ds -= len;
      if (ds < -len * 0.5) ds += len;

      entry.displayS = track.wrapS(entry.displayS + ds * alpha);
      entry.displayLateral += (p.lateral - entry.displayLateral) * alpha;
      entry.displayHeading += (p.heading - entry.displayHeading) * alpha;
      entry.displaySpeed += (p.speed - entry.displaySpeed) * alpha;
      entry.displayDrift += (p.driftAngle - entry.displayDrift) * alpha;
      entry.wheelDistance += entry.displaySpeed * dt;

      const sample = track.sampleAt(entry.displayS);
      entry.worldPos.copy(sample.pos).addScaledVector(sample.right, entry.displayLateral);
      entry.visual.root.position.copy(entry.worldPos);

      const basis = new THREE.Matrix4().makeBasis(
        sample.right,
        sample.up,
        sample.tangent.clone().negate()
      );
      const quat = new THREE.Quaternion().setFromRotationMatrix(basis);
      const yaw = new THREE.Quaternion().setFromAxisAngle(
        new THREE.Vector3(0, 1, 0),
        -(entry.displayHeading + entry.displayDrift)
      );
      quat.multiply(yaw);
      entry.visual.root.quaternion.copy(quat);

      entry.visual.brakeLights.color.setHex(p.brake ? 0xff2828 : 0x550808);
      entry.visual.setWheelTravel(
        entry.wheelDistance,
        entry.displaySpeed,
        track.tunnelShade(entry.displayS),
        track,
        entry.displayLateral,
        entry.wheelDistance
      );
    }

    if (showHud) {
      this.hudBoard.classList.remove('hidden');
      this.hudClock += dt;
      if (this.hudClock >= 0.12) {
        this.hudClock = 0;
        this.renderHudBoard(playerDist);
      }
    } else {
      this.hudBoard.classList.add('hidden');
    }
  }

  /** Returns remote car positions for drawing on the HUD minimap */
  getMinimapMarkers(): Array<{ x: number; z: number; color: string; name: string }> {
    const out: Array<{ x: number; z: number; color: string; name: string }> = [];
    for (const e of this.remotes.values()) {
      out.push({
        x: e.worldPos.x,
        z: e.worldPos.z,
        color: MP_LIVERIES[e.liveryIndex % MP_LIVERIES.length].primary,
        name: e.name,
      });
    }
    return out;
  }

  getPlayerRank(): number {
    const sorted = this.getStandings();
    const idx = sorted.findIndex(p => p.id === this.net.selfId);
    return idx >= 0 ? idx + 1 : 1;
  }

  getStandings(): PeerPlayer[] {
    return [...this.net.players].sort((a, b) => {
      if (a.finished && b.finished) return (a.finishTime ?? Infinity) - (b.finishTime ?? Infinity);
      if (a.finished) return -1;
      if (b.finished) return 1;
      return b.totalDistance - a.totalDistance;
    });
  }

  private ingestRemoteState(packet: RemoteCarPacket) {
    if (packet.id === this.net.selfId) return;
    let entry = this.remotes.get(packet.id);
    if (!entry) {
      const peer = this.net.players.find(p => p.id === packet.id);
      const liveryIdx = peer?.liveryIndex ?? 0;
      const livery = MP_LIVERIES[liveryIdx % MP_LIVERIES.length];
      const visual = createStockCarMesh(livery);
      const tag = createNameTag(peer?.name ?? 'RIVAL', livery.primary);
      visual.root.add(tag);
      this.group.add(visual.root);

      entry = {
        id: packet.id,
        name: peer?.name ?? 'RIVAL',
        liveryIndex: liveryIdx,
        visual,
        tag,
        target: packet,
        displayS: packet.s,
        displayLateral: packet.lateral,
        displayHeading: packet.heading,
        displaySpeed: packet.speed,
        displayDrift: packet.driftAngle,
        worldPos: new THREE.Vector3(),
        lastSeenAt: performance.now(),
        wheelDistance: 0,
      };
      this.remotes.set(packet.id, entry);
    } else {
      entry.target = packet;
      entry.lastSeenAt = performance.now();
    }
  }

  private removeRemote(id: string) {
    const entry = this.remotes.get(id);
    if (!entry) return;
    this.group.remove(entry.visual.root);
    this.remotes.delete(id);
  }

  private clearRemotes() {
    for (const entry of this.remotes.values()) {
      this.group.remove(entry.visual.root);
    }
    this.remotes.clear();
  }

  private renderHudBoard(playerDist: number) {
    const self = this.net.players.find(p => p.id === this.net.selfId);
    if (self) self.totalDistance = playerDist;
    const sorted = this.getStandings();
    const leaderDist = sorted[0]?.totalDistance ?? 0;

    this.hudBoard.innerHTML = `<div class="mp-hud-title">P2P · RS-${this.net.roomCode}</div>` +
      '<ol>' +
      sorted.map((p, i) => {
        const livery = MP_LIVERIES[p.liveryIndex % MP_LIVERIES.length];
        const gap = p.finished && p.finishTime !== null
          ? formatTime(p.finishTime)
          : i === 0
            ? 'LEAD'
            : `-${Math.round(Math.max(0, leaderDist - p.totalDistance))}m`;
        return `<li class="${p.id === this.net.selfId ? 'self' : ''}">` +
          `<span>${i + 1}</span>` +
          `<span class="swatch" style="background:${livery.primary}"></span>` +
          `<span>${this.escape(p.name)}</span>` +
          `<span class="gap">${gap}</span></li>`;
      }).join('') +
      '</ol>';
  }

  private escape(str: string): string {
    return str.replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]!));
  }

  private renderLobby(prefillCode?: string) {
    if (!this.isOpen) return;
    const connected = this.net.active;
    const isHost = this.net.isHost;
    const s = this.net.settings;

    const swatches = MP_LIVERIES.map((liv, i) =>
      `<button type="button" class="mp-swatch" data-livery="${i}" aria-label="Car color ${i + 1}" aria-pressed="${i === this.net.selfLivery}" style="background:linear-gradient(135deg,${liv.primary} 60%,${liv.secondary} 60%)"></button>`
    ).join('');

    const profileHtml = `
      <div class="mp-box">
        <label class="mp-label" for="mp-name">Driver name</label>
        <input id="mp-name" class="mp-input" maxlength="14" value="${this.escape(this.net.selfName)}" placeholder="DRIVER" />
        <div class="mp-swatches">${swatches}</div>
      </div>`;

    let bodyHtml = '';
    if (!connected) {
      bodyHtml = `
        <div class="mp-grid">
          ${profileHtml}
          <div class="mp-box">
            <label class="mp-label" for="mp-code">Room code</label>
            <input id="mp-code" class="mp-input" maxlength="7" value="${this.escape(prefillCode ?? this.net.roomCode)}" placeholder="ABCD" />
            <div class="mp-actions-row">
              <button type="button" class="mp-btn primary" id="mp-join">Join Room</button>
              <button type="button" class="mp-btn" id="mp-host">Create Room</button>
            </div>
          </div>
        </div>
        <div class="mp-box" style="font-size:12px;color:#b8d9ff;line-height:1.45;">
          Direct WebRTC P2P multiplayer (up to ${MP_MAX_PLAYERS} players). No server required — create a room, share the 4-letter code or invite link, and race on all ${this.host.circuits.length} circuits!
        </div>`;
    } else {
      const playerRows = this.net.players.map(p => {
        const liv = MP_LIVERIES[p.liveryIndex % MP_LIVERIES.length];
        return `<li class="mp-player-row" style="border-left-color:${liv.primary}">
          <span>${this.escape(p.name)}${p.id === this.net.selfId ? ' (YOU)' : ''}</span>
          ${p.isHost ? '<span class="badge">HOST</span>' : ''}
          ${p.rtt > 0 ? `<span class="rtt">${p.rtt} ms</span>` : ''}
          <span class="ready">${p.ready ? 'READY' : 'WAITING'}</span>
        </li>`;
      }).join('');

      const circuitOpts = this.host.circuits.map(c =>
        `<option value="${c.id}" ${c.id === s.circuitId ? 'selected' : ''}>${c.name} (${c.difficulty})</option>`
      ).join('');
      const lapOpts = [1, 2, 3, 4, 6, 8].map(n =>
        `<option value="${n}" ${n === s.laps ? 'selected' : ''}>${n} ${n === 1 ? 'Lap' : 'Laps'}</option>`
      ).join('');

      bodyHtml = `
        <div class="mp-room-banner">
          <div>
            <span class="mp-label" style="margin:0;">Room Code</span>
            <div class="mp-room-code">RS-${this.net.roomCode}</div>
          </div>
          <div class="mp-actions-row" style="margin:0;">
            <button type="button" class="mp-btn" id="mp-copy-code">Copy Code</button>
            <button type="button" class="mp-btn" id="mp-copy-link">Copy Invite Link</button>
            <button type="button" class="mp-btn danger" id="mp-leave">Leave</button>
          </div>
        </div>
        <div class="mp-grid">
          ${profileHtml}
          <div class="mp-box">
            <span class="mp-label">Drivers (${this.net.players.length}/${MP_MAX_PLAYERS})</span>
            <ul class="mp-players">${playerRows}</ul>
          </div>
        </div>
        <div class="mp-box">
          <div class="mp-settings">
            <div>
              <label class="mp-label" for="mp-circuit">Circuit</label>
              <select id="mp-circuit" class="mp-select" ${isHost ? '' : 'disabled'}>${circuitOpts}</select>
            </div>
            <div>
              <label class="mp-label" for="mp-laps">Laps</label>
              <select id="mp-laps" class="mp-select" ${isHost ? '' : 'disabled'}>${lapOpts}</select>
            </div>
            <div>
              <label class="mp-label">Options</label>
              <label class="mp-check"><input type="checkbox" id="mp-mirror" ${s.mirror ? 'checked' : ''} ${isHost ? '' : 'disabled'} /> Mirror</label>
              <label class="mp-check"><input type="checkbox" id="mp-ai" ${s.withAi ? 'checked' : ''} ${isHost ? '' : 'disabled'} /> AI Pack</label>
            </div>
          </div>
          <div class="mp-actions-row">
            ${isHost
              ? `<button type="button" class="mp-btn primary" id="mp-start">Start Race (${this.net.players.length} Players)</button>`
              : `<button type="button" class="mp-btn primary" id="mp-ready">Toggle Ready</button>`}
          </div>
        </div>`;
    }

    this.overlay.innerHTML = `<div class="mp-card" role="dialog" aria-modal="true" aria-label="Multiplayer Lobby">
      <div class="mp-header">
        <div>
          <small>Rolling Start // WebRTC P2P</small>
          <h2>Multiplayer Lobby</h2>
        </div>
        <button type="button" class="mp-close" id="mp-close">Close</button>
      </div>
      <div class="mp-status" data-state="${this.status}">${this.escape(this.statusText)}</div>
      ${bodyHtml}
    </div>`;

    this.overlay.querySelector('#mp-close')?.addEventListener('click', () => {
      this.host.playChime(true);
      this.close();
    });

    const nameInput = this.overlay.querySelector<HTMLInputElement>('#mp-name');
    nameInput?.addEventListener('change', () => {
      this.net.setProfile(nameInput.value, this.net.selfLivery);
    });

    this.overlay.querySelectorAll<HTMLButtonElement>('.mp-swatch').forEach(btn => {
      btn.addEventListener('click', () => {
        this.host.playChime(false);
        const idx = Number(btn.dataset.livery);
        this.net.setProfile(nameInput?.value ?? this.net.selfName, idx);
        this.renderLobby(this.overlay.querySelector<HTMLInputElement>('#mp-code')?.value);
      });
    });

    this.overlay.querySelector('#mp-host')?.addEventListener('click', () => {
      this.host.playChime(true);
      this.net.setProfile(nameInput?.value ?? this.net.selfName, this.net.selfLivery);
      const track = this.host.getTrack();
      this.net.hostRoom({
        circuitId: track.course.id,
        mirror: track.direction === -1,
        laps: Math.min(4, track.course.laps),
        withAi: true,
      });
    });

    this.overlay.querySelector('#mp-join')?.addEventListener('click', () => {
      this.host.playChime(true);
      this.net.setProfile(nameInput?.value ?? this.net.selfName, this.net.selfLivery);
      const code = this.overlay.querySelector<HTMLInputElement>('#mp-code')?.value ?? '';
      this.net.joinRoom(code);
    });

    this.overlay.querySelector('#mp-copy-code')?.addEventListener('click', () => {
      void navigator.clipboard?.writeText(`RS-${this.net.roomCode}`);
      this.toast(`COPIED RS-${this.net.roomCode}`);
    });

    this.overlay.querySelector('#mp-copy-link')?.addEventListener('click', () => {
      void navigator.clipboard?.writeText(this.net.inviteUrl);
      this.toast('INVITE LINK COPIED');
    });

    this.overlay.querySelector('#mp-leave')?.addEventListener('click', () => {
      this.host.playChime(true);
      this.leaveRoom();
    });

    this.overlay.querySelector('#mp-ready')?.addEventListener('click', () => {
      this.host.playChime(false);
      this.net.toggleReady();
    });

    this.overlay.querySelector('#mp-start')?.addEventListener('click', () => {
      this.host.playChime(true);
      this.net.startRace();
    });

    this.overlay.querySelector<HTMLSelectElement>('#mp-circuit')?.addEventListener('change', e => {
      this.net.updateSettings({ circuitId: (e.target as HTMLSelectElement).value });
    });
    this.overlay.querySelector<HTMLSelectElement>('#mp-laps')?.addEventListener('change', e => {
      this.net.updateSettings({ laps: Number((e.target as HTMLSelectElement).value) });
    });
    this.overlay.querySelector<HTMLInputElement>('#mp-mirror')?.addEventListener('change', e => {
      this.net.updateSettings({ mirror: (e.target as HTMLInputElement).checked });
    });
    this.overlay.querySelector<HTMLInputElement>('#mp-ai')?.addEventListener('change', e => {
      this.net.updateSettings({ withAi: (e.target as HTMLInputElement).checked });
    });
  }
}
