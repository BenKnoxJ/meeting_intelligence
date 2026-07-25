import { db } from "../db/client";
import { parseJsonb } from "../db/jsonb";

export interface ActionItem {
  owner: string | null;
  item: string;
  due: string | null;
}

export interface MeetingRecord {
  meetingId: number;
  title: string;
  heldAt: string | null;
  summary: string | null;
  decisions: string[];
  actionItems: ActionItem[];
}

// The summary, decisions and action items extracted at upload (ADR 016).
// Retrieval returns fragments; these are what the meeting was about.
export async function fetchRecords(meetingIds: number[]): Promise<MeetingRecord[]> {
  if (!meetingIds.length) return [];
  const sql = db();
  const rows = await sql`
    select id, title, held_at, summary, decisions, action_items
    from meetings
    where id in ${sql(meetingIds)}`;

  return rows.map((row) => ({
    meetingId: row.id as number,
    title: row.title as string,
    heldAt: row.held_at ? new Date(row.held_at as string).toISOString() : null,
    summary: (row.summary as string | null) ?? null,
    decisions: parseJsonb<string[]>(row.decisions, []),
    actionItems: parseJsonb<ActionItem[]>(row.action_items, []),
  }));
}
