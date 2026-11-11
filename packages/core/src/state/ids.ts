/** Branded identifier types (section 4). Never pass a raw string where an ID is expected. */
export type Id<B extends string> = string & { readonly __brand: B };

export type ActorId = Id<'Actor'>;
export type FactionId = Id<'Faction'>;
export type PartyId = Id<'Party'>;
export type BillId = Id<'Bill'>;
export type NationId = Id<'Nation'>;
export type FlagId = Id<'Flag'>;
export type EventId = Id<'Event'>;
export type SeatId = Id<'Seat'>;
export type TreatyId = Id<'Treaty'>;
export type OfficeId = Id<'Office'>;
export type RegionId = Id<'Region'>;
export type SectorId = Id<'Sector'>;
export type DonorId = Id<'Donor'>;
export type RoleId = Id<'Role'>;
export type VerbId = Id<'Verb'>;
export type DecisionId = Id<'Decision'>;
export type NegotiationId = Id<'Negotiation'>;
export type IssueId = Id<'Issue'>;
export type SecretId = Id<'Secret'>;
export type ChamberId = Id<'Chamber'>;
export type BranchId = Id<'Branch'>;
export type SourceId = Id<'Source'>;
export type OutletId = Id<'Outlet'>;
export type ScenarioId = Id<'Scenario'>;
export type ScheduledId = Id<'Scheduled'>;
export type LegislatorId = Id<'Legislator'>;
export type MotionId = Id<'Motion'>;

/** Integer tick; 1 tick = 1 Term Cycle. Economy sub-steps use fractions internally only. */
export type Tick = number;
/** Percent-like value, 0..100 unless noted. */
export type Pct = number;

/**
 * Brand a raw string. Use only at trust boundaries (generators, content, deserialization).
 * Example: `brand<ActorId>('act:ilsa_varenko')`.
 */
export function brand<T extends Id<string>>(raw: string): T {
  return raw as T;
}
