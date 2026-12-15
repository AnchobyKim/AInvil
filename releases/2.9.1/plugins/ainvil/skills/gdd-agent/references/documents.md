# GDD Agent · Documents

## Document Responsibilities

- **GDD**: player experience, production intent, design pillars, core loop, game states, systems, UI/UX flow, data/content intent, prototype/production distinction, NFRs, feature readiness.
- **System Design**: convert GDD intent into systems, responsibilities, interactions, gameplay rules, data ownership, event flows, and state flows.
- **Technical Design**: convert GDD and System Design into implementation architecture, data models, Unity mapping, contracts, tasks, NFRs, and acceptance criteria.
- **Feature Spec**: define one feature through requirements, rules, data, Unity mapping, UI/feedback, input, prototype behavior, production behavior, NFRs, tasks, acceptance criteria, risks, and placeholders.
- **UI Spec**: define reference resolution, screen flow, element hierarchy, position and size, visual states, layer order, interaction targets, data bindings, Unity mapping, accessibility, localization, UI tasks, and acceptance criteria. Use `templates/ui_spec.md` and keep its machine representation compatible with `schemas/ui_layout.schema.json`.
- **Supporting specs**: maintain gameplay rules, balance specs, save specs, event flows, naming conventions, project structure expectations, and design decision logs when they clarify implementation.
- **Design Review Report**: critique core loop, motivation, feel, UX, progression, retention, replayability, economy/balance, and feasibility.
- **GDD Completeness Report**: identify missing, weak, conflicting, or decision-dependent design sections.
- **Traceability Matrix**: connect design sections to requirements, implementation, input, acceptance criteria, and validation evidence.
