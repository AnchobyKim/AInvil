---
name: face-asset-qa
description: Validate convex 3D assets whose physical faces map to stable logical IDs and settlement poses, including repeated display values and mesh reimport compatibility. Use when an asset's orientation determines its result.
---

# Face-based asset QA

Unity owns import and physics evidence. Obtain the project's face IDs, read/support convention, mesh units and coordinate basis. Export the mesh and face definitions from Blender or the authoring pipeline in a common local basis. Read the [face asset contract](../../docs/Production_QA_Contracts.md#face-assets) and apply `qa-face-verify`. Record the resulting Face Pose Manifest and compare it with the last approved mapping before replacing a mesh.

After Unity import, repeat the check on data converted back to the same canonical basis. Capture readback of mesh, collider and material bindings. Request seeded target-face trials and capture orientation, displayed marking and reported ID at multiple post-settle frames. Keep displayed values independent of identity and preserve the target before the trial.

Report exact invalid faces and evidence gaps. Unity runtime evidence is required for natural motion, actual support, collider behavior and post-settle stability. Use the regular content workflow for a general mesh import, and Input for player-visible results and device behavior.
