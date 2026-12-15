# Game release engineering

AInvil's platform `release` report covers platform readiness. A game's distribution decision additionally uses the staged files, build receipt, security review, and player observations for the same candidate.

## Windows Unity build profiles

| Profile | Player | Scripting backend | Content |
| --- | --- | --- | --- |
| Development | Development build, optional script debugging | Project setting | Development scenes and local diagnostics |
| Validation | Development build, script debugging disabled | Project setting | Dedicated harness scenes and observable acceptance cases |
| Release | Non-development player, script debugging disabled | IL2CPP required | Explicit distributable scenes and dependencies |

Set Unity to Windows x64 and configure the Player scripting backend and managed stripping level in the project. Commit the relevant Build Profile or project settings, package lock, scene list, and engine version. Use a new output directory for each run. The build method uses the explicitly ordered scene list instead of inheriting whatever scenes happen to be active.

```json
{
  "profile": "Release",
  "outputDirectory": "E:/builds/MyGame/release-001",
  "executable": "MyGame.exe",
  "scenes": ["Assets/Scenes/Main.unity"],
  "allowDebugging": false
}
```

```powershell
& $unity -batchmode -quit -buildTarget StandaloneWindows64 -projectPath $project `
  -executeMethod Codex.UnityBridge.Editor.AInvilWindowsBuild.Run `
  -ainvilBuildRequest $request -logFile $log
```

The sibling `release-001.build.json` records Unity's build result, target, backend, flags, stripping level, and scene order. Keep it, the Editor log, and debug symbols in restricted build evidence storage. Build again from a clean checkout with the same source, toolchain, import settings and request, then compare the packaged inventories. A digest describes the observed output. It does not establish deterministic Unity, IL2CPP, signing, or Steam wrapping.

If a Unity 6 project supplies a saved Build Profile with platform overrides, select it at Editor startup using `-activeBuildProfile` in place of `-buildTarget`. Pass the AInvil request separately for the intended product stage and verify the active settings in the resulting receipt. [Unity command-line builds](https://docs.unity.com/en-us/engine/6000.6/manual/building-and-publishing/build-command-line)

The known AInvil input test components compile in the Editor and development players only. The Editor HTTP/RPC assembly is Editor-only. A non-development scene build fails when one of the known input helpers is serialized into the scene. Projects still need their own Assembly Definition constraints for debug consoles, test auth, cheats, test/admin commands, harness code, state-changing probes and embedded servers. Keep validation scenes and assets outside Release dependencies, including Resources, Addressables and any content catalog packaged separately.

## Audit the staged distribution

Create a clean, immutable staging directory containing only intended distributable files. Use the same staged bytes for the audit and the external player tests.

```powershell
node plugins/ainvil/cli/ainvil-cli.mjs release-security --package $staging
node plugins/ainvil/cli/ainvil-cli.mjs release-security --package $staging --file $evidenceRequest --evidence-root $evidenceRoot --source-digest $sourceDigest
```

The first command yields an inventory, SHA-256 package digest and unresolved evidence requirements. The second consumes a JSON object containing `record`. A blocked audit exits with code 1. The source digest must come from the trusted selected source snapshot. Store verification files outside the shipping directory. Each evidence reference is now an object containing `ref`, a slash-separated path within the evidence root, and `sha256`, the digest of the nonempty file. Migrate historical string references by resealing the original files. Its structural barriers cover the current Windows x64 Unity IL2CPP layout, debug symbols, prohibited staging files, symlinks and known validation helper markers in compiled assets. Marker alerts require investigation. Compressed or transformed code, arbitrary secrets or vulnerable dependencies require separate review.

Prepare the evidence request with these fields.

| Field | Evidence |
| --- | --- |
| `record.packageDigest` and `record.sourceDigest` | Audit digest and build source snapshot digest. A pipeline run additionally compares the source digest against its current source snapshot. |
| `record.build` | Unity build receipt fields plus an `evidence` reference to the package-bound build record and log. |
| `record.sourceReview` | Reviewer, both digests, ISO timestamps `reviewedAt` and `validUntil`, and `checks` entries for `credentials`, `network`, `input-and-files`, `dependencies`, `permissions`, `logs`, `authentication`, `developer-features`, `asset-licenses`. Each entry has `status: "Passed"` and an `evidence` reference. Attach findings using `findings: [{id, severity, evidence}]`. Include source and package findings still open after review. |
| `record.runtimeReview` | Reviewer, both digests, the same timestamps, and checks for `core-loop`, `input`, `ui`, `save`, `major-features`, with the same status and reference fields. Record observed expected/actual outcome, target environment and applicable requirements. Test the staged player via its normal controls. |
| `approvals` | User-authorized exceptions for open findings. Each object records `packageDigest`, `sourceDigest`, `findingDigest`, `approvedBy`, `authorizationRef`, `rationale`, `approvedAt` and `validUntil`. Copy the finding digest from the blocked audit. Store the actual user approval at the cited reference. |

Critical and High findings block by default. Medium and Low findings remain in the report. Missing evidence, unsafe staging entries, and failed release-profile checks are gate failures. A sealed file proves the observed bytes, while the reviewer still attests to the meaning and origin of its contents. Approval JSON submitted through CLI or automation cannot waive findings. Only a trusted in-process host that independently confirms the user authorization can supply `verifyUserApproval`. The authority must bind the exact finding, source and package, and the authorization file must still match its hash.

For a commercial standard pipeline declare `task.commercialRelease: true`, set `requireGameReleaseSecurity: true` on its Release stage, and provide `validationOptions.gameReleaseSecurity` with `packageRoot`, `evidenceRoot` and `record` when advancing. The gate uses the current project source digest. I2 can produce the execution evidence and rejects reserving a security-required Release stage. Perform commercial acceptance through the standard local Release workflow. At the final packaging handoff, rerun the standalone audit against an approved digest using `--expected-package-digest`. Submit those exact bytes. This read-only audit cannot stop a different process from replacing files after the handoff, so keep the staging output immutable or verify again at submission.

## Security and platform review

- Record severity against documented impact and preconditions. Keep secret values out of receipts. Review lockfiles against current advisories, confirm affected versions and production reachability, and record tooling and scan dates. Inventory process listeners under test conditions and verify expected account privileges. Examine auth and permission checks at the trust boundary, input validation at ingress, safe path containment, and log redaction.
- Use Unity stripping and IL2CPP as build choices. Test reflection, serialization, dynamically loaded content and native plugins after stripping. Measure size, loading, peak memory and the affected gameplay. IL2CPP and obfuscation increase reverse-engineering effort but cannot protect client-held secrets. Keep authoritative multiplayer state and authorization in trusted server code.
- Track provenance in AInvil's existing content plans and retain asset and third-party notices. Apply standard authenticated encryption only where a project's threat model merits it. Define key ownership, storage, rotation and offline behavior first. Keep signing/private keys out of shipped files. Plan for load-time and patch-size changes, and for offline players and modding.
- Steam integration remains an optional deployment step. Review SteamPipe depot contents and gameplay after Steam DRM wrapping if selected. Use Steam session tickets for multiplayer identity verification with the trusted server and test entitlement and offline behavior separately. The wrapper checks Steam ownership and starts Steam. Valve describes it as protection against casual copying. Keep Windows signing identity and signing operations in restricted release infrastructure. Verify the Authenticode signature on the delivered executable and treat wrapping and signing as binary changes requiring fresh acceptance evidence. [Steam DRM](https://partner.steamgames.com/doc/features/drm) [Steam authentication](https://partner.steamgames.com/doc/features/auth) [Windows SignTool](https://learn.microsoft.com/en-us/windows/win32/seccrypto/signtool)
- Unreal Shipping is a separate engine integration. Map Unreal Build Tool targets and cooking/packaging settings, include only eligible modules, archive symbols separately, and retest the cooked player. The current audit's Windows Unity pass rules do not certify Unreal. [Unreal packaging](https://dev.epicgames.com/documentation/unreal-engine/packaging-your-project?lang=en-US)

Unity's linker can remove managed and, with IL2CPP, engine code. Treat a stricter stripping level as a compatibility change. [Unity linker](https://docs.unity.com/en-us/engine/6000.6/manual/programming-environment/script-compilation/managed-code-stripping/unity-linker)
