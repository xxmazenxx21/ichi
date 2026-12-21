// The studio the cups stand in, as a function of a direction: tall soft boxes at the sides, thin ones behind
// for the edges, and a large window behind and above, for what is wet or glossy and lies flat. The plastic, the
// ice, the chocolate and the drops all read this one, so their highlights agree. It is as sharp on a phone as on
// a desktop, whatever the size of the prefiltered environment map (light-cards.ts, for all the soft light).

export const STUDIO = /* glsl */ `
  float softBox(vec2 at, vec2 middle, vec2 halfSize, vec2 soft) {
    vec2 d = abs(at - middle);
    vec2 k = 1.0 - smoothstep(halfSize - soft, halfSize + soft, d);
    return k.x * k.y;
  }
  /** light from a direction in the world, z towards the visitor */
  float studio(vec3 r) {
    vec2 at = degrees(vec2(atan(r.x, r.z), asin(clamp(r.y, -1.0, 1.0))));
    float turn = abs(at.x);
    // the side boxes stand on the floor: the walls of a cup seen from above reflect their feet
    float fall = 0.55 + 0.45 * smoothstep(-70.0, 15.0, at.y);
    float light = 1.0 * softBox(at, vec2(-92.0, -8.0), vec2(15.0, 56.0), vec2(9.0, 16.0)) * fall;
    light += 0.34 * softBox(at, vec2(-124.0, -8.0), vec2(5.0, 54.0), vec2(4.0, 16.0)) * fall;
    light += 0.72 * softBox(at, vec2(112.0, -8.0), vec2(8.0, 56.0), vec2(6.0, 16.0)) * fall;
    light += 0.55 * softBox(vec2(turn, at.y), vec2(158.0, -4.0), vec2(5.0, 60.0), vec2(4.0, 14.0));
    // the window, in two panes
    light += 0.85 * softBox(vec2(turn, at.y), vec2(161.0, 44.0), vec2(15.0, 17.0), vec2(4.0, 6.0));
    light += 0.5 * smoothstep(62.0, 88.0, at.y);
    return light;
  }
`;

/** Schlick's mirror share for water and thin plastic; `facing` = 1 looking straight at it */
export const MIRROR = /* glsl */ `
  float mirror(float facing) { return 0.04 + 0.96 * pow(1.0 - clamp(facing, 0.0, 1.0), 5.0); }
`;
