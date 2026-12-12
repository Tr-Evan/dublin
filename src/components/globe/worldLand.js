/**
 * Terres émergées (Natural Earth 1:110m, ~55 Ko) partagées par le globe 3D et la carte 2D de secours.
 * Chargées à la demande : ce module n'entre jamais dans le bundle initial.
 */
let landPromise = null;

export function loadWorldLand() {
  landPromise ??= Promise.all([import("world-atlas/land-110m.json"), import("topojson-client")])
    .then(([atlasModule, topojson]) => {
      const topology = atlasModule.default ?? atlasModule;
      return topojson.feature(topology, topology.objects.land);
    })
    .catch((error) => {
      landPromise = null;
      throw error;
    });
  return landPromise;
}

/** WebGL est-il réellement disponible (et pas seulement déclaré) ? */
export function supportsWebGL() {
  try {
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("webgl2") || canvas.getContext("webgl");
    const supported = Boolean(context);
    context?.getExtension("WEBGL_lose_context")?.loseContext();
    return supported;
  } catch {
    return false;
  }
}

/** Palette chaleureuse commune (3D et 2D). */
export const GLOBE_PALETTE = {
  ocean: "#bccdd8",
  oceanDeep: "#a9bfcd",
  oceanLight: "#cfdce3",
  sand: "#efe5d1",
  sandDark: "#e2d2b4",
  sage: "#c2cfb1",
  sageDark: "#a4b896",
  snow: "#f7f3ec",
  cliff: "#cbb994",
  stroke: "#c9b48f",
};
