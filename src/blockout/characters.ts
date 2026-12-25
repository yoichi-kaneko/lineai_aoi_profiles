import type { MeshBuilder } from "./mesh";
import type { Bird, BirdPose, CharacterItem, Humanoid, HumanoidPose } from "./schema";
import { type Vec3, add, directionOf, dot, length, normalize, scale, sub } from "./vec";

/** 手足の長さの比率を決めたときの身長（m）。これを基準に、人形の身長へ拡大・縮小する */
const REFERENCE_HEIGHT = 1.645;

type Placement = Pick<CharacterItem, "at" | "yaw" | "hands" | "seat" | "foot">;

const up = (y: number): Vec3 => [0, y, 0];

export function buildHumanoid(
  mesh: MeshBuilder,
  character: Humanoid,
  pose: HumanoidPose,
  { at, yaw, hands, seat, foot = 0 }: Placement,
): void {
  const { body, colors, hair } = character;
  const s = character.height / REFERENCE_HEIGHT;
  const forward = directionOf(yaw);
  /** 人形自身の右手側 */
  const right: Vec3 = [-forward[2], 0, forward[0]];

  let hipHeight = 0.84 * s;
  if (pose.type === "chair") hipHeight = (seat ?? pose.seat) + 0.09 * s;
  if (pose.type === "floor") hipHeight = body.torsoRadius;
  // かかとの上に腰を下ろす
  if (pose.type === "seiza") hipHeight = 0.19 * s;
  /** 立ったときの頭のてっぺんが、ちょうど身長の高さになるようにする */
  const headHeight = hipHeight + character.height - 0.84 * s - body.headRadius;
  const hip = add(at, up(hipHeight));
  const chest = add(hip, up(0.42 * s));
  const neck = add(chest, up(0.1 * s));
  const head = add(at, up(headHeight));

  mesh.limb(hip, chest, body.torsoRadius, colors.body);
  mesh.ball(head, body.headRadius, colors.body);
  mesh.tube(neck, head, 0.045 * s, 0.045 * s, colors.body, { caps: false });
  // 鼻。顔の向きを表す
  mesh.tube(
    add(head, scale(forward, body.headRadius * 0.8)),
    add(head, scale(forward, body.headRadius * 1.36)),
    0.035 * s,
    0.005 * s,
    colors.nose,
  );
  if (hair.type === "ponytail") {
    mesh.limb(
      add(head, add(scale(forward, -body.headRadius * 1.04), up(0.06 * s))),
      add(head, add(scale(forward, -body.headRadius * 1.92), up(-0.4 * s))),
      0.045 * s,
      hair.color,
    );
  }

  for (const [index, side] of [1, -1].entries()) {
    const hipJoint = add(hip, scale(right, side * 0.08 * s));
    let knee: Vec3;
    let ankle: Vec3;
    if (pose.type === "chair") {
      knee = add(hipJoint, scale(forward, 0.4 * s));
      ankle = add([knee[0], at[1] + foot + 0.05 * s, knee[2]], scale(forward, 0.03 * s));
    } else if (pose.type === "floor") {
      knee = add(hipJoint, add(scale(forward, 0.4 * s), up(0.25 * s)));
      ankle = add(add(at, scale(right, side * 0.08 * s)), add(scale(forward, 0.62 * s), up(0.05 * s)));
    } else if (pose.type === "seiza") {
      knee = add(hipJoint, add(scale(forward, 0.4 * s), up(-0.12 * s)));
      ankle = add(hipJoint, add(scale(forward, 0.02 * s), up(-0.14 * s)));
    } else {
      knee = add(hipJoint, up(-0.4 * s));
      ankle = add(hipJoint, up(-0.79 * s));
    }
    mesh.limb(hipJoint, knee, 0.07 * s, colors.body);
    mesh.limb(knee, ankle, 0.05 * s, colors.body);
    // 正座では足の甲を床につけ、つま先を後ろへ向ける
    const toe = scale(forward, (pose.type === "seiza" ? -0.14 : 0.14) * s);
    mesh.limb(ankle, add(ankle, toe), 0.04 * s, colors.shoe);

    const shoulder = add(chest, add(scale(right, (side * body.shoulderWidth) / 2), up(0.03 * s)));
    const hand =
      hands?.[index] ?? add(shoulder, add(scale(forward, 0.22 * s), up(-0.42 * s)));
    const elbow = elbowOf(shoulder, hand, scale(right, side), 0.27 * s);
    mesh.limb(shoulder, elbow, 0.042 * s, colors.body);
    mesh.limb(elbow, hand, 0.036 * s, colors.body);
    mesh.ball(hand, 0.05 * s, colors.hand);
  }
}

/**
 * 上腕と前腕がどちらも `armLength` になる位置へ、下と外側に向けて肘を曲げる。
 * 手がそれより遠いときは、肩と手の中点に置いて腕を伸ばしきる。
 */
export function elbowOf(shoulder: Vec3, hand: Vec3, outward: Vec3, armLength: number): Vec3 {
  const reach = sub(hand, shoulder);
  const bend = Math.sqrt(Math.max(0, armLength ** 2 - (length(reach) / 2) ** 2));
  // 肩と手を結ぶ線に垂直な成分だけを使う。斜めに曲げると、上腕と前腕の長さが変わる
  const axis = normalize(reach);
  const acrossArm = (v: Vec3): Vec3 => sub(v, scale(axis, dot(v, axis)));
  const preferred = acrossArm(normalize(add([0, -1, 0], scale(outward, 0.4))));
  // 腕がちょうど曲げたい向きに伸びているときは、真横へ曲げる
  const direction = normalize(length(preferred) > 1e-6 ? preferred : acrossArm(outward));
  return add(scale(add(shoulder, hand), 0.5), scale(direction, bend));
}

export function buildBird(
  mesh: MeshBuilder,
  { height: h, colors }: Bird,
  pose: BirdPose,
  { at, yaw }: Placement,
): void {
  const forward = directionOf(yaw);
  const right: Vec3 = [-forward[2], 0, forward[0]];
  const from = (base: Vec3, ahead: number, rise: number, aside = 0): Vec3 =>
    add(base, add(add(scale(forward, ahead * h), up(rise * h)), scale(right, aside * h)));

  const body = from(at, 0, 0.32);
  const head = from(at, 0.18, 0.78);
  mesh.ball(body, 0.32 * h, colors.body);
  mesh.ball(head, 0.22 * h, colors.body);
  // くちばし。顔の向きを表す
  mesh.tube(from(head, 0.18, 0), from(head, 0.42, -0.04), 0.07 * h, 0.01 * h, colors.beak);
  mesh.tube(from(body, -0.2, 0), from(body, -0.95, -0.12), 0.1 * h, 0.17 * h, colors.tail);
  for (const side of [1, -1]) {
    const shoulder = from(body, 0.08, 0.14, side * 0.24);
    const wingTip =
      pose.type === "fly"
        ? from(body, -0.15, 0.55, side * 1.15)
        : from(body, -0.4, -0.08, side * 0.32);
    mesh.tube(shoulder, wingTip, 0.14 * h, 0.05 * h, colors.wing);
  }
}
