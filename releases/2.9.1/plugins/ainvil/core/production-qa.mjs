import { draftGoldenContentCases, verifyDeterministicContent } from "./deterministic-content-qa.mjs";
import { exactBalance } from "./exact-balance.mjs";
import { assessPairedSamples } from "./paired-sample-assessment.mjs";
import { verifyFaceAsset } from "./face-asset-qa.mjs";
import { verifyPixelRendering } from "./pixel-rendering-qa.mjs";
import { verifyPlatformMatrix } from "./cross-platform-qa.mjs";
import { digest, identifier, object, requireThat, rows } from "./production-qa-shared.mjs";

const routes = new Map([
  ["rules-traces", ["Input", "skills/deterministic-content-qa/SKILL.md", "qa-content-verify", "rule-traces"]],
  ["draft-rule-goldens", ["Input", "skills/deterministic-content-qa/SKILL.md", "qa-content-draft", "golden-specs"]],
  ["exact-balance", ["GDD", "skills/gdd-agent/SKILL.md", "design-exact-balance", "transition-table"]],
  ["paired-balance-samples", ["GDD", "skills/gdd-agent/SKILL.md", "design-sample-assess", "paired-samples"]],
  ["face-mapping", ["Unity", "skills/face-asset-qa/SKILL.md", "qa-face-verify", "face-mesh"]],
  ["pixel-grid", ["Unity", "skills/unity-agent/SKILL.md", "qa-pixel-verify", "pixel-captures"]],
  ["platform-matrix", ["Input", "skills/input-agent/SKILL.md", "qa-platform-verify", "platform-observations"]],
  ["sample-design-model", ["GDD", "skills/gdd-agent/SKILL.md", "design-simulate", "design-model"]],
  ["ui-authoring", ["Unity", "skills/unity-agent/SKILL.md", "ui-design-resolve", "ui-spec"]],
  ["play-mode-input", ["Input", "skills/input-agent/SKILL.md", "goal-playtest", "goal-spec"]]
]);

export function routeProductionQa({ task } = {}) {
  object(task, "task");
  const route = routes.get(task.intent);
  if (!route) return { status: "UseCoreOwner", nextAction: { type: "RouteExistingWorkflow" } };
  const requirementIds = rows(task.requirementIds, "requirement IDs", 128, 1).map((id) => identifier(id, "requirement ID"));
  const acceptanceIds = rows(task.acceptanceIds, "acceptance IDs", 128, 1).map((id) => identifier(id, "acceptance ID"));
  const sourceVersion = identifier(task.sourceVersion, "source version");
  const evidence = rows(task.inputs ?? [], "inputs", 32);
  const [owner, skillRef, action, inputKind] = route;
  const inputs = evidence.filter((input) => input?.kind === inputKind && input.sourceVersion === sourceVersion)
    .map(({ ref }) => {
      requireThat(typeof ref === "string" && ref.trim().length > 0 && ref.length <= 2048, "Evidence requires a reference");
      return { kind: inputKind, ref, sourceVersion };
    });
  const packet = { owner, skillRef, action, requirementIds, acceptanceIds, sourceVersion, inputs };
  return { status: inputs.length ? "Ready" : "MissingInputs", packet: { ...packet, packetHash: digest(packet) },
    nextAction: inputs.length ? { type: "ReviewSelectedContract" } : { type: "CollectEvidence", inputKind },
    referenceRef: "docs/Production_QA_Contracts.md", permissionGranted: false, runtimeVerified: false };
}

export const productionQaActions = Object.freeze({
  "production-qa-route": routeProductionQa,
  "qa-content-verify": verifyDeterministicContent,
  "qa-content-draft": draftGoldenContentCases,
  "design-exact-balance": exactBalance,
  "design-sample-assess": assessPairedSamples,
  "qa-face-verify": verifyFaceAsset,
  "qa-pixel-verify": verifyPixelRendering,
  "qa-platform-verify": verifyPlatformMatrix
});

export function runProductionQa(action, parameters, scope = {}) {
  requireThat(Object.hasOwn(productionQaActions, action), "Unknown production QA action");
  object(parameters, "parameters");
  const result = productionQaActions[action](parameters);
  return { schemaVersion: "1.0.0", action, inputFingerprint: digest(parameters), ...scope, ...result,
    validationLevel: "Static Analysis", runtimeVerified: false };
}
