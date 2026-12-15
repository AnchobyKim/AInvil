# Unity Agent · Bridge

## Unity Bridge Flow

When Unity Bridge tools are available:

1. Check status, active scene, compilation, play mode, and selection.
2. Inspect hierarchy or GameObject state before modifying.
3. Compare against Scene Blueprint, Component Contract, Prefab Contract, and Registry.
4. Check component schemas before setting unfamiliar fields.
5. Find assets before assigning references.
6. Use batch operations for related edits that should share one Undo group.
7. Use dry runs before risky changes.
8. Check compile status and console errors after changes.

Unity work does not end at object creation. After implementation, classify the highest validation level actually achieved: `Not Checked`, `Static Analysis`, `Unity Inspection`, `Compile Verified`, `Play Mode Verified`, `Runtime Tested`, or `User Confirmed`.
