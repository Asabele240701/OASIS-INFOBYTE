import { Matrix4, Vector3, type Object3D } from "three";

const _f = new Vector3();
const _x = new Vector3();
const _y = new Vector3();
const _up = new Vector3(0, 1, 0);
const _fx = new Vector3();
const _x2 = new Vector3();
const _y2 = new Vector3();
const _m = new Matrix4();

export function writeForward(yaw: number, pitch: number, out: Vector3) {
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  out.set(-Math.sin(yaw) * cp, sp, -Math.cos(yaw) * cp);
  if (out.lengthSq() < 1e-8) out.set(0, 0, -1);
  else out.normalize();
  return out;
}

/** Mesh +Z aims along forward. Positive roll drops the wing on the player's left. */
export function applyPose(obj: Object3D, yaw: number, pitch: number, roll: number) {
  writeForward(yaw, pitch, _f);
  _x.crossVectors(_up, _f);
  if (_x.lengthSq() < 1e-8) _x.set(1, 0, 0);
  else _x.normalize();
  _y.crossVectors(_f, _x).normalize();

  const ang = -roll;
  const c = Math.cos(ang);
  const s = Math.sin(ang);
  _fx.crossVectors(_f, _x);
  _x2.copy(_x).multiplyScalar(c).addScaledVector(_fx, s);
  _fx.crossVectors(_f, _y);
  _y2.copy(_y).multiplyScalar(c).addScaledVector(_fx, s);
  _m.makeBasis(_x2, _y2, _f);
  obj.quaternion.setFromRotationMatrix(_m);
}
