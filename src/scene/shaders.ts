/**
 * 所有 GLSL。行星表面、太陽、星雲都是程序產生的，沒有任何貼圖檔。
 * 效能原則：雜訊的疊加層數（octave）依畫面佔比決定；全螢幕的星雲只在啟動時烤一次。
 */

const NOISE = /* glsl */ `
float hash31(vec3 p){
  p = fract(p * 0.3183099 + vec3(0.1, 0.2, 0.3));
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
float vnoise(vec3 x){
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(hash31(i), hash31(i + vec3(1,0,0)), f.x),
        mix(hash31(i + vec3(0,1,0)), hash31(i + vec3(1,1,0)), f.x), f.y),
    mix(mix(hash31(i + vec3(0,0,1)), hash31(i + vec3(1,0,1)), f.x),
        mix(hash31(i + vec3(0,1,1)), hash31(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float fbm(vec3 p, int oct){
  float a = 0.5;
  float s = 0.0;
  for (int i = 0; i < 6; i++) {
    if (i >= oct) break;
    s += a * vnoise(p);
    p = p * 2.03 + vec3(1.7, 9.2, 3.1);
    a *= 0.5;
  }
  return s;
}
vec3 rotY(vec3 p, float a){
  float c = cos(a);
  float s = sin(a);
  return vec3(c * p.x + s * p.z, p.y, -s * p.x + c * p.z);
}
// 日落的顏色：大氣日間的散射色取補色。藍天配橘紅的黃昏，橘色的天空（火星）配藍色的黃昏
vec3 twilightTint(vec3 atmo){
  return pow(atmo.bgr, vec3(1.6));
}
vec3 toDisplay(vec3 c){
  // 高光處柔和壓縮，再轉成顯示用的 gamma
  c = c / (1.0 + max(c - 0.85, 0.0) * 0.9);
  return pow(clamp(c, 0.0, 1.0), vec3(0.4545));
}
`;

export const BODY_VERT = /* glsl */ `
varying vec3 vObj;
varying vec3 vN;
varying vec3 vW;
varying vec3 vAx;
varying vec3 vAy;
varying vec3 vAz;
void main(){
  vObj = position;
  // 物件座標的三個軸（世界座標下）：讓片段著色器能把世界方向（光線）換回物件座標
  vAx = normalize(modelMatrix[0].xyz);
  vAy = normalize(modelMatrix[1].xyz);
  vAz = normalize(modelMatrix[2].xyz);
  vN = normalize(mat3(modelMatrix) * normal);
  vec4 w = modelMatrix * vec4(position, 1.0);
  vW = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}
`;

/**
 * 地表與雲層的雜訊。
 * uType：0 岩石、1 氣態、2 海洋、3 冰
 */
const SURFACE = /* glsl */ `
uniform vec3 uA;
uniform vec3 uB;
uniform vec3 uC;
uniform float uType;
uniform float uSeed;
uniform int uOct;

// 各類行星雲的多寡；氣態行星沒有雲（它的上層風暴在 stormAt）
float cloudAmt(){
  return uType < 0.5 ? 0.3 : (uType < 1.5 ? 0.0 : (uType < 2.5 ? 1.0 : 0.4));
}
float cloudField(vec3 pp, float amt, int oct){
  vec3 cp = pp * 3.1 + uSeed * 1.7;
  float t = 0.52 + (1.0 - amt) * 0.16;
  return smoothstep(t, t + 0.26, fbm(cp, oct));
}
// 氣態行星上層的風暴；p 是已轉動過的位置，t 是雲帶的擾動（surfaceAt 算出來）
float stormAt(vec3 p, float t){
  vec3 q = p * 2.2 + uSeed;
  return smoothstep(0.58, 0.92, fbm(q * vec3(2.0, 6.0, 2.0) + t * 2.0, uOct));
}
float gasBandNoise(vec3 p){
  vec3 q = p * 2.2 + uSeed;
  return fbm(q * vec3(1.0, 0.35, 1.0) * 1.2, uOct);
}
// 地表的反照率；spec 是鏡面反射的遮罩；gasT 只有氣態行星會填
vec3 surfaceAt(vec3 p, out float spec, out float gasT){
  vec3 q = p * 2.2 + uSeed;
  vec3 alb;
  spec = 0.0;
  gasT = 0.0;
  if (uType < 0.5) {
    float n = fbm(q * 1.3, uOct);
    float m = fbm(q * 3.1 + n * 1.5, uOct);
    alb = mix(uA, uB, smoothstep(0.35, 0.7, n));
    alb = mix(alb, uC, smoothstep(0.5, 0.8, m) * 0.65);
    float ridge = abs(vnoise(q * 4.3) - 0.5) * 2.0;
    alb *= 0.74 + 0.26 * smoothstep(0.0, 0.35, ridge);
  } else if (uType < 1.5) {
    float t = gasBandNoise(p);
    gasT = t;
    float lat = p.y * 5.5 + (t - 0.5) * 2.4 + sin(p.y * 17.0 + uSeed) * 0.15;
    float band = sin(lat * 3.14159) * 0.5 + 0.5;
    alb = mix(uA, uB, band);
  } else if (uType < 2.5) {
    float n = fbm(q * 1.15, uOct);
    float land = smoothstep(0.5, 0.56, n + (fbm(q * 4.0, 3) - 0.5) * 0.18);
    vec3 ocean = mix(uA * 0.5, uA, smoothstep(0.3, 0.5, n));
    vec3 ground = mix(uB, uC, smoothstep(0.5, 0.8, fbm(q * 2.7 + 4.0, 3)));
    alb = mix(ocean, ground, land);
    float ice = smoothstep(0.72, 0.86, abs(p.y) + (n - 0.5) * 0.25);
    alb = mix(alb, vec3(0.9, 0.94, 0.98), ice);
    spec = (1.0 - land) * (1.0 - ice);
  } else {
    float n = fbm(q * 1.6, uOct);
    float crack = 1.0 - smoothstep(0.0, 0.07, abs(vnoise(q * 3.0) - 0.5));
    alb = mix(uA, uB, n);
    alb = mix(alb, uC, crack * 0.7);
    spec = 0.3;
  }
  return alb;
}
`;

/**
 * 行星表面。uAir 是大氣的厚度（0 = 沒有大氣，月亮用）：決定雲、日落色與邊緣的散射光有多明顯。
 */
export const PLANET_FRAG = /* glsl */ `
precision highp float;
uniform vec3 uAtmo;
uniform float uAir;
uniform float uSpin;
uniform float uTime;
uniform float uLightMix;
uniform float uDim;
uniform float uHover;
uniform vec3 uSunDir;
uniform vec3 uPhaseDir;
varying vec3 vObj;
varying vec3 vN;
varying vec3 vW;
varying vec3 vAx;
varying vec3 vAy;
varying vec3 vAz;
${NOISE}
${SURFACE}
void main(){
  vec3 N = normalize(vN);
  vec3 V = normalize(cameraPosition - vW);
  vec3 L = normalize(mix(uSunDir, uPhaseDir, uLightMix));
  vec3 p = rotY(normalize(vObj), uSpin);
  float cAmt = cloudAmt();
  vec3 alb;
  float spec;

  float gt;
  alb = surfaceAt(p, spec, gt);
  // 風暴在固定的雲帶上慢慢漂：和帶狀雲不同步，看得出上層大氣在流動
  if (uType > 0.5 && uType < 1.5) alb = mix(alb, uC, stormAt(rotY(p, uTime * 0.006), gt) * 0.55);

  float d = dot(N, L);
  vec3 tw = twilightTint(uAtmo);

  // 雲與雲的影子：雲在高處，影子落在朝太陽那一側的地面，太陽越斜偏得越遠
  float cloud = 0.0;
  if (cAmt > 0.0 && uAir > 0.0) {
    float k = min(uAir * 1.4, 1.0);
    vec3 lt = L - N * d;
    vec3 ld = vec3(dot(lt, vAx), dot(lt, vAy), dot(lt, vAz));
    vec3 ps = normalize(p + rotY(ld, uSpin) * 0.05);
    // 雲層自己慢慢轉，和地表的自轉不同步
    float cr = uTime * 0.012;
    cloud = cloudField(rotY(p, cr), cAmt, uOct) * k;
    float shade = cloudField(rotY(ps, cr), cAmt, max(uOct - 1, 2)) * k;
    float drop = 1.0 - 0.42 * shade;
    alb *= drop;
    spec *= drop;
  }

  // 晨昏線：不是硬邊，有一段薄暮
  float wrap = uAir * 0.12;
  float lit = smoothstep(mix(-0.16, -0.03, uLightMix) - wrap, mix(0.32, 0.2, uLightMix) + wrap, d);
  // 太陽接近地平線時光穿過更厚的大氣，被染成日落色
  float low = smoothstep(0.45, 0.0, d);
  vec3 sunCol = mix(vec3(1.0), tw * 1.25, low * uAir * 0.55);
  vec3 col = alb * sunCol * (lit * 1.1 + mix(0.055, 0.014, uLightMix));

  // 雲比地面高，晨昏線之外的雲還照得到太陽，邊緣染上日落色
  float litC = smoothstep(-0.24, 0.3, d);
  float twC = exp(-pow(d / 0.2, 2.0));
  vec3 cc = mix(vec3(1.0), tw * 1.2, twC * uAir * 0.85) * litC * 1.02 + vec3(0.02);
  col = mix(col, cc, cloud * 0.72);

  vec3 H = normalize(L + V);
  col += spec * pow(max(dot(N, H), 0.0), 56.0) * lit * vec3(1.0, 0.94, 0.84) * 0.9;

  // 大氣邊緣的散射光：白天一側是大氣本色，靠近晨昏線的那一段轉成日落色
  float ndv = max(dot(N, V), 0.0);
  float limb = pow(1.0 - ndv, 3.2) + pow(1.0 - ndv, 1.7) * 0.14 * smoothstep(-0.2, 0.4, d);
  float twb = exp(-pow((d - 0.04) / 0.3, 2.0));
  vec3 rimCol = mix(uAtmo, tw, twb * 0.8);
  float rimAmt = smoothstep(-0.35, 0.35, d) * 0.85 + twb * 0.2 + 0.035;
  col += rimCol * limb * rimAmt * (1.0 + uHover * 0.9) * uAir;

  col *= mix(1.0, 0.022, uDim);
  gl_FragColor = vec4(toDisplay(col), 1.0);
}
`;

/** 大氣外殼：畫球的背面，只有超出行星輪廓的那一圈會露出來 */
export const ATMO_FRAG = /* glsl */ `
precision highp float;
uniform vec3 uAtmo;
uniform float uAir;
uniform float uLightMix;
uniform float uDim;
uniform float uHover;
uniform vec3 uSunDir;
uniform vec3 uPhaseDir;
varying vec3 vN;
varying vec3 vW;
${NOISE}
void main(){
  vec3 N = normalize(vN);
  vec3 V = normalize(cameraPosition - vW);
  vec3 L = normalize(mix(uSunDir, uPhaseDir, uLightMix));
  float d = dot(N, L);
  float h = smoothstep(0.0, 0.5, -dot(N, V));   // 1 貼著行星、0 是大氣的最外緣
  float fall = pow(h, 3.0);
  float sun = smoothstep(-0.45, 0.55, d);
  float twi = exp(-pow((d - 0.02) / 0.26, 2.0));
  vec3 tw = twilightTint(uAtmo);
  // 日間是大氣本色，晨昏線附近轉成日落色；越往外越飽和，像大氣越稀、顏色越深
  vec3 c = mix(uAtmo * mix(0.8, 1.15, sun), tw, twi * 0.55);
  c = mix(c, c * c * 1.6, (1.0 - h) * 0.6);
  float a = fall * (sun * 0.9 + twi * 0.3 + 0.03) * (0.55 + uHover * 0.5) * mix(1.0, 0.08, uDim) * uAir;
  gl_FragColor = vec4(c * a, a);
}
`;

export const SUN_FRAG = /* glsl */ `
precision highp float;
uniform float uTime;
uniform float uGain;
uniform vec3 uTint;
varying vec3 vObj;
varying vec3 vN;
varying vec3 vW;
${NOISE}
void main(){
  vec3 N = normalize(vN);
  vec3 V = normalize(cameraPosition - vW);
  vec3 p = normalize(vObj) * 2.4;
  float warp = fbm(p * 1.7 - uTime * 0.02, 3);
  float n = fbm(p + vec3(0.0, uTime * 0.03, 0.0) + warp * 0.9, 4);
  float cells = vnoise(p * 7.0 + uTime * 0.05);
  float heat = n * 0.75 + cells * 0.25;
  float mu = max(dot(N, V), 0.0);
  float limb = 0.5 + 0.5 * pow(mu, 0.45);
  vec3 c = mix(vec3(1.0, 0.4, 0.07), vec3(1.0, 0.8, 0.42), smoothstep(0.3, 0.7, heat));
  c = mix(c, vec3(1.0, 0.97, 0.9), smoothstep(0.62, 0.9, heat));
  c *= limb * 1.3 * uGain * uTint;
  gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
}
`;

export const BILLBOARD_VERT = /* glsl */ `
varying vec2 vUv;
void main(){
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

/**
 * 日冕，以及環繞太陽的計時弧。
 * 計時弧畫在這裡而不是另開一個物件：同一張面片、同一次繪製。
 */
export const CORONA_FRAG = /* glsl */ `
precision highp float;
uniform float uTime;
uniform float uGain;
uniform vec3 uTint;
uniform float uR0;
uniform float uArc;
uniform float uProgress;
uniform vec3 uArcColor;
varying vec2 vUv;
void main(){
  vec2 c = vUv * 2.0 - 1.0;
  float r = length(c);
  float x = max(r - uR0, 0.0);
  float g = exp(-x * 9.0) * 0.85 + exp(-x * 3.2) * 0.2 + exp(-x * 1.3) * 0.05;
  float a = atan(c.y, c.x);
  float rays = 0.5 + 0.5 * sin(a * 9.0 + uTime * 0.05 + sin(a * 4.0 - uTime * 0.03) * 2.0);
  rays = mix(1.0, rays, smoothstep(uR0, uR0 + 0.45, r) * 0.32);
  float fade = smoothstep(1.0, 0.5, r);
  vec3 col = vec3(1.0, 0.7, 0.36) * uTint * g * rays * fade * uGain;

  // 計時弧：從正上方順時針走
  float R1 = uR0 * 1.62;
  float w = 0.0045;
  float ring = smoothstep(w * 2.2, w * 0.4, abs(r - R1));
  float t = fract(atan(c.x, c.y) / 6.2831853);
  float on = step(t, uProgress);
  float tick = smoothstep(0.022, 0.0, abs(fract(t * 60.0) - 0.5) - 0.46);
  float tickBand = smoothstep(0.016, 0.006, abs(r - (R1 + 0.022)));
  vec3 arc = uArcColor * (ring * mix(0.14, 1.0, on) + tick * tickBand * 0.22);
  col += arc * uArc;

  float alpha = clamp(max(col.r, max(col.g, col.b)), 0.0, 1.0);
  gl_FragColor = vec4(col, alpha);
}
`;

export const RING_VERT = /* glsl */ `
varying vec2 vLocal;
varying vec3 vW;
void main(){
  vLocal = position.xy;
  vec4 w = modelMatrix * vec4(position, 1.0);
  vW = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}
`;

/** 行星環：做完幾顆番茄就有幾道。行星落在環上的影子是解析算出來的，不用陰影貼圖 */
export const RING_FRAG = /* glsl */ `
precision highp float;
uniform vec3 uColor;
uniform float uBands;
uniform float uInner;
uniform float uBandW;
uniform float uGap;
uniform vec3 uCenter;
uniform float uPlanetR;
uniform float uLightMix;
uniform float uDim;
uniform vec3 uSunDir;
uniform vec3 uPhaseDir;
varying vec2 vLocal;
varying vec3 vW;
void main(){
  float r = length(vLocal);
  float k = (r - uInner) / (uBandW + uGap);
  float idx = floor(k);
  if (k < 0.0 || idx >= uBands) discard;
  float f = fract(k) * (uBandW + uGap);
  float aa = fwidth(r) * 1.5;
  float band = smoothstep(0.0, aa, f) * smoothstep(uBandW, uBandW - aa, f);
  if (band < 0.01) discard;

  vec3 L = normalize(mix(uSunDir, uPhaseDir, uLightMix));
  vec3 rel = vW - uCenter;
  float along = dot(rel, L);
  float miss = length(rel - along * L);
  float shadow = along < 0.0 ? smoothstep(uPlanetR * 0.92, uPlanetR * 1.04, miss) : 1.0;

  float grain = 0.84 + 0.16 * sin(r * 70.0);
  vec3 col = uColor * grain * (0.16 + 0.84 * shadow);
  float a = band * 0.86 * mix(1.0, 0.1, uDim);
  gl_FragColor = vec4(pow(col, vec3(0.4545)) * a, a);
}
`;

/**
 * 專注時繞著行星的月亮軌道，畫成一只細琉璃鐲子：一圈是一顆番茄。
 * 幾何是一個圓環體（torus）。管子的粗細在頂點 shader 裡重設，
 * 所以不管軌道半徑多大，鐲子在畫面上都是一樣細。
 */
export const BANGLE_VERT = /* glsl */ `
uniform float uTube;
varying vec3 vN;
varying vec3 vW;
varying vec2 vXY;
void main(){
  // 管子的中心線在半徑 1 的圓上；把頂點相對中心線的偏移縮放成想要的粗細
  vec3 c = vec3(normalize(position.xy), 0.0);
  vec3 p = c + (position - c) * (uTube / 0.01);
  vXY = position.xy;
  vN = normalize(mat3(modelMatrix) * normal);
  vec4 w = modelMatrix * vec4(p, 1.0);
  vW = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}
`;

/**
 * 琉璃的本體。玻璃幾乎是透明的：正對視線的地方只留一點點顏色，
 * 看得到的是邊緣的反光（Fresnel）與一道很小的高光。
 * 走過的部分帶一點暖色、管心有一絲光；還沒走的是極淡的冷色。每分鐘留一道細縫。
 */
export const BANGLE_FRAG = /* glsl */ `
precision highp float;
uniform float uProgress;
uniform float uTicks;
uniform float uStart;
uniform float uDir;
uniform float uAlpha;
uniform float uMoonGap;
uniform vec3 uLightDir;
varying vec3 vN;
varying vec3 vW;
varying vec2 vXY;
void main(){
  vec3 N = normalize(vN);
  vec3 V = normalize(cameraPosition - vW);
  float ndv = abs(dot(N, V));
  float fres = pow(1.0 - ndv, 1.6);
  float t = fract(uDir * (atan(vXY.y, vXY.x) - uStart) / 6.2831853);
  float done = 1.0;
  // 只畫走過的弧，由月亮往身後漸淡（像彗星的尾巴）；沒走的路不畫
  float behind = uProgress - t;
  float vis = step(0.0, behind) * (0.07 + 0.93 * exp(-max(behind, 0.0) * 6.0));
  // 離月亮多遠（弧度）；太近的地方不畫，軌道不穿過月亮
  float dm = abs(t - uProgress);
  dm = min(dm, 1.0 - dm) * 6.2831853;
  float clearMoon = smoothstep(uMoonGap, uMoonGap * 1.3, dm);

  vec3 tint = mix(vec3(0.78, 0.9, 1.0), vec3(1.0, 0.8, 0.5), done);
  float spec = pow(max(dot(N, normalize(normalize(uLightDir) + V)), 0.0), 90.0);
  float core = pow(ndv, 5.0) * done;
  float a = (mix(0.035, 0.15, done) + fres * mix(0.3, 0.5, done) + core * 0.28) + spec * 0.8;
  vec3 col = tint * (0.9 + fres * 0.5 + core * 0.8) + vec3(spec);
  a = clamp(a, 0.0, 1.0) * uAlpha * clearMoon * vis;
  gl_FragColor = vec4(col * a, a);
}
`;

/** 細線：只有月亮身後走過的那一段，越遠越淡 */
export const MOON_ORBIT_FRAG = /* glsl */ `
precision highp float;
uniform float uProgress;
uniform float uTicks;
uniform float uStart;
uniform float uDir;
uniform vec3 uColor;
uniform float uAlpha;
uniform float uMoonGap;
varying vec2 vLocal;
void main(){
  float r = length(vLocal);
  float aa = fwidth(r);
  float t = fract(uDir * (atan(vLocal.y, vLocal.x) - uStart) / 6.2831853);
  float done = 1.0;
  // 只畫走過的弧，由月亮往身後漸淡（像彗星的尾巴）；沒走的路不畫
  float behind = uProgress - t;
  float vis = step(0.0, behind) * (0.07 + 0.93 * exp(-max(behind, 0.0) * 6.0));
  // 離月亮多遠（弧度）；太近的地方不畫，軌道不穿過月亮
  float dm = abs(t - uProgress);
  dm = min(dm, 1.0 - dm) * 6.2831853;
  float clearMoon = smoothstep(uMoonGap, uMoonGap * 1.3, dm);
  float w = 1.1;
  float line = 1.0 - smoothstep(aa * w, aa * (w + 1.0), abs(r - 1.0));
  float a = line * vis * uAlpha * clearMoon;
  if (a < 0.004) discard;
  gl_FragColor = vec4(uColor * a, a);
}
`;

/** 鐲子外面那層淡淡的光暈：一個比較粗的圓環體，中心線最亮、往外淡出，用加色疊上去 */
export const BANGLE_GLOW_FRAG = /* glsl */ `
precision highp float;
uniform float uProgress;
uniform float uStart;
uniform float uDir;
uniform float uAlpha;
uniform float uGlow;
uniform float uMoonGap;
varying vec3 vN;
varying vec3 vW;
varying vec2 vXY;
void main(){
  vec3 N = normalize(vN);
  vec3 V = normalize(cameraPosition - vW);
  float core = pow(abs(dot(N, V)), 3.0);
  float t = fract(uDir * (atan(vXY.y, vXY.x) - uStart) / 6.2831853);
  float done = 1.0;
  // 只畫走過的弧，由月亮往身後漸淡（像彗星的尾巴）；沒走的路不畫
  float behind = uProgress - t;
  float vis = step(0.0, behind) * (0.07 + 0.93 * exp(-max(behind, 0.0) * 6.0));
  // 離月亮多遠（弧度）；太近的地方不畫，軌道不穿過月亮
  float dm = abs(t - uProgress);
  dm = min(dm, 1.0 - dm) * 6.2831853;
  float clearMoon = smoothstep(uMoonGap, uMoonGap * 1.3, dm);
  vec3 c = mix(vec3(0.5, 0.66, 0.95) * 0.07, vec3(1.0, 0.7, 0.38) * 0.2, done);
  gl_FragColor = vec4(c * core * uAlpha * uGlow * clearMoon * vis, 1.0);
}
`;

/** 軌道線：行星後方拖著一段亮尾；游標靠近時被重力拉彎 */
export const ORBIT_VERT = /* glsl */ `
attribute float aAngle;
uniform float uRadius;
uniform vec2 uCursor;
uniform float uPull;
varying float vAngle;
void main(){
  vAngle = aAngle;
  vec3 p = vec3(cos(aAngle), 0.0, sin(aAngle)) * uRadius;
  vec2 d = uCursor - p.xz;
  float w = uPull * exp(-dot(d, d) / 2.6);
  p.xz += d * w;
  p.y -= w * 0.9;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}
`;

export const ORBIT_FRAG = /* glsl */ `
precision highp float;
uniform vec3 uColor;
uniform float uPlanetAngle;
uniform float uBase;
uniform float uDash;
uniform float uDim;
uniform float uFade;
varying float vAngle;
void main(){
  float behind = mod(uPlanetAngle - vAngle, 6.2831853);
  float trail = exp(-behind * 1.5);
  // 還沒動過的待辦是虛線，做過至少一顆的是實線
  float dash = mix(1.0, step(0.5, fract(vAngle * 28.0)), uDash);
  float a = (uBase + trail * 0.6) * dash * mix(1.0, 0.1, uDim) * uFade;
  vec3 col = mix(vec3(0.62, 0.68, 0.8), uColor, 0.35 + trail * 0.65);
  gl_FragColor = vec4(col * a, a);
}
`;

export const STARS_VERT = /* glsl */ `
attribute float aSize;
attribute vec3 aColor;
attribute float aPhase;
uniform float uPx;
uniform float uTime;
uniform float uTwinkle;
varying vec3 vC;
void main(){
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  float ph = fract(abs(aPhase));
  float tw = 1.0 + uTwinkle * 0.3 * sin(uTime * (0.6 + ph * 1.7) + ph * 40.0);
  // aPhase 大於 1 的是星座的星：aPhase-1 是它出生的時刻，出生時從大縮到定位
  float born = aPhase > 1.0 ? clamp((uTime - (aPhase - 1.0)) / 1.2, 0.0, 1.0) : 1.0;
  float pop = 1.0 + (1.0 - born) * (1.0 - born) * 3.0;
  gl_PointSize = aSize * uPx * tw * pop;
  vC = aColor * (aPhase > 1.0 ? born : 1.0);
}
`;

export const STARS_FRAG = /* glsl */ `
precision highp float;
varying vec3 vC;
void main(){
  vec2 d = gl_PointCoord - 0.5;
  float r = length(d) * 2.0;
  float a = smoothstep(1.0, 0.0, r);
  a = a * (0.55 + 2.2 * smoothstep(0.5, 0.0, r));
  gl_FragColor = vec4(vC * a, a);
}
`;

/** 星雲與銀河：只在啟動時畫進一張立方體貼圖，之後每幀只是取樣 */
export const SKY_FRAG = /* glsl */ `
precision highp float;
varying vec3 vObj;
${NOISE}
void main(){
  vec3 d = normalize(vObj);
  vec3 gn = normalize(vec3(0.45, 0.74, -0.5));
  float off = dot(d, gn);
  float band = exp(-off * off * 11.0);
  float dust = fbm(d * 2.2 + 2.0, 4);
  float lanes = fbm(d * 4.2 + 7.0, 4);
  float mw = band * (0.25 + 0.75 * dust) * smoothstep(0.3, 0.75, lanes + 0.2 * band);
  vec3 base = mix(vec3(0.0035, 0.005, 0.012), vec3(0.006, 0.009, 0.022), d.y * 0.5 + 0.5);
  vec3 col = base;
  col += mw * vec3(0.042, 0.05, 0.085);
  col += band * dust * dust * vec3(0.03, 0.017, 0.012);
  float cloud = smoothstep(0.5, 0.9, fbm(d * 1.5 + 11.0, 4));
  col += cloud * vec3(0.004, 0.012, 0.024);
  float ember = smoothstep(0.58, 0.92, fbm(d * 1.2 + 31.0, 4)) * (1.0 - band);
  col += ember * vec3(0.016, 0.005, 0.011);
  col += (hash31(d * 913.0) - 0.5) / 255.0 * 0.9;
  gl_FragColor = vec4(pow(max(col, 0.0), vec3(0.4545)), 1.0);
}
`;

/** 把烤好的星雲貼到跟著鏡頭走的天球上 */
export const SKYBOX_FRAG = /* glsl */ `
precision highp float;
uniform samplerCube uSky;
uniform float uGain;
varying vec3 vObj;
void main(){
  gl_FragColor = vec4(textureCube(uSky, normalize(vObj)).rgb * uGain, 1.0);
}
`;

/** 刻度盤、今日紀錄的弧、星座連線：單色、可調透明度 */
export const FLAT_VERT = /* glsl */ `
attribute float aBirth;
uniform float uTime;
varying float vBorn;
void main(){
  vBorn = aBirth > 0.0 ? clamp((uTime - aBirth - 0.9) / 1.0, 0.0, 1.0) : 1.0;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

export const FLAT_FRAG = /* glsl */ `
precision highp float;
uniform vec3 uColor;
uniform float uAlpha;
varying float vBorn;
void main(){
  float a = uAlpha * vBorn;
  gl_FragColor = vec4(uColor * a, a);
}
`;
