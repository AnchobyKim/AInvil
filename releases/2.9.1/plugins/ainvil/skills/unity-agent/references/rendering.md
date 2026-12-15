# Unity Agent · Rendering

# Rendering and visual evidence

Match pipeline, renderer, camera projection, output resolution, exposure, color space and light state before an A/B judgment. Inspect material import channels and shader conventions before changing assets. Separate geometric gaps, shadows, baked data and view-dependent specular response with one controlled variable at a time. Never bake directional highlights into albedo as a substitute for a material response. Preserve the reference frame and test near, mid and moving views when appearance depends on scale or angle. For pixel output retain the logical grid, palette, final capture and [pixel contract](../../../docs/Production_QA_Contracts.md#pixel-rendering). A screenshot alone cannot establish frame pacing, collision or target-player comprehension.
