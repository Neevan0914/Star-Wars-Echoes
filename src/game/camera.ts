import * as THREE from 'three';
import { clamp, damp, dampAngle, yawTo } from '../core/math';
import type { Input } from '../core/input';

/** Third-person orbit camera with lock-on framing and trauma-based shake. */
export class FollowCamera {
  camera: THREE.PerspectiveCamera;
  yaw = Math.PI;
  pitch = 0.32;
  distance = 5.2;
  private targetDist = 5.2;
  focus = new THREE.Vector3();
  private trauma = 0;
  private shakeT = 0;
  lockTarget: THREE.Vector3 | null = null;
  sensitivity = 0.0024;
  groundAt: (x: number, z: number) => number = () => 0;
  maxDist = 8;
  fovBase = 55;
  private fovKick = 0;

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(this.fovBase, aspect, 0.1, 1200);
  }

  shake(amount: number) { this.trauma = Math.min(1, this.trauma + amount); }
  kickFov(v: number) { this.fovKick = Math.max(this.fovKick, v); }

  snapBehind(yawFacing: number) { this.yaw = yawFacing + Math.PI; }

  update(dt: number, input: Input | null, playerPos: THREE.Vector3, playerHeight = 1.5) {
    if (input) {
      this.yaw -= input.mouseDX * this.sensitivity;
      this.pitch = clamp(this.pitch + input.mouseDY * this.sensitivity, -0.25, 1.1);
      if (input.wheel) this.targetDist = clamp(this.targetDist + input.wheel * 0.6, 2.8, this.maxDist);
    }
    const desiredFocus = new THREE.Vector3(playerPos.x, playerPos.y + playerHeight, playerPos.z);
    if (this.lockTarget) {
      // frame both: rotate yaw to look from behind player toward target
      const dx = this.lockTarget.x - playerPos.x, dz = this.lockTarget.z - playerPos.z;
      const want = yawTo(dx, dz) + Math.PI;
      this.yaw = dampAngle(this.yaw, want, 6, dt);
      this.pitch = damp(this.pitch, 0.3, 4, dt);
      desiredFocus.lerp(new THREE.Vector3(this.lockTarget.x, this.lockTarget.y + 1.2, this.lockTarget.z), 0.22);
    }
    this.focus.x = damp(this.focus.x, desiredFocus.x, 14, dt);
    this.focus.y = damp(this.focus.y, desiredFocus.y, 10, dt);
    this.focus.z = damp(this.focus.z, desiredFocus.z, 14, dt);
    this.distance = damp(this.distance, this.targetDist, 6, dt);

    const cp = Math.cos(this.pitch);
    const off = new THREE.Vector3(Math.sin(this.yaw) * cp, Math.sin(this.pitch), Math.cos(this.yaw) * cp).multiplyScalar(this.distance);
    const pos = this.focus.clone().add(off);
    const g = this.groundAt(pos.x, pos.z) + 0.45;
    if (pos.y < g) pos.y = g;
    this.camera.position.copy(pos);
    this.camera.lookAt(this.focus);

    // shake
    this.trauma = Math.max(0, this.trauma - dt * 1.8);
    this.shakeT += dt * 40;
    const s = this.trauma * this.trauma;
    if (s > 0.0001) {
      this.camera.rotation.x += Math.sin(this.shakeT * 1.1) * 0.03 * s;
      this.camera.rotation.y += Math.sin(this.shakeT * 1.37 + 2) * 0.03 * s;
      this.camera.rotation.z += Math.sin(this.shakeT * 0.9 + 4) * 0.02 * s;
    }
    this.fovKick = damp(this.fovKick, 0, 5, dt);
    const fov = this.fovBase + this.fovKick;
    if (Math.abs(this.camera.fov - fov) > 0.01) { this.camera.fov = fov; this.camera.updateProjectionMatrix(); }
  }

  /** Camera-relative movement basis on XZ plane. */
  basis() {
    const fwd = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
    return { fwd, right };
  }
}
