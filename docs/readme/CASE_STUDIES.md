# AInvil case studies

[Back to README](../../README.md) · [한국어](CASE_STUDIES.ko.md)

These are development case studies, not the results of a new 2.9.1 test. The published [first-run example](FIRST_RUN.md#try-strategy-search-without-unity) is a separate reproducible test of the released strategy tool.

## Night Shift: make a refused action look refused

**Request.** Improve the readability of a Unity factory game without changing its rules. The player balances power and heat while operating three machines to meet shipment targets.

**Observation and change.** With five units of power available and six required, the original visual path showed active fire in the furnace even though execution was refused. The revised path stopped the blocked machines' active effects and retained red selection indicators. The model proposed and refined the change after seeing rendered output; an authorized Windows host ran the build and captures.

| Original visual path (V0) | Revised path (V2R) |
|---|---|
| ![Refused power action with a bright operating furnace](showcase/night-shift-v0.jpg) | ![Same shortage state with idle machinery and red selection indicators](showcase/night-shift-v2r.jpg) |

**Verification.** These are two actual Windows player renders in the same scripted shortage state inside one comparison build. V0 reuses the original drawing path; it is not a capture from a second executable, and the pair is not a recording of manual input. Across 9 states and 3 variants, the rendering trial retained 27 matched captures; 48 rule outcomes matched across the two game DLLs. A later, separate RC1 retest used Windows software keyboard/mouse input on the unchanged V2R player and observed a loss, same-seed retry, three shifts completed, victory and a fresh start. This was not universal AInvil virtual input or a user study. The released default plugin did not autonomously build this game.

## Night Shift: is the forecast worth showing?

**Request.** Test whether knowing future power and rush orders adds strategic value, rather than just making the game easier to win.

**Method.** The development analysis used the game's rule model and independently checked the results. Current and past events were visible in all comparisons. Only future power and rush timing were varied; the policy prioritized completing the three shifts, then shipments. Upgrade offers were decided before seeing the next shift forecast. The calculation assumes the enumerated supply orders, rush positions and offers are equiprobable within their defined sets.

| Player information | Probability of clearing all shifts | Expected shipments |
|---|---:|---:|
| No future forecast | 719/720 | 95.07 |
| Future power and rush forecast | 1 | 98.88 |

**What changed in the assessment.** The forecast added about 0.14 percentage points of clearance but about 3.81 shipments of expected output. That suggests testing whether forecasts improve score-seeking decisions before raising the base targets. In another experiment, adapted routes were independently checked across 2,640 conditions; that count is not the denominator of the table. Neither calculation measures player win rates or enjoyment. This is historical analysis, not a benchmark of model performance.

## K-17: make an industrial meter readable in two renderers

**Request.** Make an original portable electrical meter that reads at gameplay distance. Build and render in Blender, then check the exported model in Unity.

| Final Blender render | Unity Studio close-up |
|---|---|
| ![Blender render of the K-17 industrial meter](showcase/k17-blender.jpg) | ![Unity Studio close-up of the imported K-17 showing the dial, housing and probe materials](showcase/k17-unity-close.jpg) |

The K-17 is an original fictional game prop. The dial text is part of the render; no affiliation with or endorsement by the similarly named instrument maker is implied.

The close-up shows how the materials and markings read in Unity.

<details>
<summary>Distant Unity Studio view (in-frame scale)</summary>

![K-17 at a distance in the Unity Studio scene](showcase/k17-unity.jpg)

The image shows the prop’s size in frame. It does not identify the active LOD; the stationary test record below does.

</details>

**Observation and change.** A Unity preview exposed weak dial separation under the presentation lighting. A separate Studio scene adjusted the lighting and backdrop, leaving the game-test scene distinct. The Blender and Unity captures use different cameras and lighting. They are not a before/after comparison.

**Verification.** Unity import inspection matched the two meshes at 11,486 and 2,446 triangles (about 78.7% fewer in LOD1). Static test positions selected LOD0 at 0.496 m and 0.700 m and LOD1 at 1.621 m in that fixture. The body collider was checked; the separate probe was not certified as collidable. This does not measure FPS, transitions in motion, or global performance. The model was made with external Blender tooling and rendered in an isolated Unity project, not with a Blender runtime bundled in AInvil.

## Earlier public example

The [Dungeon Recovery case study](../ainvil/CASE_STUDY_DUNGEON_RECOVERY.md) remains available. Its images show different generated layouts, not a before/after pair.
