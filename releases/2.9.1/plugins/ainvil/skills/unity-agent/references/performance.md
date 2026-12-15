# Unity Agent · Performance

# Performance and resource claims

Fix hardware, build type, pipeline, quality, resolution, camera, route, focus and frame cap. Pair comparable runs; split startup from steady state, Editor from player, and CPU update, GPU execution and observed presentation intervals. Record sample count, median, tail latency, over-budget frames, allocations, memory high-water mark, draw submissions and scene complexity where measured. Compare before/after with equivalent visuals and behavior. Leave absent counters NotMeasured; do not infer stable presentation from a hidden render or attribute a spike without a discriminating trace.
