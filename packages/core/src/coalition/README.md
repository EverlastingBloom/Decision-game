# coalition

**Status:** M5, section 9 complete. Spec: docs/DESIGN.md section 9. Plan: D-055.

**Purpose.** Coalition formation, negotiation sessions, clause contracts, trust, reaction ladder, Banzhaf.

**Done (slice 1).**

- `power.ts`: exact Banzhaf index (`banzhafIndex`) and the kingmaker ratio (`powerRatio`, power share over seat share).
- `formation.ts`: enumerate every feasible set (majority, no partner veto, contains the formateur), score it (spread, policy red-line conflicts, ego conflicts, minimal winning, connectedness), and present the top few (D-056).
- `redlines.ts`: authored policy red lines and generated partner red lines at world generation, some hidden.

**Done (slice 2, state v5, D-057).**

- `state.ts`: `emptyCoalitionSys`, `calmLadder`, `seedSalience`, `LADDER_STEPS`.
- `validate.ts`: coalition invariants (formateur is a member; trust and ladder cover exactly the partners; ladder steps, grievance, and ultimatum deadlines; clause severity and parties; credibility for every party; session rounds).

**Done (slice 3, D-058).**

- `negotiation.ts`: `openSession`, `evaluateParty` (U and reservation with labelled terms), `partyRespond` (the party AI), `playerNegotiate` (player moves). Every session ends within `patienceRounds`.
- `engine/view-coalition.ts`: fogged negotiation and red-line views.

**Done (slice 4, D-059).**

- `compliance.ts`: `clausesFromAgreement`, `coalitionUpkeep` (Aftermath: compliance, leaks, the ladder, exit clauses), `leakClause`, `breachClause`, `exitPartner`.
- `state.ts`: `seatWeightedIdeology`, `shiftPolicy`, `boycottingPartners`.

**Done (slice 5, D-060).**

- `fragmentation.ts`: `cohesionPressure`, `splitParty`, `poach`, `expelMember`, `mergeParties`, `fragmentationUpkeep`, `recountSeats`.

**Done (slice 6, D-061).**

- `government.ts`: `largestParty`, `bestGovernment`, `grandCoalition`, `startFormation`, `formationOptions`, `concludeFormation`, `formationUpkeep`.

Section 9 is complete. The client panels arrive in M5 slice 8.

**Inputs.** parties (seats, ideology, red lines), leader traits, `content/coalition` tunables

**Outputs.** power indices, ranked formation options, negotiation sessions and their outcomes

**Invariants.**

- Banzhaf golden fixture A=0.417, B=0.25, C=0.25, D=0.083.
- Formation never lists a set below the majority or one containing a party its member refuses.
- Pure and deterministic: party ids sorted, subsets walked in mask order.
- Every negotiation session ends within min(maxRounds, patienceRounds) rounds, on Accept or WalkAway.
