import { finite, index, integer, requireThat, rows } from "./production-qa-shared.mjs";

export function assessPairedSamples({ pairs, valueBounds, confidence = 0.95, targetHalfWidth, checkpoints = [] } = {}) {
  const [minimum, maximum] = rows(valueBounds, "value bounds", 2, 2).map((value) => finite(value, "value bound", -1e9, 1e9));
  requireThat(maximum > minimum, "Sample values need ascending bounds");
  finite(confidence, "confidence", 0.5, 0.999999);
  if (targetHalfWidth !== undefined) finite(targetHalfWidth, "target half width", Number.EPSILON);
  const samples = [...index(rows(pairs, "paired samples", 25000, 2), "pair").values()];
  const checkpointsSet = new Set(rows(checkpoints, "checkpoints", 32).map((size) =>
    integer(size, "checkpoint size", 2, samples.length)));
  checkpointsSet.add(samples.length);
  const range = maximum - minimum;
  // Bonferroni over the requested fixed looks, using the paired difference range [-range, range].
  const alpha = (1 - confidence) / checkpointsSet.size;
  const estimates = [];
  let total = 0;
  for (const [i, pair] of samples.entries()) {
    const before = finite(pair.baseline, "baseline value", minimum, maximum);
    const after = finite(pair.candidate, "candidate value", minimum, maximum);
    total += after - before;
    const count = i + 1;
    if (checkpointsSet.has(count)) {
      const estimate = total / count;
      const halfWidth = 2*range * Math.sqrt(Math.log(2/alpha) / (2*count));
      estimates.push({ count, meanDifference: estimate, halfWidth,
        interval: [Math.max(-range, estimate - halfWidth), Math.min(range, estimate + halfWidth)] });
    }
  }
  return { method: "paired-sample-hoeffding", confidence, estimates,
    ...(targetHalfWidth !== undefined && { targetHalfWidth, targetMet: estimates.at(-1).halfWidth <= targetHalfWidth }),
    limitation: "Requires independent pairs drawn under a predeclared sampling design, paired by trial/seed and a common metric bound. An interval estimates a mean difference under that design." };
}
