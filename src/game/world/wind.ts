import * as THREE from 'three'

/** Shared clock for every swaying thing (trees, reeds, grass). The world advances it each frame. */
export const windTime = { value: 0 }

/**
 * Make an instanced material sway in the wind. The vertex is bent in proportion to its height
 * above the instance origin, so roots stay planted and crowns move. No extra draw calls.
 */
export function makeSway<T extends THREE.Material>(material: T, amount: number, speed = 1.2, heightPower = 1.4): T {
  material.onBeforeCompile = shader => {
    shader.uniforms.uWindTime = windTime
    shader.uniforms.uSway = { value: amount }
    shader.uniforms.uSwaySpeed = { value: speed }
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uWindTime;\nuniform float uSway;\nuniform float uSwaySpeed;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        #ifdef USE_INSTANCING
          vec3 iPos = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
        #else
          vec3 iPos = vec3(0.0);
        #endif
        float swayH = pow(max(position.y, 0.0), ${heightPower.toFixed(2)});
        float swayPhase = uWindTime * uSwaySpeed + iPos.x * 0.21 + iPos.z * 0.17;
        transformed.x += (sin(swayPhase) + 0.45 * sin(swayPhase * 2.3 + 1.7)) * uSway * swayH;
        transformed.z += cos(swayPhase * 0.83 + 0.6) * uSway * 0.7 * swayH;`,
      )
  }
  material.customProgramCacheKey = () => `sway-${amount}-${speed}-${heightPower}`
  return material
}
